import http from 'node:http'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import pino from 'pino'
import makeWASocket, {
  fetchLatestWaWebVersion,
  useMultiFileAuthState,
  DisconnectReason,
  jidNormalizedUser,
  downloadMediaMessage
} from '@synacwave/baileys'
import { makeSoundSticker } from './media.js'
import { restoreSession, startSessionBackup } from './session-store.js'
import { page } from './page.js'
import ffmpegStatic from 'ffmpeg-static'
import ffprobeStatic from 'ffprobe-static'

import { existsSync } from 'node:fs'
if (!process.env.FFMPEG_PATH && ffmpegStatic && existsSync(ffmpegStatic)) process.env.FFMPEG_PATH = ffmpegStatic
if (!process.env.FFPROBE_PATH && ffprobeStatic?.path && existsSync(ffprobeStatic.path)) process.env.FFPROBE_PATH = ffprobeStatic.path

const PORT = Number(process.env.PORT || 3000)
const TOKEN = process.env.CONTROL_TOKEN || ''
const SESSION_DIR = process.env.SESSION_DIR || path.join(os.tmpdir(), 'wa-session')
const WORK_DIR = path.join(os.tmpdir(), 'wa-work')
const BOT_NUMBER = (process.env.BOT_NUMBER || '').replace(/\D/g, '')
const MAX_SECONDS = Number(process.env.MAX_SECONDS || 8)
const MAX_VIDEO_BYTES = Number(process.env.MAX_VIDEO_BYTES || 48 * 1024 * 1024)
const MAX_AGE_S = Number(process.env.MAX_AGE_S || 1800)
const ALLOWED = (process.env.ALLOWED_NUMBERS || BOT_NUMBER || '').split(',').map(x => x.replace(/\D/g, '')).filter(Boolean)
let lastPairAt = 0

const logger = pino({ level: process.env.LOG_LEVEL || 'warn' })
const log = (...a) => console.log(new Date().toISOString(), ...a)

const state = {
  connection: 'starting',
  paired: false,
  selfJid: null,
  pairingCode: null,
  pairingCodeAt: null,
  lastMessageAt: null,
  processed: 0,
  failed: 0,
  lastError: null
}

let sock = null
let selfIds = new Set()
let queue = Promise.resolve()
let wantPair = false
let pairTarget = ''
let qrAt = 0
let gen = 0

const authed = (req, url) => Boolean(TOKEN) && (url.searchParams.get('t') === TOKEN || req.headers['x-control-token'] === TOKEN)

async function ensureSessionDir() {
  await fs.mkdir(SESSION_DIR, { recursive: true })
  await fs.mkdir(WORK_DIR, { recursive: true })
}

function unwrap(message) {
  let c = message
  for (const k of ['ephemeralMessage', 'documentWithCaptionMessage', 'viewOnceMessage', 'viewOnceMessageV2']) {
    if (c && c[k] && c[k].message) c = c[k].message
  }
  return c || null
}

const isSelfJid = (jid) => !!jid && selfIds.has(jidNormalizedUser(jid))

// Hard guard: this bot may only ever write into his own self-chat.
function assertSelf(jid) {
  if (!isSelfJid(jid)) throw new Error('refusing to send outside the self chat: ' + jid)
}

async function sendText(text) {
  const jid = state.selfJid
  if (!jid) return
  assertSelf(jid)
  await sock.sendMessage(jid, { text })
}

async function handleVideo(msg) {
  const jid = msg.key.remoteJid
  if (!isSelfJid(jid)) return
  const content = unwrap(msg.message)
  const video = content?.videoMessage
  if (!video) return
  const ts = Number(msg.messageTimestamp || 0)
  if (ts && Date.now() / 1000 - ts > MAX_AGE_S) return

  const id = (msg.key.id || String(Date.now())).replace(/[^a-zA-Z0-9]/g, '').slice(-24)
  const dir = path.join(WORK_DIR, id)
  state.lastMessageAt = new Date().toISOString()
  try {
    if (Number(video.fileLength || 0) > MAX_VIDEO_BYTES) {
      await sendText('الفيديو كبير أوي. ابعت واحد أصغر من ٤٨ ميجا.')
      return
    }
    const dl = (t) => downloadMediaMessage(msg, 'buffer', { timeout: t }, {
      logger,
      reuploadRequest: sock.updateMediaMessage,
      timeout: t
    })
    let buf
    try {
      buf = await dl(180000)
    } catch (e) {
      log('download retry after', String(e?.message || e).slice(0, 120))
      buf = await dl(300000)
    }
    if (!buf || buf.length > MAX_VIDEO_BYTES) {
      await sendText('مش عارف أنزّل الفيديو ده. جرب تبعتو تاني.')
      return
    }
    await fs.mkdir(dir, { recursive: true })
    const inputPath = path.join(dir, 'in.mp4')
    await fs.writeFile(inputPath, buf)
    const r = await makeSoundSticker({ inputPath, outDir: dir, maxSeconds: MAX_SECONDS })
    const sticker = await fs.readFile(r.webpPath)
    assertSelf(jid)
    if (r.hasAudio) {
      const audio = await fs.readFile(r.oggPath)
      await sock.sendSoundSticker(jid, {
        sticker, audio, mimetype: 'audio/ogg; codecs=opus',
        seconds: Math.round(r.seconds), isAnimated: true
      })
    } else {
      await sock.sendMessage(jid, { sticker })
    }
    state.processed++
    log('sent sticker', JSON.stringify({ id, seconds: r.seconds, bytes: r.bytes, fps: r.fps, q: r.q, audio: r.audioBytes }))
  } catch (e) {
    state.failed++
    state.lastError = String(e?.message || e).slice(0, 300)
    log('failed', state.lastError)
    try { await sendText('معلش، الفيديو ده مش راضي يتحول. جرب فيديو تاني.') } catch {}
  } finally {
    fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

async function connect() {
  const myGen = ++gen
  await ensureSessionDir()
  let version
  try { version = (await fetchLatestWaWebVersion()).version } catch {}
  const { state: authState, saveCreds } = await useMultiFileAuthState(SESSION_DIR)
  state.paired = !!authState.creds?.registered

  sock = makeWASocket({
    auth: authState,
    logger,
    ...(version ? { version } : {}),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    generateHighQualityLinkPreview: false,
    emitOwnEvents: false,
    defaultQueryTimeoutMs: 60000,
    connectTimeoutMs: 60000
  })

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async (u) => {
    const { connection, lastDisconnect, qr } = u
    if (qr) {
      qrAt = Date.now()
      const target = pairTarget || BOT_NUMBER
      if (wantPair && target && !authState.creds?.registered) {
        try {
          const code = await sock.requestPairingCode(target)
          state.pairingCode = code
          state.pairingCodeAt = new Date().toISOString()
          log('pairing code issued')
        } catch (e) {
          state.lastError = 'pair: ' + String(e?.message || e)
          log('pairing failed', state.lastError)
        }
        wantPair = false
      }
    }
    if (connection === 'open') {
      state.connection = 'open'
      state.paired = true
      const u0 = sock.user || {}
      state.selfJid = jidNormalizedUser(u0.id)
      selfIds = new Set([state.selfJid, u0.lid ? jidNormalizedUser(u0.lid) : null].filter(Boolean))
      log('connected as', state.selfJid, 'lid:', u0.lid || 'none')
    }
    if (connection === 'close') {
      if (myGen !== gen) return
      state.connection = 'closed'
      const code = lastDisconnect?.error?.output?.statusCode
      const loggedOut = code === DisconnectReason.loggedOut
      log('connection closed', code, lastDisconnect?.error?.message || '', loggedOut ? '(logged out)' : '')
      if (loggedOut) {
        await fs.rm(SESSION_DIR, { recursive: true, force: true }).catch(() => {})
        state.connection = 'logged_out'
        state.paired = false
        return
      }
      setTimeout(() => { if (myGen === gen) connect().catch(e => log('reconnect failed', e?.message)) }, 3000)
    }
  })

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify') return
    for (const msg of messages || []) {
      if (!msg?.message || !msg.key?.fromMe) continue
      if (!isSelfJid(msg.key.remoteJid)) continue
      queue = queue.then(() => handleVideo(msg)).catch(() => {})
    }
  })
}

// Requests a fresh 8-digit pairing code. Codes expire, so this is called on demand.
async function requestPair(number) {
  if (!number) return null
  pairTarget = number
  state.pairingCode = null
  wantPair = true
  // Always start from a fresh connection so the code is minted now, not minutes ago.
  try { if (sock) { try { sock.end(undefined) } catch {} ; sock = null } } catch {}
  try { await connect() } catch (e) { log('pair reconnect failed', e?.message) }
  for (let i = 0; i < 60 && !state.pairingCode; i++) await new Promise(r => setTimeout(r, 500))
  return state.pairingCode
}

// ---- tiny control server: health, status, pairing code ----
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const send = (code, body, type = 'application/json') => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' })
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }
  if (url.pathname === '/health') return send(200, 'ok', 'text/plain')
  // owner-only: page, status and pairing all require the control token
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    if (!authed(req, url)) return send(404, 'not found', 'text/plain')
    return send(200, page({}), 'text/html; charset=utf-8')
  }
  if (url.pathname === '/api/status') {
    if (!authed(req, url)) return send(401, { error: 'unauthorized' })
    return send(200, { paired: state.paired, connection: state.connection })
  }
  if (url.pathname === '/api/pair' && req.method === 'POST') {
    if (!authed(req, url)) return send(401, { error: 'unauthorized' })
    let raw = ''
    for await (const c of req) { raw += c; if (raw.length > 2000) break }
    let number = ''
    try { number = String(JSON.parse(raw || '{}').number || '').replace(/\D/g, '') } catch {}
    if (number.length < 8) return send(400, { error: 'اكتب الرقم بالكود الدولي' })
    if (!ALLOWED.includes(number)) return send(403, { error: 'الرقم ده مش متسجل على الصفحة دي' })
    if (state.paired) return send(200, { already: true })
    if (Date.now() - lastPairAt < 20000) return send(429, { error: 'استنى شوية قبل ما تطلب كود جديد' })
    lastPairAt = Date.now()
    const code = await requestPair(number)
    if (!code) return send(504, { error: 'السيرفر لسه بيجهز، جرب تاني بعد شوية' })
    return send(200, { code })
  }
  if (!authed(req, url)) return send(401, { error: 'unauthorized' })
  if (url.pathname === '/status') {
    return send(200, { ...state, uptime: Math.round(process.uptime()), number: BOT_NUMBER ? BOT_NUMBER.slice(0, 4) + '***' + BOT_NUMBER.slice(-2) : null })
  }
  if (url.pathname === '/pair') {
    if (state.paired) return send(200, { already: true, selfJid: state.selfJid })
    const target = (url.searchParams.get('number') || BOT_NUMBER).replace(/\D/g, '')
    const code = await requestPair(target)
    if (!code) return send(504, { error: 'no pairing code yet, retry in a moment' })
    return send(200, { code, number: target, at: state.pairingCodeAt })
  }
  return send(404, { error: 'not found' })
})

server.listen(PORT, () => log('control server on', PORT))

// keep-alive: free hosts sleep after 15 min without inbound traffic
const selfUrl = process.env.RENDER_EXTERNAL_URL
  || (process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : '')
  || (process.env.PUBLIC_URL || '')
if (selfUrl) {
  setInterval(() => {
    fetch(selfUrl.replace(/\/$/, '') + '/health').catch(() => {})
  }, 4 * 60 * 1000)
}

const boot = async () => {
  const r = await restoreSession(SESSION_DIR)
  log('session restore:', JSON.stringify(r))
  const b = startSessionBackup(SESSION_DIR, { onLog: (...a) => log(...a) })
  log('session backup:', b ? 'on' : 'off')
  await connect()
}
boot().catch(e => { log('startup failed', e?.message); process.exit(1) })
