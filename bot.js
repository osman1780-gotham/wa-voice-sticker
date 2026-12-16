import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import pino from 'pino'
import makeWASocket, {
  fetchLatestWaWebVersion,
  useMultiFileAuthState,
  DisconnectReason,
  jidNormalizedUser,
  downloadMediaMessage,
  prepareWAMessageMedia,
  generateWAMessageFromContent,
  generateMessageIDV2
} from '@whiskeysockets/baileys'
import { makeSoundSticker, makeImageSticker, probe } from './media.js'
import { page } from './page.js'
import { logsPage } from './logs-page.js'
import ffmpegStatic from 'ffmpeg-static'
import ffprobeStatic from 'ffprobe-static'
import { saveVideo, resolveVideo, removeVideo, sweepVideos, sendVideoStream, askText, choiceOf, linkText } from './videos.js'
import { resolveTikTok, fetchTikTokVideo, fetchTikTokMusic, findTikTokLink, findAnyLink } from './tiktok.js'

import { existsSync } from 'node:fs'
if (!process.env.FFMPEG_PATH && ffmpegStatic && existsSync(ffmpegStatic)) process.env.FFMPEG_PATH = ffmpegStatic
if (!process.env.FFPROBE_PATH && ffprobeStatic?.path && existsSync(ffprobeStatic.path)) process.env.FFPROBE_PATH = ffprobeStatic.path


// A sound sticker is a normal sticker message with the audio attached on StickerMessage.audioMessage
// (field 26). Upstream Baileys declares that field, so we build the message ourselves instead of
// depending on a fork: upload both media to WhatsApp, wire the audio onto the sticker, relay it.
const isAnimatedWebp = (buf) => Buffer.isBuffer(buf) && buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.includes('ANIM')
async function sendSoundSticker(sock, jid, { sticker, audio, mimetype = 'audio/ogg; codecs=opus', seconds, isAnimated } = {}, options = {}) {
  if (!sock || !sock.waUploadToServer) throw new Error('socket is not ready to upload')
  const stickerBuf = Buffer.isBuffer(sticker) ? sticker : Buffer.from(sticker)
  const audioBuf = Buffer.isBuffer(audio) ? audio : Buffer.from(audio)
  if (/opus/i.test(mimetype) && audioBuf.indexOf('OpusHead') < 0) throw new Error('audio must be Ogg/Opus (OpusHead missing)')
  const upload = sock.waUploadToServer
  const upOpts = { upload, logger: sock.logger }
  const stickerUp = await prepareWAMessageMedia({ sticker: stickerBuf }, upOpts)
  const audioUp = await prepareWAMessageMedia({ audio: audioBuf, mimetype, ptt: false, ...(seconds != null ? { seconds } : {}) }, upOpts)
  const stickerMessage = stickerUp.stickerMessage
  if (!stickerMessage || !audioUp.audioMessage) throw new Error('media upload did not return the expected messages')
  stickerMessage.isAnimated = isAnimated ?? isAnimatedWebp(stickerBuf)
  stickerMessage.stickerSentTs = Date.now()
  stickerMessage.audioMessage = audioUp.audioMessage
  const full = generateWAMessageFromContent(jid, { stickerMessage }, {
    userJid: sock.user?.id,
    messageId: options.messageId || generateMessageIDV2(sock.user?.id)
  })
  await sock.relayMessage(jid, full.message, { messageId: full.key.id })
  return full
}

const PORT = Number(process.env.PORT || 3000)
const TOKEN = process.env.CONTROL_TOKEN || ''
// where one folder per linked number lives; survives restarts on the Railway volume
const SESSIONS_DIR = process.env.SESSIONS_DIR || '/data/sessions'
// the single-session folder used before multi-user; migrated into SESSIONS_DIR at boot
const LEGACY_DIR = process.env.SESSION_DIR || path.join(os.tmpdir(), 'wa-session')
const WORK_DIR = path.join(os.tmpdir(), 'wa-work')
// the full videos behind the 24-hour links; next to the sessions on the Railway volume
const VIDEOS_DIR = process.env.VIDEOS_DIR || path.join(path.dirname(SESSIONS_DIR), 'videos')
const PUBLIC_BASE = (process.env.PUBLIC_BASE || 'https://bot.wav.dpdns.org').replace(/\/+$/, '')
// how long the bot waits for "sticker or full video" before using the number's last pick
const CHOICE_TTL_MS = Number(process.env.CHOICE_TTL_MS || 2 * 60 * 1000)
const VIDEO_MAX_BYTES = Number(process.env.VIDEO_STORE_MAX_BYTES || 200 * 1024 * 1024)
const BOT_NUMBER = (process.env.BOT_NUMBER || '').replace(/\D/g, '')
const MAX_SECONDS = Number(process.env.MAX_SECONDS || 15)
// the visitor picks one of these two lengths; 8 stays the default so nothing changes for anyone who ignores it
const LENGTHS = [8, 15]
const pickLen = (v) => (LENGTHS.includes(Number(v)) ? Number(v) : 8)
const MAX_VIDEO_BYTES = Number(process.env.MAX_VIDEO_BYTES || 48 * 1024 * 1024)
const MAX_AGE_S = Number(process.env.MAX_AGE_S || 1800)
const MAX_USERS = Number(process.env.MAX_USERS || 20)
const PAIR_COOLDOWN_MS = Number(process.env.PAIR_COOLDOWN_MS || 10 * 60 * 1000)
const PAIR_HOURLY_MAX = Number(process.env.PAIR_HOURLY_MAX || 3)
const PENDING_TTL_MS = Number(process.env.PENDING_TTL_MS || 15 * 60 * 1000)

const STARTED_AT = Date.now()
// the day the bot first went live (first Railway deploy of this service); stable across restarts
const LAUNCHED_AT = process.env.LAUNCHED_AT || '2026-12-05'
// all-time sticker count, kept next to the sessions on the Railway volume so restarts do not reset it
const STATS_FILE = process.env.STATS_FILE || path.join(path.dirname(SESSIONS_DIR), 'stats.json')
// the language each number picked on the site, so bot replies can follow it
const LANG_FILE = process.env.LANG_FILE || path.join(path.dirname(SESSIONS_DIR), 'lang.json')
let LANGS = {}
async function loadLangs() { try { LANGS = JSON.parse(await fs.readFile(LANG_FILE, 'utf8')) || {} } catch {} }
function userLang(u) { return (u && (u.lang || LANGS[u.number])) || 'ar' }
function setLang(u, l) {
  if (!u || (l !== 'en' && l !== 'ar')) return
  u.lang = l
  LANGS[u.number] = l
  fs.writeFile(LANG_FILE, JSON.stringify(LANGS)).catch(() => {})
}
// the sticker shape each number picked on the site (square by default), so a video sent in
// the WhatsApp self chat comes back in the same shape the page was set to
const SHAPE_FILE = process.env.SHAPE_FILE || path.join(path.dirname(SESSIONS_DIR), 'shape.json')
let SHAPES = {}
async function loadShapes() { try { SHAPES = JSON.parse(await fs.readFile(SHAPE_FILE, 'utf8')) || {} } catch {} }
function userShape(u) {
  const v = (u && u.shape) || (u && SHAPES[u.number])
  return v === 'heart' ? 'heart' : 'square'
}
function setShape(u, shape) {
  if (!u || (shape !== 'heart' && shape !== 'square')) return
  u.shape = shape
  SHAPES[u.number] = shape
  fs.writeFile(SHAPE_FILE, JSON.stringify(SHAPES)).catch(() => {})
}
// the sticker length each number picked on the site (8s by default)
const LEN_FILE = process.env.LEN_FILE || path.join(path.dirname(SESSIONS_DIR), 'length.json')
let LENGTHS_BY_NUMBER = {}
async function loadLens() { try { LENGTHS_BY_NUMBER = JSON.parse(await fs.readFile(LEN_FILE, 'utf8')) || {} } catch {} }
function userLen(u) {
  const v = (u && u.stickerSeconds) || (u && LENGTHS_BY_NUMBER[u.number])
  return pickLen(v)
}
function setLen(u, seconds) {
  if (!u || !LENGTHS.includes(Number(seconds))) return
  u.stickerSeconds = Number(seconds)
  LENGTHS_BY_NUMBER[u.number] = Number(seconds)
  fs.writeFile(LEN_FILE, JSON.stringify(LENGTHS_BY_NUMBER)).catch(() => {})
}
function L(u, ar, en) { return userLang(u) === 'en' ? en : ar }

// Telegram support relay: visitors of the contact page write to a support bot,
// and every message is copied into the owner's Telegram chat.
const TG_SUPPORT_TOKEN = process.env.TG_SUPPORT_TOKEN || ''
const TG_SUPPORT_OWNER = process.env.TG_SUPPORT_OWNER || ''
const TG_SUPPORT_SECRET = process.env.TG_SUPPORT_SECRET || ''
const supportHits = new Map()
// owner-chat message id -> the visitor chat it came from, so a Telegram reply can go back
const supportMap = new Map()
const SUPPORT_WINDOW_MS = 10 * 60 * 1000
const SUPPORT_MAX_PER_WINDOW = 6

const logger = pino({ level: process.env.LOG_LEVEL || 'warn' })
const log = (...a) => console.log(new Date().toISOString(), ...a)

// in-memory ring buffer behind the owner-only logs page
const events = []
const mask = (n) => String(n).replace(/\D/g, '').slice(0, 4) + '***' + String(n).replace(/\D/g, '').slice(-2)
function pushEvent(level, text) {
  events.push({ ts: new Date().toISOString(), level, text })
  if (events.length > 500) events.shift()
}

const tokenOk = (value) => {
  if (!TOKEN || typeof value !== 'string' || value.length !== TOKEN.length) return false
  try { return crypto.timingSafeEqual(Buffer.from(value), Buffer.from(TOKEN)) } catch { return false }
}
const cookieOf = (req, name) => {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) {
      const raw = part.slice(i + 1).trim()
      // cookie values are attacker-controlled: a stray % used to throw URIError and kill the process
      try { return decodeURIComponent(raw) } catch { return raw }
    }
  }
  return ''
}
// The owner can still open /logs?t=<token>. That visit drops an HttpOnly cookie so the
// token stops travelling in the URL afterwards; header auth keeps working for tooling.
// anon=1 forces the anonymous view, so the self-test page can check it from any browser
const authed = (req, url) => {
  if (url.searchParams.get('anon') === '1') return false
  return tokenOk(url.searchParams.get('t') || '') || tokenOk(req.headers['x-control-token'] || '') || tokenOk(cookieOf(req, 'bs'))
}

// proves "this browser linked that number": an HMAC the pairing browser alone is handed
const stickerKey = (u) => crypto.createHmac('sha256', TOKEN || 'no-token').update(String(u.number) + ':' + String(u.secret || '')).digest('hex').slice(0, 32)

// one record per linked (or linking) number
// { number, dir, sock, selfIds:Set, gen, wantPair, code, codeAt, lastPairAt, pairTimes:[], registered, connection, lastError, reconnectTimer }
const users = new Map()

let queue = Promise.resolve()
let waVersion = null

async function getVersion() {
  if (!waVersion) {
    try { waVersion = (await fetchLatestWaWebVersion()).version } catch { waVersion = null }
  }
  return waVersion
}

async function ensureDirs() {
  await fs.mkdir(SESSIONS_DIR, { recursive: true })
  await fs.mkdir(WORK_DIR, { recursive: true })
  await fs.mkdir(VIDEOS_DIR, { recursive: true })
  // a killed request or a restart must not leave temp folders behind
  try {
    for (const e of await fs.readdir(WORK_DIR)) {
      const d = path.join(WORK_DIR, e)
      const st = await fs.stat(d).catch(() => null)
      if (st && Date.now() - st.mtimeMs > 60 * 60 * 1000) await fs.rm(d, { recursive: true, force: true }).catch(() => {})
    }
  } catch (e) { log('work dir sweep failed', String(e?.message || e).slice(0, 120)) }
  // a link never outlives its 24 hours, even across restarts
  try {
    const s = await sweepVideos(VIDEOS_DIR, { maxBytes: VIDEO_MAX_BYTES })
    if (s.removed) log('video sweep removed', s.removed, 'kept bytes', s.bytes)
  } catch (e) { log('video sweep failed', String(e?.message || e).slice(0, 120)) }
  await loadChoices()
  await loadTtHits()
}

let stickersTotal = 0
async function loadStats() {
  try {
    const j = JSON.parse(await fs.readFile(STATS_FILE, 'utf8'))
    if (Number.isFinite(j && j.stickers)) stickersTotal = Math.max(0, Math.floor(j.stickers))
  } catch {}
}
async function bumpStickers() {
  stickersTotal += 1
  try {
    await fs.mkdir(path.dirname(STATS_FILE), { recursive: true })
    await fs.writeFile(STATS_FILE, JSON.stringify({ stickers: stickersTotal }))
  } catch (e) {
    log('stats write failed', e && e.message)
  }
}

// the pre-multi-user folder becomes the bot number's folder, so his pairing carries over
async function migrateLegacy() {
  if (!BOT_NUMBER) return
  const dest = path.join(SESSIONS_DIR, BOT_NUMBER)
  try {
    if (existsSync(path.join(dest, 'creds.json'))) return
    if (!existsSync(path.join(LEGACY_DIR, 'creds.json'))) return
    await fs.rm(dest, { recursive: true, force: true })
    try {
      await fs.rename(LEGACY_DIR, dest)
    } catch {
      await fs.mkdir(dest, { recursive: true })
      for (const f of await fs.readdir(LEGACY_DIR)) {
        await fs.copyFile(path.join(LEGACY_DIR, f), path.join(dest, f)).catch(() => {})
      }
    }
    log('migrated legacy session to', dest)
  } catch (e) {
    log('migrate failed', String(e?.message || e))
  }
}

function userFor(number) {
  let u = users.get(number)
  if (!u) {
    u = {
      number,
      dir: path.join(SESSIONS_DIR, number),
      sock: null,
      selfIds: new Set(),
      gen: 0,
      wantPair: false,
      code: null,
      codeAt: null,
      pairing: false,
      lastPairAt: 0,
      pairTimes: [],
      registered: false,
      connection: 'starting',
      lastError: null,
      createdAt: Date.now()
    }
    users.set(number, u)
  }
  return u
}

const registeredCount = () => [...users.values()].filter(u => u.registered).length
const connectedCount = () => [...users.values()].filter(u => u.connection === 'open').length

function unwrap(message) {
  let c = message
  for (const k of ['ephemeralMessage', 'documentWithCaptionMessage', 'viewOnceMessage', 'viewOnceMessageV2']) {
    if (c && c[k] && c[k].message) c = c[k].message
  }
  return c || null
}

const isSelfJid = (u, jid) => !!jid && u.selfIds.has(jidNormalizedUser(jid))

// Hard guard: a connection may only ever write into its own number's self-chat.
function assertSelf(u, jid) {
  if (!isSelfJid(u, jid)) throw new Error('refusing to send outside the self chat: ' + jid)
}

async function sendText(u, text) {
  const jid = u.sock?.user ? jidNormalizedUser(u.sock.user.id) : null
  if (!jid) return
  assertSelf(u, jid)
  await u.sock.sendMessage(jid, { text })
}

async function handleVideo(u, msg) {
  const jid = msg.key.remoteJid
  if (!isSelfJid(u, jid)) return
  const content = unwrap(msg.message)
  const video = content?.videoMessage
  if (!video) return
  const ts = Number(msg.messageTimestamp || 0)
  if (ts && Date.now() / 1000 - ts > MAX_AGE_S) return

  const id = (msg.key.id || String(Date.now())).replace(/[^a-zA-Z0-9]/g, '').slice(-24)
  const dir = path.join(WORK_DIR, u.number + '-' + id)
  try {
    if (Number(video.fileLength || 0) > MAX_VIDEO_BYTES) {
      await sendText(u, L(u, 'الفيديو كبير أوي. ابعت واحد أصغر من ٤٨ ميجا.', 'That video is too big. Send one under 48 MB.'))
      return
    }
    const dl = (t) => downloadMediaMessage(msg, 'buffer', { timeout: t }, {
      logger,
      reuploadRequest: u.sock.updateMediaMessage,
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
      await sendText(u, L(u, 'مش عارف أنزّل الفيديو ده. جرب تبعتو تاني.', "I couldn't download that video. Try sending it again."))
      return
    }
    await fs.mkdir(dir, { recursive: true })
    const inputPath = path.join(dir, 'in.mp4')
    await fs.writeFile(inputPath, buf)
    // the video waits here until he answers: sticker or the full video
    await startChoice(u, { dir, inputPath, id, bytes: buf.length, kind: 'upload' })
  } catch (e) {
    u.lastError = String(e?.message || e).slice(0, 300)
    log('failed', u.number.slice(-3), u.lastError)
    pushEvent('err', 'خطأ لـ ' + mask(u.number) + ': ' + String(u.lastError).slice(0, 120))
    fs.rm(dir, { recursive: true, force: true }).catch(() => {})
    try { await sendText(u, L(u, 'معلش، حصلت مشكلة وأنا بستلم الفيديو. جرب تبعته تاني.', 'Sorry, something went wrong taking that video. Try sending it again.')) } catch {}
  }
}

// ---- one video, two routes: a sticker, or the full video behind a 24-hour link ----
const CHOICE_FILE = process.env.CHOICE_FILE || path.join(path.dirname(SESSIONS_DIR), 'choice.json')
let LAST_CHOICE = {}
async function loadChoices() { try { LAST_CHOICE = JSON.parse(await fs.readFile(CHOICE_FILE, 'utf8')) || {} } catch {} }
function lastChoice(u) {
  const v = (u && u.lastChoice) || (u && LAST_CHOICE[u.number])
  return v === 'video' ? 'video' : 'sticker'
}
function setChoice(u, v) {
  if (!u || (v !== 'sticker' && v !== 'video')) return
  u.lastChoice = v
  LAST_CHOICE[u.number] = v
  fs.writeFile(CHOICE_FILE, JSON.stringify(LAST_CHOICE)).catch(() => {})
}

async function clearPending(u) {
  const p = u && u.pending
  if (!p) return
  u.pending = null
  if (p.timer) clearTimeout(p.timer)
  if (p.dir) await fs.rm(p.dir, { recursive: true, force: true }).catch(() => {})
}

async function startChoice(u, p) {
  await clearPending(u)
  u.pending = p
  p.at = Date.now()
  p.timer = setTimeout(() => {
    if (!u.pending || u.pending !== p) return
    const pick = lastChoice(u)
    log('no answer, using the last pick', u.number.slice(-3), pick)
    runChoice(u, pick).catch(e => log('default choice failed', String(e?.message || e).slice(0, 160)))
  }, CHOICE_TTL_MS)
  await sendText(u, askText(userLang(u)))
}

async function runChoice(u, pick) {
  const p = u && u.pending
  if (!p) return false
  u.pending = null
  if (p.timer) clearTimeout(p.timer)
  try {
    if (pick === 'video') { await sendFullVideo(u, p); return true }
    await makeAndSendSticker(u, p)
    return true
  } finally {
    await fs.rm(p.dir, { recursive: true, force: true }).catch(() => {})
  }
}

// a heavy clip that will not fit gets shorter before it gets skipped; null means it never fit
async function stickerWithFallback(opts) {
  try {
    return await makeSoundSticker(opts)
  } catch (e1) {
    if (!/even at lowest quality/.test(String(e1 && e1.message))) throw e1
    for (const s of [5, 3]) {
      try { return await makeSoundSticker({ ...opts, maxSeconds: s }) } catch (e2) {
        if (!/even at lowest quality/.test(String(e2 && e2.message))) throw e2
      }
    }
    return null
  }
}

async function makeAndSendSticker(u, p) {
  const jid = u.sock?.user ? jidNormalizedUser(u.sock.user.id) : null
  if (!jid) throw new Error('socket is not ready')
  const r = await stickerWithFallback({ inputPath: p.inputPath, outDir: p.dir, maxSeconds: userLen(u), shape: userShape(u), ...(p.audioPath ? { audioPath: p.audioPath } : {}) })
  if (!r) throw new Error('that clip has too much detail to fit a sticker')
  const sticker = await fs.readFile(r.webpPath)
  assertSelf(u, jid)
  if (r.hasAudio) {
    const audio = await fs.readFile(r.oggPath)
    await sendSoundSticker(u.sock, jid, {
      sticker, audio, mimetype: 'audio/ogg; codecs=opus',
      seconds: Math.round(r.seconds), isAnimated: true
    })
  } else {
    await u.sock.sendMessage(jid, { sticker })
  }
  setChoice(u, 'sticker')
  log('sent sticker', JSON.stringify({ number: u.number.slice(-3), id: p.id, shape: r.shape, seconds: r.seconds, bytes: r.bytes, fps: r.fps, q: r.q, audio: r.audioBytes }))
  pushEvent('ok', 'ملصق جاهز لـ ' + mask(u.number) + ': ' + Math.round(r.bytes / 1024) + ' كيلو، ' + Math.round(r.seconds) + ' ثانية' + (r.hasAudio ? '، بصوت' : '، من غير صوت'))
}

async function sendFullVideo(u, p) {
  const meta = await saveVideo({ dir: VIDEOS_DIR, srcPath: p.inputPath, number: u.number })
  const link = PUBLIC_BASE + '/v/' + meta.token
  await sendText(u, linkText(p.kind || 'upload', link, userLang(u)))
  setChoice(u, 'video')
  log('sent video link', JSON.stringify({ number: u.number.slice(-3), bytes: meta.bytes, kind: p.kind || 'upload' }))
  pushEvent('ok', 'لينك فيديو لـ ' + mask(u.number) + ': ' + Math.round(meta.bytes / 1024) + ' كيلو، ٢٤ ساعة')
  return link
}

// a TikTok link in the chat goes through the same resolver the site box uses
async function handleLink(u, link) {
  if (!ttAllowed(u.number)) {
    await sendText(u, L(u, 'جربت كتير من الرقم ده. استنى شوية وجرب تاني.', 'Too many from this number. Wait a bit and try again.'))
    return
  }
  const tt = await resolveTikTok(link)
  if (tt.error === 'unreachable') {
    log('chat link unreachable', tt.detail)
    return sendText(u, L(u, 'مش قادر أوصل لتيك توك دلوقتي. جرب تاني بعد شوية.', "I can't reach TikTok right now. Try again in a bit."))
  }
  if (tt.error) {
    log('chat link refused', link.slice(0, 60), tt.detail)
    return sendText(u, L(u, 'تيك توك رفض اللينك ده. جرب لينك تاني.', 'TikTok refused that link. Try another one.'))
  }
  if (Number(tt.data.size || 0) > MAX_VIDEO_BYTES) {
    return sendText(u, L(u, 'الفيديو أكبر من ٤٨ ميجا. جرب فيديو أصغر.', 'That video is over 48 MB. Try a smaller one.'))
  }
  const got = await fetchTikTokVideo(tt.playUrl, { maxBytes: MAX_VIDEO_BYTES })
  if (got.error === 'big') return sendText(u, L(u, 'الفيديو أكبر من ٤٨ ميجا. جرب فيديو أصغر.', 'That video is over 48 MB. Try a smaller one.'))
  if (got.error) {
    log('chat link download failed')
    return sendText(u, L(u, 'تيك توك رفض تنزيل الفيديو ده. جرب لينك تاني.', 'TikTok would not hand over that video. Try another link.'))
  }
  const id = 'tt' + Date.now().toString(36)
  const dir = path.join(WORK_DIR, u.number + '-' + id)
  await fs.mkdir(dir, { recursive: true })
  const inputPath = path.join(dir, 'in.mp4')
  await fs.writeFile(inputPath, got.buffer)
  let audioPath = null
  try {
    const info = await probe(inputPath)
    if (!info.hasAudio) {
      const mu = await fetchTikTokMusic(tt.data)
      if (mu.buffer) { audioPath = path.join(dir, 'audio.src'); await fs.writeFile(audioPath, mu.buffer) }
    }
  } catch (e) { log('chat link probe failed', String(e?.message || e).slice(0, 120)) }
  pushEvent('info', 'لينك تيك توك من ' + mask(u.number) + ': ' + Math.round(got.bytes / 1024) + ' كيلو' + (tt.clean ? '، نسخة نضيفة' : '، عليها علامة'))
  await startChoice(u, { dir, inputPath, id, bytes: got.bytes, kind: tt.clean ? 'clean' : 'wm', audioPath })
}

async function handleIncoming(u, msg) {
  const content = unwrap(msg.message)
  if (!content) return
  if (content.videoMessage) return handleVideo(u, msg)
  const text = content.conversation || content.extendedTextMessage?.text || ''
  if (!text) return
  const pick = u.pending ? choiceOf(text) : null
  if (pick) {
    try {
      await runChoice(u, pick)
    } catch (e) {
      u.lastError = String(e?.message || e).slice(0, 300)
      log('choice failed', u.number.slice(-3), u.lastError)
      pushEvent('err', 'خطأ لـ ' + mask(u.number) + ': ' + String(u.lastError).slice(0, 120))
      try { await sendText(u, L(u, 'معلش، حصلت مشكلة. جرب تاني.', 'Sorry, something went wrong. Try again.')) } catch {}
    }
    return
  }
  const link = findTikTokLink(text)
  if (link) return handleLink(u, link)
  if (findAnyLink(text)) {
    await sendText(u, L(u, 'مش بعرف أفتح اللينك ده. اللينك المدعوم تيك توك، أو ابعت الفيديو نفسه.', "I can't open that link. TikTok links work, or send the video itself."))
  }
}

async function connectUser(u) {
  const myGen = ++u.gen
  await fs.mkdir(u.dir, { recursive: true })
  // the secret that ties a browser to this number; kept in the session folder so it survives restarts
  if (!u.secret) {
    try { u.secret = (await fs.readFile(path.join(u.dir, 'web-secret'), 'utf8')).trim() } catch {}
    if (!u.secret) {
      u.secret = crypto.randomBytes(16).toString('hex')
      await fs.writeFile(path.join(u.dir, 'web-secret'), u.secret).catch(() => {})
    }
  }
  const version = await getVersion()
  const { state: authState, saveCreds } = await useMultiFileAuthState(u.dir)
  u.registered = !!authState.creds?.registered

  const sock = makeWASocket({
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
  u.sock = sock

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async (upd) => {
    const { connection, lastDisconnect, qr } = upd
    if (myGen !== u.gen) return
    if (qr) {
      if (u.wantPair && !authState.creds?.registered) {
        try {
          const code = await sock.requestPairingCode(u.number)
          u.code = code
          u.codeAt = new Date().toISOString()
          log('pairing code issued for', u.number.slice(-3))
          pushEvent('info', 'كود ربط اتصدر لـ ' + mask(u.number))
        } catch (e) {
          u.lastError = 'pair: ' + String(e?.message || e)
          log('pairing failed', u.number.slice(-3), u.lastError)
          pushEvent('err', 'فشل طلب كود لـ ' + mask(u.number))
        }
        u.wantPair = false
      }
    }
    if (connection === 'open') {
      u.connection = 'open'
      u.registered = true
      const u0 = sock.user || {}
      const selfJid = jidNormalizedUser(u0.id)
      u.selfIds = new Set([selfJid, u0.lid ? jidNormalizedUser(u0.lid) : null].filter(Boolean))
      log('connected as', selfJid, 'users:', connectedCount())
      pushEvent('ok', 'اتصل ' + mask(u.number))
    }
    if (connection === 'close') {
      if (myGen !== u.gen) return
      u.connection = 'closed'
      const code = lastDisconnect?.error?.output?.statusCode
      const loggedOut = code === DisconnectReason.loggedOut
      log('connection closed', u.number.slice(-3), code, lastDisconnect?.error?.message || '', loggedOut ? '(logged out)' : '')
      pushEvent(loggedOut ? 'err' : 'warn', 'انقطع الاتصال ' + mask(u.number) + (loggedOut ? ' - الجهاز اتفصل من واتساب' : ' (كود ' + (code ?? '؟') + ')'))
      if (loggedOut) {
        await fs.rm(u.dir, { recursive: true, force: true }).catch(() => {})
        u.connection = 'logged_out'
        u.registered = false
        users.delete(u.number)
        return
      }
      setTimeout(() => { if (myGen === u.gen) connectUser(u).catch(e => log('reconnect failed', e?.message)) }, 3000)
    }
  })

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify') return
    for (const msg of messages || []) {
      if (!msg?.message || !msg.key?.fromMe) continue
      if (!isSelfJid(u, msg.key.remoteJid)) continue
      queue = queue.then(() => handleIncoming(u, msg)).catch(() => {})
    }
  })
}

// Mints a fresh pairing code for a number, creating its session folder if needed.
async function requestPair(number) {
  const u = userFor(number)
  u.code = null
  u.wantPair = true
  try { if (u.sock) { try { u.sock.end(undefined) } catch {} ; u.sock = null } } catch {}
  try { await connectUser(u) } catch (e) { log('pair connect failed', u.number.slice(-3), e?.message) }
  for (let i = 0; i < 60 && !u.code; i++) await new Promise(r => setTimeout(r, 500))
  return u.code
}

function pairAllowed(number) {
  const u = users.get(number)
  const now = Date.now()
  if (!u) return { ok: true }
  if (now - u.lastPairAt < PAIR_COOLDOWN_MS) return { ok: false, wait: Math.ceil((PAIR_COOLDOWN_MS - (now - u.lastPairAt)) / 1000) }
  u.pairTimes = u.pairTimes.filter(t => now - t < 3600 * 1000)
  if (u.pairTimes.length >= PAIR_HOURLY_MAX) return { ok: false, hourly: true }
  return { ok: true }
}

// ---- per-IP rate limiting: the public endpoints are the only way in ----
const ipHits = new Map()
const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown'
const ipAllowed = (key, max, windowMs) => {
  const now = Date.now()
  // keep the limiter's own memory bounded even under a flood of distinct addresses
  if (ipHits.size > 5000) { let n = 0; for (const k of ipHits.keys()) { ipHits.delete(k); if (++n > 1000) break } }
  const arr = (ipHits.get(key) || []).filter(t => now - t < windowMs)
  if (arr.length >= max) { ipHits.set(key, arr); return false }
  arr.push(now); ipHits.set(key, arr); return true
}
setInterval(() => {
  const now = Date.now()
  for (const [k, v] of ipHits) {
    const keep = v.filter(t => now - t < 3600 * 1000)
    if (keep.length) ipHits.set(k, keep); else ipHits.delete(k)
  }
}, 5 * 60 * 1000).unref?.()
// the support relay maps are keyed by strangers, so cap them the same way
const trimMap = (m, max) => {
  if (m.size <= max) return
  let n = 0
  for (const k of m.keys()) { m.delete(k); if (++n >= Math.ceil(max / 2)) break }
}
setInterval(() => {
  trimMap(supportHits, 5000)
  trimMap(supportMap, 5000)
}, 10 * 60 * 1000).unref?.()
// a request killed mid-conversion never reaches its finally, so sweep its folder later
setInterval(async () => {
  try {
    for (const e of await fs.readdir(WORK_DIR)) {
      const d = path.join(WORK_DIR, e)
      const st = await fs.stat(d).catch(() => null)
      if (st && Date.now() - st.mtimeMs > 20 * 60 * 1000) await fs.rm(d, { recursive: true, force: true }).catch(() => {})
    }
  } catch {}
}, 10 * 60 * 1000).unref?.()
// a ceiling on distinct numbers per hour: many addresses cannot drain it by repeating one number
const PAIR_GLOBAL_MAX = Number(process.env.PAIR_GLOBAL_MAX || 100)
const pairGlobalNumbers = new Map()
const pairGlobalAllowed = (number) => {
  const now = Date.now()
  for (const [n, t] of pairGlobalNumbers) if (now - t > 3600 * 1000) pairGlobalNumbers.delete(n)
  if (!pairGlobalNumbers.has(number) && pairGlobalNumbers.size >= PAIR_GLOBAL_MAX) return false
  pairGlobalNumbers.set(number, now)
  return true
}
const MAX_PENDING = Number(process.env.MAX_PENDING || 3)
const pendingCount = () => [...users.values()].filter(u => !u.registered).length

// ---- conversion concurrency: at most N videos in flight for the whole service ----
const CONVERT_MAX = Number(process.env.CONVERT_MAX || 2)
let convertActive = 0
const convertAcquire = () => {
  if (convertActive >= CONVERT_MAX) return false
  convertActive++
  return true
}
const convertRelease = () => { if (convertActive > 0) convertActive-- }

// ---- try it without linking: a visitor's own clip, converted and returned, nothing kept ----
const TRY_MAX_BYTES = Number(process.env.TRY_MAX_BYTES || 8 * 1024 * 1024)
const TRY_SECONDS = Number(process.env.TRY_SECONDS || 3)
const TRY_HOURLY_MAX = Number(process.env.TRY_HOURLY_MAX || 6)
const TRY_TYPES = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/x-matroska': 'mkv' }
// a still picture is allowed too: the sticker comes back without sound
const TRY_IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
function looksLikeImage(buf, ext) {
  if (!buf || buf.length < 64) return false
  if (ext === 'png') return buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG'
  if (ext === 'jpg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  return buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP'
}
// the declared type is not trusted on its own: the first bytes have to be a real video container
function looksLikeVideo(buf, ext) {
  if (!buf || buf.length < 1024) return false
  if (ext === 'webm' || ext === 'mkv') return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3
  return buf.length > 12 && buf.toString('latin1', 4, 8) === 'ftyp'
}
// reads a raw upload up to `limit`; past the limit it stops buffering but keeps draining,
// so the visitor gets a clean 413 instead of a dropped connection
function readBodyBuffer(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0
    let over = false
    const chunks = []
    req.on('data', c => {
      if (over) return
      size += c.length
      if (size > limit) { over = true; chunks.length = 0; reject(new Error('too large')); return }
      chunks.push(c)
    })
    req.on('end', () => { if (!over) resolve(Buffer.concat(chunks)) })
    req.on('error', reject)
  })
}

// ---- sticker conversions per number per hour, kept on disk so a restart cannot reset it ----
const TT_HOURLY_MAX = Number(process.env.TT_HOURLY_MAX || 12)
const ttHits = new Map()
const TT_STATE_FILE = path.join(path.dirname(SESSIONS_DIR), 'tt-hits.json')
const ttPrune = (now) => {
  for (const [n, arr] of ttHits) {
    const keep = arr.filter(t => now - t < 3600 * 1000)
    if (keep.length) ttHits.set(n, keep); else ttHits.delete(n)
  }
}
let ttSaveTimer = null
const ttSave = () => {
  if (ttSaveTimer) return
  ttSaveTimer = setTimeout(async () => {
    ttSaveTimer = null
    try { await fs.writeFile(TT_STATE_FILE, JSON.stringify([...ttHits])) } catch (e) { log('tt hits save failed', String(e?.message || e).slice(0, 120)) }
  }, 200)
  ttSaveTimer.unref?.()
}
const ttAllowed = (number) => {
  const now = Date.now()
  ttPrune(now)
  const arr = ttHits.get(number) || []
  if (arr.length >= TT_HOURLY_MAX) return false
  arr.push(now)
  ttHits.set(number, arr)
  ttSave()
  return true
}
const loadTtHits = async () => {
  try {
    const raw = await fs.readFile(TT_STATE_FILE, 'utf8')
    const parsed = JSON.parse(raw)
    const now = Date.now()
    for (const [n, times] of parsed) {
      const keep = (Array.isArray(times) ? times : []).filter(t => typeof t === 'number' && now - t < 3600 * 1000)
      if (keep.length) ttHits.set(String(n), keep)
    }
    if (ttHits.size) log('restored sticker counters', ttHits.size)
  } catch (e) { if (e && e.code !== 'ENOENT') log('tt hits load failed', String(e?.message || e).slice(0, 120)) }
}

// ---- pairing slots: one synchronous claim, so parallel requests cannot all pass ----
const PAIR_CODE_TTL_MS = Number(process.env.PAIR_CODE_TTL_MS || 60 * 1000)
const livePairCode = (u) => !!(u && u.code && u.codeAt && Date.now() - Date.parse(u.codeAt) < PAIR_CODE_TTL_MS)
function claimPendingSlot(number) {
  // count, make room and claim all happen without an await, so two requests cannot both see a free slot
  const already = users.get(number)
  if (already) return { ok: true, u: already }
  if (registeredCount() >= MAX_USERS) return { ok: false, full: true }
  while (pendingCount() >= MAX_PENDING) {
    const old = [...users.values()].filter(u => !u.registered && !u.pairing).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))[0]
    if (!old) return { ok: false }
    log('evicting a stale pending pairing', mask(old.number))
    try { old.sock?.end(undefined) } catch {}
    users.delete(old.number)
  }
  const u = userFor(number)
  u.claimedAt = Date.now()
  return { ok: true, u }
}

// ---- control server: public page + pairing, health, owner-only status ----
const selfTestPage = () => `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>فحص الحماية</title>
<style>
:root{--bg:#0b1220;--card:#151c2c;--line:#243049;--txt:#eaf0ff;--dim:#93a0bd;--ok:#25d366;--err:#f85149}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(1200px 600px at 50% -10%,#1b2748,#0b1220 60%);color:var(--txt);font:16px/1.7 -apple-system,"Segoe UI",Tahoma,Arial,sans-serif;padding:18px}
.wrap{max-width:620px;margin:0 auto}
h1{font-size:22px;margin:10px 0 6px}
.sub{color:var(--dim);font-size:14px;margin:0 0 16px}
.row{display:flex;gap:12px;align-items:flex-start;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin-bottom:10px}
.ic{width:26px;height:26px;border-radius:50%;flex:0 0 auto;display:grid;place-items:center;font-weight:700;font-size:15px;background:#26314a;color:var(--dim)}
.ic.ok{background:rgba(37,211,102,.16);color:var(--ok)}
.ic.err{background:rgba(248,81,73,.16);color:var(--err)}
.t{font-weight:600;margin:0}
.d{color:var(--dim);font-size:14px;margin:2px 0 0}
.foot{color:var(--dim);font-size:14px;text-align:center;margin:16px 0 4px}
</style>
</head>
<body><div class="wrap">
<h1>فحص الحماية</h1>
<p class="sub">كل سطر بيجرب حاجة على السيرفر الحقيقي وبيقولهالك بالنتيجة. مفيش حاجة بتتغير ومفيش أي رسالة بتتبعت.</p>
<div id="list"></div>
<div class="foot" id="foot">بيفحص…</div>
</div>
<script>
var list = document.getElementById('list'), foot = document.getElementById('foot');
var passed = 0, total = 0;
function mkRow(title) {
  var d = document.createElement('div'); d.className = 'row';
  var ic = document.createElement('div'); ic.className = 'ic'; ic.textContent = '…';
  var box = document.createElement('div');
  var t = document.createElement('p'); t.className = 't'; t.textContent = title;
  var p = document.createElement('p'); p.className = 'd'; p.textContent = 'بيفحص…';
  box.appendChild(t); box.appendChild(p); d.appendChild(ic); d.appendChild(box); list.appendChild(d);
  return { ic: ic, p: p };
}
function done(r, ok, text) {
  r.ic.className = 'ic ' + (ok ? 'ok' : 'err');
  r.ic.textContent = ok ? '✓' : '✕';
  r.p.textContent = text;
  total++; if (ok) passed++;
  foot.textContent = passed + ' من ' + total + ' تمام';
  return ok;
}
function J(u, o) {
  return fetch(u, o).then(function (r) {
    return r.text().then(function (t) {
      var b = null; try { b = JSON.parse(t); } catch (e) {}
      return { s: r.status, b: b, h: r.headers };
    });
  }).catch(function (e) { return { s: 0, b: null, h: null }; });
}
(async function () {
  var who = await J('/api/whoami');
  var owner = !!(who.b && who.b.owner);

  var r1 = mkRow('طلب فيه كوكي مشوّه (اللي كان بيوقّف البوت)');
  if (!owner) {
    document.cookie = 'bs=%zz; Path=/';
    var bad = await J('/status');
    document.cookie = 'bs=; Max-Age=0; Path=/';
    var heal = await J('/health');
    var ok1 = bad.s === 401 && heal.s === 200;
    done(r1, ok1, ok1 ? 'الطلب المشوّه رجع 401 والسيرفر فضل شغال بعده (الصحة 200).' : 'الطلب رجع ' + bad.s + ' والصحة ' + heal.s + '.');
  } else {
    var pr = await J('/api/selftest/probe?value=%25zz');
    var heal2 = await J('/health');
    var ok1b = pr.s === 200 && pr.b && pr.b.ok === true && heal2.s === 200;
    done(r1, ok1b, ok1b ? 'المتصفح ده متفعّل بكودك، فجرّبنا نفس الدالة بقيمة مشوّهة من غير ما نلمس الكوكي بتاعك، والسيرفر فضل شغال.' : 'الرد كان ' + pr.s + ' والصحة ' + heal2.s + '.');
  }

  var r2 = mkRow('حد يعرف رقم مش بتاعه يبعت ملصق');
  var st = await J('/api/sticker', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://vt.tiktok.com/ZSsWHn4dc/', number: '201000000000' }) });
  var ok2 = st.s === 409;
  done(r2, ok2, ok2 ? 'رقم مش مربوط اترفض (409) ومفيش أي ملصق اتبعت.' : 'الرد كان ' + st.s + '، يعني الطلب عدّي.');

  var r3 = mkRow('لينك مش بتاع تيك توك');
  var bu = await J('/api/sticker', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://evil.example/x', number: '201000000000' }) });
  var ok3 = bu.s === 400;
  done(r3, ok3, ok3 ? 'اللينك الغريب اترفض قبل أي تنزيل.' : 'الرد كان ' + bu.s + '.');

  var r4 = mkRow('أرقام المستخدمين مش ظاهرة لأي زائر');
  var ss = await J('/api/status?anon=1');
  var ok4 = ss.s === 200 && ss.b && !('users' in ss.b);
  done(r4, ok4, ok4 ? 'الزائر العادي بياخد رد فاضي من غير عدد المستخدمين.' : 'الرد فيه بيانات زيادة.');

  var r5 = mkRow('السجل وصفحة التحكم مقفولين من غير الكود');
  var a1 = await J('/api/logs?anon=1'), a2 = await J('/logs?anon=1');
  var ok5 = a1.s === 401 && a2.s === 401;
  done(r5, ok5, ok5 ? 'الاتنين رجعوا 401 من غير الكود.' : 'الردود كانت ' + a1.s + ' و ' + a2.s + '.');

  var r6 = mkRow('محاولة الوصول لملفات السيرفر');
  var t1 = await J('/%2e%2e%2fbot.js'), t2 = await J('/..%2f..%2fetc%2fpasswd');
  var ok6 = t1.s !== 200 && t2.s !== 200;
  done(r6, ok6, ok6 ? 'المحاولات اترفضت (' + t1.s + ' و ' + t2.s + ') ومفيش أي ملف رجع.' : 'فيه ملف رجع 200.');

  var r7 = mkRow('هيدرز الحماية على الصفحات');
  var hp = await J('/');
  var xf = hp.h ? (hp.h.get('x-frame-options') || '') : '';
  var nx = hp.h ? (hp.h.get('x-content-type-options') || '') : '';
  var ok7 = xf.toUpperCase().indexOf('DENY') >= 0 && nx.toLowerCase().indexOf('nosniff') >= 0;
  done(r7, ok7, ok7 ? 'الصفحة بتمنع إن حد يحطها في إطار وبتقفل تخمين نوع الملف.' : 'الهيدرز ناقصة.');

  foot.textContent = passed + ' من ' + total + ' تمام' + (passed === total ? ' ✅' : '');
})();
</script>
</body></html>`

function readRawBody(req, limit = 200000) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', c => {
      size += c.length
      if (size > limit) { reject(new Error('too large')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function tgSupport(method, payload) {
  try {
    const r = await fetch('https://api.telegram.org/bot' + TG_SUPPORT_TOKEN + '/' + method, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    })
    const body = await r.json().catch(() => ({}))
    if (!body.ok) log('support telegram error', method, JSON.stringify(body).slice(0, 200))
    return body
  } catch (e) {
    log('support telegram failed', method, String(e?.message || e).slice(0, 200))
    return { ok: false }
  }
}

async function handleSupportUpdate(update) {
  if (!TG_SUPPORT_TOKEN || !TG_SUPPORT_OWNER) return
  const msg = update.message || update.edited_message
  if (!msg || !msg.chat) return
  const chatId = String(msg.chat.id)

  // the owner replying (Telegram Reply) on a relayed message goes back to that visitor
  if (chatId === String(TG_SUPPORT_OWNER)) {
    const quoted = msg.reply_to_message
    if (!quoted) return
    const target = supportMap.get(quoted.message_id)
    if (!target) {
      // never read a chat id out of the quoted text: that text is the visitor's own words,
      // so anyone could plant a chat id and steer the owner's reply to another chat
      log('support reply has no visitor to go to', quoted.message_id)
      await tgSupport('sendMessage', {
        chat_id: TG_SUPPORT_OWNER,
        text: 'مش قادر أوصل الرد للزائر من الرسالة دي. رد على رسالة أحدث من الزائر عشان توصله.',
        reply_to_message_id: msg.message_id
      })
      return
    }
    const replyText = msg.text || msg.caption || ''
    if (!replyText) return
    const sent = await tgSupport('sendMessage', { chat_id: target, text: replyText })
    if (!sent.ok) {
      await tgSupport('sendMessage', { chat_id: TG_SUPPORT_OWNER, text: 'الرد مش راح للزائر. يمكن الزائر قافل المحادثة مع البوت.', reply_to_message_id: msg.message_id })
    } else {
      log('support reply forwarded to', target)
    }
    return
  }

  const now = Date.now()
  const seen = (supportHits.get(chatId) || []).filter(t => now - t < SUPPORT_WINDOW_MS)
  if (seen.length >= SUPPORT_MAX_PER_WINDOW) return
  seen.push(now)
  supportHits.set(chatId, seen)

  const from = msg.from || {}
  const who = [from.first_name, from.last_name].filter(Boolean).join(' ') || 'زائر'
  const handle = from.username ? '@' + from.username : 'بدون يوزر'
  const header = 'رسالة من ' + who + ' (' + handle + ')\nchat id: ' + chatId + '\n—————'

  const copied = await tgSupport('copyMessage', {
    chat_id: TG_SUPPORT_OWNER,
    from_chat_id: chatId,
    message_id: msg.message_id
  })
  if (!copied.ok) {
    const text = msg.text || msg.caption || '(رسالة من نوع مش مدعوم)'
    const h = await tgSupport('sendMessage', { chat_id: TG_SUPPORT_OWNER, text: header + '\n' + text })
    if (h.ok && h.result) supportMap.set(h.result.message_id, chatId)
  } else {
    supportMap.set(copied.result.message_id, chatId)
    const h = await tgSupport('sendMessage', { chat_id: TG_SUPPORT_OWNER, text: header, reply_to_message_id: copied.result.message_id })
    if (h.ok && h.result) supportMap.set(h.result.message_id, chatId)
  }

  if (!msg.reply_mark) {
    await tgSupport('sendMessage', { chat_id: chatId, text: 'وصلت رسالتك ✅ هنرد عليك هنا في أقرب وقت.' })
  }
  log('support relayed', chatId)
}

// every response carries these; the site has no external scripts, fonts or images
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; script-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data: https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
  'permissions-policy': 'geolocation=(), microphone=(), camera=(), payment=(), usb=()'
}

const handleRequest = async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const send = (code, body, type = 'application/json') => {
    res.writeHead(code, {
      ...SECURITY_HEADERS,
      'content-type': type,
      'cache-control': 'no-store'
    })
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }
  if (url.pathname === '/health') return send(200, 'ok', 'text/plain')
  // ---- the 24-hour full-video links ----
  if (url.pathname.startsWith('/v/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, { error: 'method not allowed' })
    if (!ipAllowed('v:' + clientIp(req), 240, 60 * 60 * 1000)) return send(429, { error: 'طلبات كتير. جرب بعد شوية.' })
    const token = url.pathname.slice(3)
    const v = await resolveVideo(VIDEOS_DIR, token)
    if (!v) return send(404, { error: 'اللينك مش موجود.' })
    if (v.expired) {
      await removeVideo(VIDEOS_DIR, token)
      return send(410, { error: 'اللينك خلص. اللينكات شغالة ٢٤ ساعة.' })
    }
    return sendVideoStream(req, res, { file: v.file, bytes: v.bytes, headers: SECURITY_HEADERS })
  }
  // Telegram webhook for the support bot (no auth: Telegram cannot send our token)
  if (url.pathname.startsWith('/tg/')) {
    if (!TG_SUPPORT_SECRET || url.pathname !== '/tg/' + TG_SUPPORT_SECRET) return send(404, { error: 'not found' })
    // the URL secret alone is not enough: Telegram echoes the secret_token we registered with it
    if (String(req.headers['x-telegram-bot-api-secret-token'] || '') !== TG_SUPPORT_SECRET) return send(403, { error: 'forbidden' })
    if (req.method !== 'POST') return send(405, { error: 'method not allowed' })
    let raw = ''
    try { raw = await readRawBody(req) } catch { return send(413, { error: 'too large' }) }
    send(200, 'ok', 'text/plain')
    try {
      handleSupportUpdate(JSON.parse(raw)).catch(e => log('support update failed', String(e?.message || e).slice(0, 200)))
    } catch {}
    return
  }
  // the static site lives in ./web; if the folder is missing we fall back to the built-in page
  {
    const WEB_FILES = { '/': 'index.html', '/index.html': 'index.html', '/app.js': 'app.js', '/ui.js': 'ui.js', '/demo.js': 'demo.js',
      '/robots.txt': 'robots.txt', '/sitemap.xml': 'sitemap.xml', '/og-image.png': 'og-image.png', '/favicon.svg': 'favicon.svg',
      '/how-to-voice-sticker': 'how-to-voice-sticker.html', '/tiktok-to-sticker': 'tiktok-to-sticker.html', '/faq': 'faq.html',
      '/contact': 'contact.html', '/i18n.js': 'i18n.js',
      '/en': 'en/index.html', '/en/': 'en/index.html',
      '/en/how-to-voice-sticker': 'en/how-to-voice-sticker.html',
      '/en/tiktok-to-sticker': 'en/tiktok-to-sticker.html', '/en/faq': 'en/faq.html' }
    const WEB_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' }
    const name = WEB_FILES[url.pathname]
    if (name && (req.method === 'GET' || req.method === 'HEAD')) {
      try {
        // assets live in ./web; og-image.png may also sit at the repo root
        let buf = null
        for (const cand of ['./web/' + name, './' + name]) {
          try { buf = await fs.readFile(new URL(cand, import.meta.url)); break } catch {}
        }
        if (!buf && name === 'og-image.png') {
          try { buf = Buffer.from((await fs.readFile(new URL('./web/og-image.b64', import.meta.url), 'utf8')).trim(), 'base64') } catch {}
        }
        if (!buf) throw new Error('missing ' + name)
        const type = WEB_TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream'
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'content-type': type,
          'cache-control': name === 'index.html' ? 'no-store' : 'public, max-age=300'
        })
        return res.end(req.method === 'HEAD' ? undefined : buf)
      } catch (e) { log('web file missing, falling back to built-in page', name, e && e.message) }
    }
  }
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    return send(200, page({}), 'text/html; charset=utf-8')
  }
  // ---- try it before linking: a visitor's clip comes back as a sticker, nothing stored ----
  if (url.pathname === '/api/try' && req.method === 'POST') {
    if (!ipAllowed('t:' + clientIp(req), TRY_HOURLY_MAX, 60 * 60 * 1000)) return send(429, { error: 'جربت كتير من الشبكة دي. استنى شوية وجرب تاني.' })
    const shape = String(url.searchParams.get('shape') || '') === 'heart' ? 'heart' : 'square'
    const ctype = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
    const videoExt = TRY_TYPES[ctype]
    const imageExt = TRY_IMAGE_TYPES[ctype]
    const isImage = !videoExt && !!imageExt
    const ext = videoExt || imageExt
    if (!ext) return send(415, { error: 'الملف ده مش فيديو ولا صورة. ارفع فيديو mp4 أو mov أو webm، أو صورة png أو jpg أو webp.' })
    let buf = null
    try { buf = await readBodyBuffer(req, TRY_MAX_BYTES) } catch { return send(413, { error: 'الملف كبير. ارفع حاجة أصغر من ٨ ميجا.' }) }
    if (!buf || !buf.length) return send(400, { error: 'الملف فاضي.' })
    if (isImage ? !looksLikeImage(buf, ext) : !looksLikeVideo(buf, ext)) return send(415, { error: isImage ? 'الملف ده مش صورة صالحة.' : 'الملف ده مش فيديو صالح.' })
    if (!convertAcquire()) return send(503, { error: 'الموقع مشغول دلوقتي، جرب تاني بعد شوية' })
    const id = 'try' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex')
    const dir = path.join(WORK_DIR, id)
    try {
      await fs.mkdir(dir, { recursive: true })
      const inputPath = path.join(dir, 'in.' + ext)
      await fs.writeFile(inputPath, buf)
      buf = null
      if (isImage) {
        const ri = await makeImageSticker({ inputPath, outDir: dir, maxBytes: 430 * 1024, shape })
        const stickerI = await fs.readFile(ri.webpPath)
        log('try image conversion', JSON.stringify({ shape: ri.shape, kb: Math.round(ri.bytes / 1024) }))
        pushEvent('ok', 'تجربة صورة من غير ربط: ملصق ' + (ri.shape === 'heart' ? 'قلب' : 'مربع') + ' ' + Math.round(ri.bytes / 1024) + ' كيلو')
        return send(200, { ok: true, kind: 'image', shape: ri.shape, seconds: 0, kb: Math.round(ri.bytes / 1024), sticker: stickerI.toString('base64'), audio: null })
      }
      const info = await probe(inputPath)
      if (!info.hasVideo) return send(415, { error: 'الملف ده مفيهوش فيديو.' })
      const r = await makeSoundSticker({ inputPath, outDir: dir, maxSeconds: TRY_SECONDS, maxBytes: 430 * 1024, shape })
      const sticker = await fs.readFile(r.webpPath)
      const audio = r.hasAudio ? await fs.readFile(r.oggPath) : null
      log('try conversion', JSON.stringify({ shape: r.shape, kb: Math.round(r.bytes / 1024), seconds: r.seconds, audio: !!audio }))
      pushEvent('ok', 'تجربة من غير ربط: ملصق ' + (r.shape === 'heart' ? 'قلب' : 'مربع') + ' ' + Math.round(r.bytes / 1024) + ' كيلو' + (audio ? '، بصوت' : ''))
      return send(200, {
        ok: true,
        shape: r.shape,
        seconds: Math.round(r.seconds * 10) / 10,
        kb: Math.round(r.bytes / 1024),
        sticker: sticker.toString('base64'),
        audio: audio ? audio.toString('base64') : null
      })
    } catch (e) {
      const msg = String((e && e.message) || e)
      log('try conversion failed', msg.slice(0, 200))
      if (/even at lowest quality/.test(msg)) return send(400, { error: isImage ? 'الصورة دي تفاصيلها كتير، مش بتتحول لملصق بحجم مسموح. جرب صورة أبسط.' : 'الفيديو ده تفاصيله كتير، مش بيتحول لملصق بحجم مسموح. جرب فيديو أبسط.' })
      if (/no video stream/.test(msg)) return send(415, { error: 'الملف ده مفيهوش فيديو.' })
      return send(500, { error: 'حصلت مشكلة وأنا بحوّل الفيديو. جرب تاني.' })
    } finally {
      // every path, including a throw: the visitor's video and the sticker leave no trace
      try { await fs.rm(dir, { recursive: true, force: true }) } catch {}
      convertRelease()
    }
  }
  // ---- tiktok link -> sound sticker -> straight into the number's own self chat ----
  const TT_CDN = /(^|\.)(tiktokcdn\.com|tiktokcdn-us\.com|tiktok\.com|tiktokv\.com|tikwm\.com)$/i
  // Accepts the number in any reasonable shape: exact key, or a local form that
  // ends with the same digits (e.g. 01559077557 vs 201559077557). Only when unambiguous.
  const resolveNumber = (digits) => {
    if (!digits) return null
    if (users.has(digits)) return digits
    const cands = [...users.keys()].filter(k => k.length >= 9 && (k.endsWith(digits) || digits.endsWith(k)))
    return cands.length === 1 ? cands[0] : null
  }
  if (url.pathname === '/api/session' && req.method === 'GET') {
    if (!ipAllowed('s:' + clientIp(req), 60, 60 * 60 * 1000)) return send(429, { error: 'طلبات كتير. جرب بعد شوية.' })
    const number = String(url.searchParams.get('number') || '').replace(/\D/g, '')
    // exact match only: no probing other people's numbers through a suffix
    const key = users.has(number) ? number : null
    const u = key ? users.get(key) : null
    // a stranger must not learn from this endpoint whether a number is linked: unless the
    // browser holds that number's bsk cookie (or the owner token), the answer is always "not paired"
    const proven = authed(req, url) || !!(u && u.secret && cookieOf(req, 'bsk') === stickerKey(u))
    if (!proven) return send(200, { paired: false, connected: false, number: null })
    return send(200, { paired: !!(u && u.registered), connected: !!(u && u.connection === 'open' && u.sock), number: authed(req, url) ? (key || null) : null })
  }
  if (url.pathname === '/api/sticker' && req.method === 'POST') {
    let raw = ''
    try { raw = await readRawBody(req, 4096) } catch { return send(413, { error: 'الطلب كبير أوي.' }) }
    let link = ''
    let number = ''
    let dry = false
    let stickerLang = ''
    let shapeReq = ''
    let secondsReq = 0
    try { const b = JSON.parse(raw || '{}'); link = String(b.url || '').trim(); number = String(b.number || '').replace(/\D/g, ''); dry = !!b.dry; stickerLang = String(b.lang || ''); shapeReq = String(b.shape || ''); secondsReq = Number(b.seconds || 0) } catch {}
    const canDry = !!(dry && tokenOk(req.headers['x-control-token'] || ''))
    if (!/^https?:\/\/([a-z0-9-]+\.)*(tiktok\.com|tiktokv\.com)\//i.test(link)) return send(400, { error: 'حط لينك تيك توك صحيح.' })
    if (!canDry && (number.length < 8 || number.length > 15)) return send(400, { error: 'اكتب رقمك في خانة الربط فوق الأول.' })
    if (!canDry && !ipAllowed('k:' + clientIp(req), 30, 60 * 60 * 1000)) return send(429, { error: 'طلبات كتير. جرب بعد شوية.' })
    // the sticker box has to name the number exactly; suffix matching stays on the pair path
    const key = users.has(number) ? number : null
    const u = key ? users.get(key) : null
    setLang(u, stickerLang)
    if (shapeReq === 'heart' || shapeReq === 'square') setShape(u, shapeReq)
    const shape = shapeReq === 'heart' ? 'heart' : (u ? userShape(u) : 'square')
    if (LENGTHS.includes(secondsReq)) setLen(u, secondsReq)
    const clipSeconds = u ? userLen(u) : pickLen(secondsReq)
    if (!canDry) {
      // knowing the number is not owning it: the browser that linked it holds bsk, or the owner token is present.
      // this check comes first so "not linked" and "not this browser" give a stranger the same answer.
      const proven = authed(req, url) || !!(u && u.secret && cookieOf(req, 'bsk') === stickerKey(u))
      if (!proven) return send(409, { error: 'الصندوق ده مش مفعّل من المتصفح ده. افتح لينك السجل بتاعك مرة واحدة من المتصفح ده، أو اربط رقمك من فوق.' })
      if (!u || !u.registered) return send(409, { error: 'الرقم ده مش مربوط لسه. اربط رقمك من خطوات الربط فوق، وبعدها ارجع هنا.' })
      if (u.connection !== 'open' || !u.sock) return send(409, { error: 'الرقم مربوط بس مش متصل دلوقتي. افتح واتساب من الموبايل واستنى ثانية وجرب تاني.' })
      if (!ttAllowed(number)) return send(429, { error: 'طلبات كتير من الرقم ده. استنى شوية وجرب تاني.' })
    }
    if (!convertAcquire()) return send(503, { error: 'الموقع مشغول دلوقتي، جرب تاني بعد شوية' })
    try {
    const tt = await resolveTikTok(link)
    if (tt.error === 'unreachable') {
      log('tiktok api failed', tt.detail)
      return send(504, { error: 'مش قادر أوصل لتيك توك دلوقتي. جرب تاني بعد شوية.' })
    }
    if (tt.error) {
      log('tiktok refused', link.slice(0, 60), tt.detail)
      return send(502, { error: 'تيك توك رفض الطلب ده دلوقتي. جرب لينك تاني أو بعد شوية.' })
    }
    const d = tt.data
    const playUrl = tt.playUrl
    const willTrim = Number(d.duration || 0) > (u ? userLen(u) : pickLen(secondsReq)) + 0.5
    if (Number(d.size || 0) > MAX_VIDEO_BYTES) return send(400, { error: 'الفيديو أكبر من ٤٨ ميجا. جرب فيديو أصغر.' })
    const id = 'tt' + Date.now().toString(36)
    const dir = path.join(WORK_DIR, (u ? u.number : 'dry') + '-' + id)
    try {
      const got = await fetchTikTokVideo(playUrl, { maxBytes: MAX_VIDEO_BYTES })
      if (got.error === 'big') return send(400, { error: 'الفيديو أكبر من ٤٨ ميجا. جرب فيديو أصغر.' })
      if (got.error) return send(502, { error: 'تيك توك رفض تنزيل الفيديو ده. جرب لينك تاني.' })
      await fs.mkdir(dir, { recursive: true })
      const inputPath = path.join(dir, 'in.mp4')
      await fs.writeFile(inputPath, got.buffer)
      const inInfo = await probe(inputPath)
      let audioPath = null
      if (!inInfo.hasAudio) {
        const mu = await fetchTikTokMusic(d)
        if (mu.buffer) {
          audioPath = path.join(dir, 'audio.src')
          await fs.writeFile(audioPath, mu.buffer)
          log('tiktok video had no audio, using its music track', mu.bytes)
        } else if (mu.error !== 'none') log('music fetch failed', mu.error)
      }
      const r2 = await stickerWithFallback({ inputPath, outDir: dir, maxSeconds: clipSeconds, audioPath, maxBytes: 430 * 1024, shape })
      if (!r2) return send(400, { error: 'الفيديو ده تفاصيله كتير، مش بيتحول لملصق بحجم مسموح. جرب فيديو أبسط.' })
      const usedSeconds = Math.round(r2.seconds)
      const trimmed = willTrim || usedSeconds < Math.round(Number(d.duration || 0))
      const sticker = await fs.readFile(r2.webpPath)
      // hdplay/play are TikTok's clean copies; wmplay is the one with the watermark
      const cleanCopy = tt.clean
      let videoLink = null
      if (canDry) return send(200, { ok: true, dry: true, seconds: usedSeconds, kb: Math.round(r2.bytes / 1024), audio: !!r2.hasAudio, audioBytes: r2.audioBytes, inputAudio: !!inInfo.hasAudio, musicTrack: !!audioPath, trimmed, shape: r2.shape })
      const jid = jidNormalizedUser(u.sock.user.id)
      assertSelf(u, jid)
      if (r2.hasAudio) {
        const audio = await fs.readFile(r2.oggPath)
        await sendSoundSticker(u.sock, jid, { sticker, audio, mimetype: 'audio/ogg; codecs=opus', seconds: Math.round(r2.seconds), isAnimated: true })
      } else {
        await u.sock.sendMessage(jid, { sticker })
      }
      await bumpStickers()
      // the link is only minted once the sticker has actually gone out
      try {
        const vm = await saveVideo({ dir: VIDEOS_DIR, srcPath: inputPath, number: u.number })
        videoLink = PUBLIC_BASE + '/v/' + vm.token
      } catch (e) { log('video link failed', String(e?.message || e).slice(0, 120)) }
      if (videoLink) {
        try { await sendText(u, linkText(cleanCopy ? 'clean' : 'wm', videoLink, userLang(u))) } catch (e) { log('link send failed', String(e?.message || e).slice(0, 120)) }
      }
      log('sent sticker from page', JSON.stringify({ number: u.number.slice(-3), shape: r2.shape, seconds: r2.seconds, bytes: r2.bytes, audio: r2.hasAudio, audioBytes: r2.audioBytes, inputAudio: !!inInfo.hasAudio, music: !!audioPath }))
      pushEvent('ok', 'ملصق من لينك لـ ' + mask(u.number) + ': ' + Math.round(r2.bytes / 1024) + ' كيلو' + (r2.hasAudio ? '، بصوت' : '، من غير صوت'))
      return send(200, { ok: true, seconds: usedSeconds, kb: Math.round(r2.bytes / 1024), audio: !!r2.hasAudio, audioBytes: r2.audioBytes, trimmed, shape: r2.shape, video: videoLink })
    } catch (e) {
      log('tiktok sticker failed', e && e.message)
      return send(500, canDry ? { error: 'حصلت مشكلة وأنا بجهز الملصق. جرب تاني.', detail: String(e && e.message).slice(0, 160) } : { error: 'حصلت مشكلة وأنا بجهز الملصق. جرب تاني.' })
    } finally {
      try { await fs.rm(dir, { recursive: true, force: true }) } catch {}
    }
    } finally { convertRelease() }
  }
  if (url.pathname === '/api/status') {
    // the page only needs to know the bot is up; the counts are for the owner
    const uptimeSeconds = Math.max(0, Math.floor((Date.now() - STARTED_AT) / 1000))
    const startedAt = new Date(STARTED_AT).toISOString()
    const launchedAt = LAUNCHED_AT
    const stickers = stickersTotal
    if (!authed(req, url)) return send(200, { ok: true, uptimeSeconds, startedAt, launchedAt, stickers })
    return send(200, { users: registeredCount(), connected: connectedCount(), uptimeSeconds, startedAt, launchedAt, stickers })
  }
  if (url.pathname === '/api/pair' && req.method === 'POST') {
    let raw = ''
    try { raw = await readRawBody(req, 2048) } catch { return send(413, { error: 'الطلب كبير أوي.' }) }
    let number = ''
    let pairLang = ''
    try {
      const body = JSON.parse(raw || '{}')
      number = String(body.number || '').replace(/\D/g, '')
      pairLang = String(body.lang || '')
    } catch {}
    if (!ipAllowed('p:' + clientIp(req), 5, 60 * 60 * 1000)) return send(429, { error: 'طلبات كتير من الشبكة دي. جرب بعد شوية.' })
    if (number.length < 8 || number.length > 15) return send(400, { error: 'اكتب الرقم بالكود الدولي، مثال 201234567890' })
    if (/^0/.test(number)) return send(400, { error: 'اكتب الرقم بالكود الدولي من غير ٠ في الأول، مثال 201559077557.' })
    const key0 = resolveNumber(number)
    const existing = key0 ? users.get(key0) : null
    if (existing?.registered) {
      log('pair asked for an already-paired number', mask(existing.number))
      // only the browser that linked it, or the owner, is told it is linked;
      // anyone else gets a neutral answer so the endpoint cannot be used to probe numbers
      const proven = authed(req, url) || (existing.secret && cookieOf(req, 'bsk') === stickerKey(existing))
      if (!proven) return send(409, { error: 'لو الرقم ده مربوط قبل كده، افتح نفس المتصفح اللي ربطت منه، أو كلم الدعم من صفحة كلّمنا.' })
      return send(200, { already: true, connected: existing.connection === 'open', number: authed(req, url) ? existing.number : null })
    }
    const keyFor = key0 || number
    // a code that is still live, or a request already minting one, keeps its socket
    if (existing && !existing.registered && (existing.pairing || livePairCode(existing))) {
      return send(429, { error: 'استنى شوية، فيه كود لسه شغال للرقم ده. جربه الأول، أو استنى دقيقة وجرب تاني.' })
    }
    if (!pairGlobalAllowed(keyFor)) return send(429, { error: 'الخدمة مشغولة دلوقتي. جرب بعد شوية.' })
    const gate = pairAllowed(keyFor)
    if (!gate.ok) {
      if (gate.hourly) return send(429, { error: 'طلبت كود كتير للرقم ده. استنى ساعة وجرب تاني.' })
      return send(429, { error: `استنى ${Math.ceil((gate.wait || 60) / 60)} دقيقة قبل ما تطلب كود جديد.` })
    }
    // claim the slot and mark the number as pairing in one synchronous step
    const claim = claimPendingSlot(keyFor)
    if (!claim.ok) return send(429, { error: claim.full ? 'الخدمة كاملة دلوقتي. جرب تاني بعد شوية.' : 'الخدمة مشغولة دلوقتي. جرب بعد شوية.' })
    const u = claim.u
    u.pairing = true
    setLang(u, pairLang)
    u.lastPairAt = Date.now()
    u.pairTimes.push(u.lastPairAt)
    let code = null
    try { code = await requestPair(keyFor) } finally { u.pairing = false }
    // this browser did the linking, so it gets the cookie the sticker box asks for
    const fresh = users.get(keyFor)
    if (code && fresh) res.setHeader('set-cookie', 'bsk=' + stickerKey(fresh) + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000')
    if (!code) return send(504, { error: 'السيرفر مش قادر يطلع كود دلوقتي. جرب تاني بعد شوية.' })
    return send(200, { code })
  }
  if (url.pathname === '/api/unlink' && req.method === 'POST') {
    let raw = ''
    try { raw = await readRawBody(req, 1024) } catch { return send(413, { error: 'الطلب كبير أوي.' }) }
    let number = ''
    try { number = String(JSON.parse(raw || '{}').number || '').replace(/\D/g, '') } catch {}
    const key = users.has(number) ? number : null
    const u = key ? users.get(key) : null
    // only the browser that linked this number can unlink it, and everyone else gets one answer
    // that does not say whether the number exists or is linked
    const proven = authed(req, url) || !!(u && u.secret && cookieOf(req, 'bsk') === stickerKey(u))
    if (!proven) return send(403, { error: 'الفصل لازم يتم من نفس المتصفح اللي ربط الرقم.' })
    if (!u || !u.registered) return send(404, { error: 'الرقم ده مش مربوط أصلًا.' })
    try { await u.sock?.logout() } catch {}
    try { u.sock?.end(undefined) } catch {}
    await fs.rm(u.dir, { recursive: true, force: true }).catch(() => {})
    u.sock = null
    u.connection = 'logged_out'
    u.registered = false
    users.delete(u.number)
    log('unlinked by owner', mask(u.number))
    pushEvent('warn', 'فصل الرقم ' + mask(u.number) + ' من الصفحة')
    return send(200, { ok: true })
  }
  if (url.pathname === '/api/whoami') {
    return send(200, { owner: authed(req, url) })
  }
  // runs the real cookie reader on a hostile value, so the page can prove it no longer throws
  if (url.pathname === '/api/selftest/probe') {
    const raw = String(url.searchParams.get('value') || '%')
    let threw = false
    let out = ''
    try { out = cookieOf({ headers: { cookie: 'bs=' + raw } }, 'bs') } catch { threw = true }
    return send(200, { ok: !threw, threw, value: String(out).slice(0, 20) })
  }
  if (req.method === 'GET' && url.pathname === '/selftest') {
    return send(200, selfTestPage(), 'text/html; charset=utf-8')
  }
  if (!authed(req, url)) return send(401, { error: 'unauthorized' })
  if (req.method === 'GET' && (url.pathname === '/logs' || url.pathname === '/logs/')) {
    if (TOKEN) res.setHeader('set-cookie', 'bs=' + encodeURIComponent(TOKEN) + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000')
    return send(200, logsPage(), 'text/html; charset=utf-8')
  }
  if (url.pathname === '/api/logs') {
    return send(200, { events: events.slice(-200).reverse() })
  }
  if (url.pathname === '/status') {
    return send(200, {
      uptime: Math.round(process.uptime()),
      users: [...users.values()].map(u => ({
        number: u.number.slice(0, 4) + '***' + u.number.slice(-2),
        registered: u.registered,
        connection: u.connection,
        lastError: u.lastError
      }))
    })
  }
  return send(404, { error: 'not found' })
}
// one bad request must never take the bot down: anything unexpected becomes a 500
const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((e) => {
    log('request failed', String(e?.message || e).slice(0, 200))
    try {
      res.writeHead(500, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end('{"error":"server error"}')
    } catch {}
  })
})
server.requestTimeout = 60000
server.headersTimeout = 20000

server.listen(PORT, () => log('control server on', PORT))

// keep-alive: free hosts sleep without inbound traffic
const selfUrl = process.env.RENDER_EXTERNAL_URL
  || (process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : '')
  || (process.env.PUBLIC_URL || '')
if (selfUrl) {
  setInterval(() => {
    fetch(selfUrl.replace(/\/$/, '') + '/health').catch(() => {})
  }, 4 * 60 * 1000)
}

// drop half-finished pairing folders so the disk does not fill with junk
setInterval(() => {
  const now = Date.now()
  for (const u of [...users.values()]) {
    if (u.registered) continue
    if (now - u.createdAt < PENDING_TTL_MS) continue
    try { if (u.sock) u.sock.end(undefined) } catch {}
    users.delete(u.number)
    fs.rm(u.dir, { recursive: true, force: true }).catch(() => {})
    log('dropped stale pending session', u.number.slice(-3))
    pushEvent('info', 'اتشال ربط ناقص لـ ' + mask(u.number))
  }
}, 5 * 60 * 1000)

const boot = async () => {
  await ensureDirs()
  await loadStats()
  await loadLangs()
  await loadShapes()
  await loadLens()
  await migrateLegacy()
  const entries = await fs.readdir(SESSIONS_DIR, { withFileTypes: true }).catch(() => [])
  for (const e of entries) {
    if (!e.isDirectory()) continue
    const number = e.name.replace(/\D/g, '')
    if (number.length < 8) continue
    if (!existsSync(path.join(SESSIONS_DIR, e.name, 'creds.json'))) continue
    const u = userFor(number)
    connectUser(u).catch(err => log('boot connect failed', number.slice(-3), err?.message))
  }
  log('booted with', users.size, 'session folders')
  pushEvent('info', 'البوت اشتغل: ' + users.size + ' رقم مربوط')
}
boot().catch(e => { log('startup failed', e?.message); process.exit(1) })
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import pino from 'pino'
import makeWASocket, {
  fetchLatestWaWebVersion,
  useMultiFileAuthState,
  DisconnectReason,
  jidNormalizedUser,
  downloadMediaMessage,
  prepareWAMessageMedia,
  generateWAMessageFromContent,
  generateMessageIDV2
} from '@whiskeysockets/baileys'
import { makeSoundSticker, makeImageSticker, probe } from './media.js'
import { page } from './page.js'
import { logsPage } from './logs-page.js'
import ffmpegStatic from 'ffmpeg-static'
import ffprobeStatic from 'ffprobe-static'

import { existsSync } from 'node:fs'
if (!process.env.FFMPEG_PATH && ffmpegStatic && existsSync(ffmpegStatic)) process.env.FFMPEG_PATH = ffmpegStatic
if (!process.env.FFPROBE_PATH && ffprobeStatic?.path && existsSync(ffprobeStatic.path)) process.env.FFPROBE_PATH = ffprobeStatic.path


// A sound sticker is a normal sticker message with the audio attached on StickerMessage.audioMessage
// (field 26). Upstream Baileys declares that field, so we build the message ourselves instead of
// depending on a fork: upload both media to WhatsApp, wire the audio onto the sticker, relay it.
const isAnimatedWebp = (buf) => Buffer.isBuffer(buf) && buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.includes('ANIM')
async function sendSoundSticker(sock, jid, { sticker, audio, mimetype = 'audio/ogg; codecs=opus', seconds, isAnimated } = {}, options = {}) {
  if (!sock || !sock.waUploadToServer) throw new Error('socket is not ready to upload')
  const stickerBuf = Buffer.isBuffer(sticker) ? sticker : Buffer.from(sticker)
  const audioBuf = Buffer.isBuffer(audio) ? audio : Buffer.from(audio)
  if (/opus/i.test(mimetype) && audioBuf.indexOf('OpusHead') < 0) throw new Error('audio must be Ogg/Opus (OpusHead missing)')
  const upload = sock.waUploadToServer
  const upOpts = { upload, logger: sock.logger }
  const stickerUp = await prepareWAMessageMedia({ sticker: stickerBuf }, upOpts)
  const audioUp = await prepareWAMessageMedia({ audio: audioBuf, mimetype, ptt: false, ...(seconds != null ? { seconds } : {}) }, upOpts)
  const stickerMessage = stickerUp.stickerMessage
  if (!stickerMessage || !audioUp.audioMessage) throw new Error('media upload did not return the expected messages')
  stickerMessage.isAnimated = isAnimated ?? isAnimatedWebp(stickerBuf)
  stickerMessage.stickerSentTs = Date.now()
  stickerMessage.audioMessage = audioUp.audioMessage
  const full = generateWAMessageFromContent(jid, { stickerMessage }, {
    userJid: sock.user?.id,
    messageId: options.messageId || generateMessageIDV2(sock.user?.id)
  })
  await sock.relayMessage(jid, full.message, { messageId: full.key.id })
  return full
}

const PORT = Number(process.env.PORT || 3000)
const TOKEN = process.env.CONTROL_TOKEN || ''
// where one folder per linked number lives; survives restarts on the Railway volume
const SESSIONS_DIR = process.env.SESSIONS_DIR || '/data/sessions'
// the single-session folder used before multi-user; migrated into SESSIONS_DIR at boot
const LEGACY_DIR = process.env.SESSION_DIR || path.join(os.tmpdir(), 'wa-session')
const WORK_DIR = path.join(os.tmpdir(), 'wa-work')
const BOT_NUMBER = (process.env.BOT_NUMBER || '').replace(/\D/g, '')
const MAX_SECONDS = Number(process.env.MAX_SECONDS || 15)
// the visitor picks one of these two lengths; 8 stays the default so nothing changes for anyone who ignores it
const LENGTHS = [8, 15]
const pickLen = (v) => (LENGTHS.includes(Number(v)) ? Number(v) : 8)
const MAX_VIDEO_BYTES = Number(process.env.MAX_VIDEO_BYTES || 48 * 1024 * 1024)
const MAX_AGE_S = Number(process.env.MAX_AGE_S || 1800)
const MAX_USERS = Number(process.env.MAX_USERS || 20)
const PAIR_COOLDOWN_MS = Number(process.env.PAIR_COOLDOWN_MS || 10 * 60 * 1000)
const PAIR_HOURLY_MAX = Number(process.env.PAIR_HOURLY_MAX || 3)
const PENDING_TTL_MS = Number(process.env.PENDING_TTL_MS || 15 * 60 * 1000)

const STARTED_AT = Date.now()
// the day the bot first went live (first Railway deploy of this service); stable across restarts
const LAUNCHED_AT = process.env.LAUNCHED_AT || '2026-12-05'
// all-time sticker count, kept next to the sessions on the Railway volume so restarts do not reset it
const STATS_FILE = process.env.STATS_FILE || path.join(path.dirname(SESSIONS_DIR), 'stats.json')
// the language each number picked on the site, so bot replies can follow it
const LANG_FILE = process.env.LANG_FILE || path.join(path.dirname(SESSIONS_DIR), 'lang.json')
let LANGS = {}
async function loadLangs() { try { LANGS = JSON.parse(await fs.readFile(LANG_FILE, 'utf8')) || {} } catch {} }
function userLang(u) { return (u && (u.lang || LANGS[u.number])) || 'ar' }
function setLang(u, l) {
  if (!u || (l !== 'en' && l !== 'ar')) return
  u.lang = l
  LANGS[u.number] = l
  fs.writeFile(LANG_FILE, JSON.stringify(LANGS)).catch(() => {})
}
// the sticker shape each number picked on the site (square by default), so a video sent in
// the WhatsApp self chat comes back in the same shape the page was set to
const SHAPE_FILE = process.env.SHAPE_FILE || path.join(path.dirname(SESSIONS_DIR), 'shape.json')
let SHAPES = {}
async function loadShapes() { try { SHAPES = JSON.parse(await fs.readFile(SHAPE_FILE, 'utf8')) || {} } catch {} }
function userShape(u) {
  const v = (u && u.shape) || (u && SHAPES[u.number])
  return v === 'heart' ? 'heart' : 'square'
}
function setShape(u, shape) {
  if (!u || (shape !== 'heart' && shape !== 'square')) return
  u.shape = shape
  SHAPES[u.number] = shape
  fs.writeFile(SHAPE_FILE, JSON.stringify(SHAPES)).catch(() => {})
}
// the sticker length each number picked on the site (8s by default)
const LEN_FILE = process.env.LEN_FILE || path.join(path.dirname(SESSIONS_DIR), 'length.json')
let LENGTHS_BY_NUMBER = {}
async function loadLens() { try { LENGTHS_BY_NUMBER = JSON.parse(await fs.readFile(LEN_FILE, 'utf8')) || {} } catch {} }
function userLen(u) {
  const v = (u && u.stickerSeconds) || (u && LENGTHS_BY_NUMBER[u.number])
  return pickLen(v)
}
function setLen(u, seconds) {
  if (!u || !LENGTHS.includes(Number(seconds))) return
  u.stickerSeconds = Number(seconds)
  LENGTHS_BY_NUMBER[u.number] = Number(seconds)
  fs.writeFile(LEN_FILE, JSON.stringify(LENGTHS_BY_NUMBER)).catch(() => {})
}
function L(u, ar, en) { return userLang(u) === 'en' ? en : ar }

// Telegram support relay: visitors of the contact page write to a support bot,
// and every message is copied into the owner's Telegram chat.
const TG_SUPPORT_TOKEN = process.env.TG_SUPPORT_TOKEN || ''
const TG_SUPPORT_OWNER = process.env.TG_SUPPORT_OWNER || ''
const TG_SUPPORT_SECRET = process.env.TG_SUPPORT_SECRET || ''
const supportHits = new Map()
// owner-chat message id -> the visitor chat it came from, so a Telegram reply can go back
const supportMap = new Map()
const SUPPORT_WINDOW_MS = 10 * 60 * 1000
const SUPPORT_MAX_PER_WINDOW = 6

const logger = pino({ level: process.env.LOG_LEVEL || 'warn' })
const log = (...a) => console.log(new Date().toISOString(), ...a)

// in-memory ring buffer behind the owner-only logs page
const events = []
const mask = (n) => String(n).replace(/\D/g, '').slice(0, 4) + '***' + String(n).replace(/\D/g, '').slice(-2)
function pushEvent(level, text) {
  events.push({ ts: new Date().toISOString(), level, text })
  if (events.length > 500) events.shift()
}

const tokenOk = (value) => {
  if (!TOKEN || typeof value !== 'string' || value.length !== TOKEN.length) return false
  try { return crypto.timingSafeEqual(Buffer.from(value), Buffer.from(TOKEN)) } catch { return false }
}
const cookieOf = (req, name) => {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0 && part.slice(0, i).trim() === name) {
      const raw = part.slice(i + 1).trim()
      // cookie values are attacker-controlled: a stray % used to throw URIError and kill the process
      try { return decodeURIComponent(raw) } catch { return raw }
    }
  }
  return ''
}
// The owner can still open /logs?t=<token>. That visit drops an HttpOnly cookie so the
// token stops travelling in the URL afterwards; header auth keeps working for tooling.
// anon=1 forces the anonymous view, so the self-test page can check it from any browser
const authed = (req, url) => {
  if (url.searchParams.get('anon') === '1') return false
  return tokenOk(url.searchParams.get('t') || '') || tokenOk(req.headers['x-control-token'] || '') || tokenOk(cookieOf(req, 'bs'))
}

// proves "this browser linked that number": an HMAC the pairing browser alone is handed
const stickerKey = (u) => crypto.createHmac('sha256', TOKEN || 'no-token').update(String(u.number) + ':' + String(u.secret || '')).digest('hex').slice(0, 32)

// one record per linked (or linking) number
// { number, dir, sock, selfIds:Set, gen, wantPair, code, codeAt, lastPairAt, pairTimes:[], registered, connection, lastError, reconnectTimer }
const users = new Map()

let queue = Promise.resolve()
let waVersion = null

async function getVersion() {
  if (!waVersion) {
    try { waVersion = (await fetchLatestWaWebVersion()).version } catch { waVersion = null }
  }
  return waVersion
}

async function ensureDirs() {
  await fs.mkdir(SESSIONS_DIR, { recursive: true })
  await fs.mkdir(WORK_DIR, { recursive: true })
  // a killed request or a restart must not leave temp folders behind
  try {
    for (const e of await fs.readdir(WORK_DIR)) {
      const d = path.join(WORK_DIR, e)
      const st = await fs.stat(d).catch(() => null)
      if (st && Date.now() - st.mtimeMs > 60 * 60 * 1000) await fs.rm(d, { recursive: true, force: true }).catch(() => {})
    }
  } catch (e) { log('work dir sweep failed', String(e?.message || e).slice(0, 120)) }
  await loadTtHits()
}

let stickersTotal = 0
async function loadStats() {
  try {
    const j = JSON.parse(await fs.readFile(STATS_FILE, 'utf8'))
    if (Number.isFinite(j && j.stickers)) stickersTotal = Math.max(0, Math.floor(j.stickers))
  } catch {}
}
async function bumpStickers() {
  stickersTotal += 1
  try {
    await fs.mkdir(path.dirname(STATS_FILE), { recursive: true })
    await fs.writeFile(STATS_FILE, JSON.stringify({ stickers: stickersTotal }))
  } catch (e) {
    log('stats write failed', e && e.message)
  }
}

// the pre-multi-user folder becomes the bot number's folder, so his pairing carries over
async function migrateLegacy() {
  if (!BOT_NUMBER) return
  const dest = path.join(SESSIONS_DIR, BOT_NUMBER)
  try {
    if (existsSync(path.join(dest, 'creds.json'))) return
    if (!existsSync(path.join(LEGACY_DIR, 'creds.json'))) return
    await fs.rm(dest, { recursive: true, force: true })
    try {
      await fs.rename(LEGACY_DIR, dest)
    } catch {
      await fs.mkdir(dest, { recursive: true })
      for (const f of await fs.readdir(LEGACY_DIR)) {
        await fs.copyFile(path.join(LEGACY_DIR, f), path.join(dest, f)).catch(() => {})
      }
    }
    log('migrated legacy session to', dest)
  } catch (e) {
    log('migrate failed', String(e?.message || e))
  }
}

function userFor(number) {
  let u = users.get(number)
  if (!u) {
    u = {
      number,
      dir: path.join(SESSIONS_DIR, number),
      sock: null,
      selfIds: new Set(),
      gen: 0,
      wantPair: false,
      code: null,
      codeAt: null,
      pairing: false,
      lastPairAt: 0,
      pairTimes: [],
      registered: false,
      connection: 'starting',
      lastError: null,
      createdAt: Date.now()
    }
    users.set(number, u)
  }
  return u
}

const registeredCount = () => [...users.values()].filter(u => u.registered).length
const connectedCount = () => [...users.values()].filter(u => u.connection === 'open').length

function unwrap(message) {
  let c = message
  for (const k of ['ephemeralMessage', 'documentWithCaptionMessage', 'viewOnceMessage', 'viewOnceMessageV2']) {
    if (c && c[k] && c[k].message) c = c[k].message
  }
  return c || null
}

const isSelfJid = (u, jid) => !!jid && u.selfIds.has(jidNormalizedUser(jid))

// Hard guard: a connection may only ever write into its own number's self-chat.
function assertSelf(u, jid) {
  if (!isSelfJid(u, jid)) throw new Error('refusing to send outside the self chat: ' + jid)
}

async function sendText(u, text) {
  const jid = u.sock?.user ? jidNormalizedUser(u.sock.user.id) : null
  if (!jid) return
  assertSelf(u, jid)
  await u.sock.sendMessage(jid, { text })
}

async function handleVideo(u, msg) {
  const jid = msg.key.remoteJid
  if (!isSelfJid(u, jid)) return
  const content = unwrap(msg.message)
  const video = content?.videoMessage
  if (!video) return
  const ts = Number(msg.messageTimestamp || 0)
  if (ts && Date.now() / 1000 - ts > MAX_AGE_S) return

  const id = (msg.key.id || String(Date.now())).replace(/[^a-zA-Z0-9]/g, '').slice(-24)
  const dir = path.join(WORK_DIR, u.number + '-' + id)
  try {
    if (Number(video.fileLength || 0) > MAX_VIDEO_BYTES) {
      await sendText(u, L(u, 'الفيديو كبير أوي. ابعت واحد أصغر من ٤٨ ميجا.', 'That video is too big. Send one under 48 MB.'))
      return
    }
    const dl = (t) => downloadMediaMessage(msg, 'buffer', { timeout: t }, {
      logger,
      reuploadRequest: u.sock.updateMediaMessage,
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
      await sendText(u, L(u, 'مش عارف أنزّل الفيديو ده. جرب تبعتو تاني.', "I couldn't download that video. Try sending it again."))
      return
    }
    await fs.mkdir(dir, { recursive: true })
    const inputPath = path.join(dir, 'in.mp4')
    await fs.writeFile(inputPath, buf)
    const r = await makeSoundSticker({ inputPath, outDir: dir, maxSeconds: userLen(u), shape: userShape(u) })
    const sticker = await fs.readFile(r.webpPath)
    assertSelf(u, jid)
    if (r.hasAudio) {
      const audio = await fs.readFile(r.oggPath)
      await sendSoundSticker(u.sock, jid, {
        sticker, audio, mimetype: 'audio/ogg; codecs=opus',
        seconds: Math.round(r.seconds), isAnimated: true
      })
    } else {
      await u.sock.sendMessage(jid, { sticker })
    }
    log('sent sticker', JSON.stringify({ number: u.number.slice(-3), id, shape: r.shape, seconds: r.seconds, bytes: r.bytes, fps: r.fps, q: r.q, audio: r.audioBytes }))
    pushEvent('ok', 'ملصق جاهز لـ ' + mask(u.number) + ': ' + Math.round(r.bytes / 1024) + ' كيلو، ' + Math.round(r.seconds) + ' ثانية' + (r.hasAudio ? '، بصوت' : '، من غير صوت'))
  } catch (e) {
    u.lastError = String(e?.message || e).slice(0, 300)
    log('failed', u.number.slice(-3), u.lastError)
    pushEvent('err', 'خطأ لـ ' + mask(u.number) + ': ' + String(u.lastError).slice(0, 120))
    try { await sendText(u, L(u, 'معلش، الفيديو ده مش راضي يتحول. جرب فيديو تاني.', "Sorry, that video won't convert. Try another one.")) } catch {}
  } finally {
    fs.rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

async function connectUser(u) {
  const myGen = ++u.gen
  await fs.mkdir(u.dir, { recursive: true })
  // the secret that ties a browser to this number; kept in the session folder so it survives restarts
  if (!u.secret) {
    try { u.secret = (await fs.readFile(path.join(u.dir, 'web-secret'), 'utf8')).trim() } catch {}
    if (!u.secret) {
      u.secret = crypto.randomBytes(16).toString('hex')
      await fs.writeFile(path.join(u.dir, 'web-secret'), u.secret).catch(() => {})
    }
  }
  const version = await getVersion()
  const { state: authState, saveCreds } = await useMultiFileAuthState(u.dir)
  u.registered = !!authState.creds?.registered

  const sock = makeWASocket({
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
  u.sock = sock

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async (upd) => {
    const { connection, lastDisconnect, qr } = upd
    if (myGen !== u.gen) return
    if (qr) {
      if (u.wantPair && !authState.creds?.registered) {
        try {
          const code = await sock.requestPairingCode(u.number)
          u.code = code
          u.codeAt = new Date().toISOString()
          log('pairing code issued for', u.number.slice(-3))
          pushEvent('info', 'كود ربط اتصدر لـ ' + mask(u.number))
        } catch (e) {
          u.lastError = 'pair: ' + String(e?.message || e)
          log('pairing failed', u.number.slice(-3), u.lastError)
          pushEvent('err', 'فشل طلب كود لـ ' + mask(u.number))
        }
        u.wantPair = false
      }
    }
    if (connection === 'open') {
      u.connection = 'open'
      u.registered = true
      const u0 = sock.user || {}
      const selfJid = jidNormalizedUser(u0.id)
      u.selfIds = new Set([selfJid, u0.lid ? jidNormalizedUser(u0.lid) : null].filter(Boolean))
      log('connected as', selfJid, 'users:', connectedCount())
      pushEvent('ok', 'اتصل ' + mask(u.number))
    }
    if (connection === 'close') {
      if (myGen !== u.gen) return
      u.connection = 'closed'
      const code = lastDisconnect?.error?.output?.statusCode
      const loggedOut = code === DisconnectReason.loggedOut
      log('connection closed', u.number.slice(-3), code, lastDisconnect?.error?.message || '', loggedOut ? '(logged out)' : '')
      pushEvent(loggedOut ? 'err' : 'warn', 'انقطع الاتصال ' + mask(u.number) + (loggedOut ? ' - الجهاز اتفصل من واتساب' : ' (كود ' + (code ?? '؟') + ')'))
      if (loggedOut) {
        await fs.rm(u.dir, { recursive: true, force: true }).catch(() => {})
        u.connection = 'logged_out'
        u.registered = false
        users.delete(u.number)
        return
      }
      setTimeout(() => { if (myGen === u.gen) connectUser(u).catch(e => log('reconnect failed', e?.message)) }, 3000)
    }
  })

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify') return
    for (const msg of messages || []) {
      if (!msg?.message || !msg.key?.fromMe) continue
      if (!isSelfJid(u, msg.key.remoteJid)) continue
      queue = queue.then(() => handleVideo(u, msg)).catch(() => {})
    }
  })
}

// Mints a fresh pairing code for a number, creating its session folder if needed.
async function requestPair(number) {
  const u = userFor(number)
  u.code = null
  u.wantPair = true
  try { if (u.sock) { try { u.sock.end(undefined) } catch {} ; u.sock = null } } catch {}
  try { await connectUser(u) } catch (e) { log('pair connect failed', u.number.slice(-3), e?.message) }
  for (let i = 0; i < 60 && !u.code; i++) await new Promise(r => setTimeout(r, 500))
  return u.code
}

function pairAllowed(number) {
  const u = users.get(number)
  const now = Date.now()
  if (!u) return { ok: true }
  if (now - u.lastPairAt < PAIR_COOLDOWN_MS) return { ok: false, wait: Math.ceil((PAIR_COOLDOWN_MS - (now - u.lastPairAt)) / 1000) }
  u.pairTimes = u.pairTimes.filter(t => now - t < 3600 * 1000)
  if (u.pairTimes.length >= PAIR_HOURLY_MAX) return { ok: false, hourly: true }
  return { ok: true }
}

// ---- per-IP rate limiting: the public endpoints are the only way in ----
const ipHits = new Map()
const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown'
const ipAllowed = (key, max, windowMs) => {
  const now = Date.now()
  // keep the limiter's own memory bounded even under a flood of distinct addresses
  if (ipHits.size > 5000) { let n = 0; for (const k of ipHits.keys()) { ipHits.delete(k); if (++n > 1000) break } }
  const arr = (ipHits.get(key) || []).filter(t => now - t < windowMs)
  if (arr.length >= max) { ipHits.set(key, arr); return false }
  arr.push(now); ipHits.set(key, arr); return true
}
setInterval(() => {
  const now = Date.now()
  for (const [k, v] of ipHits) {
    const keep = v.filter(t => now - t < 3600 * 1000)
    if (keep.length) ipHits.set(k, keep); else ipHits.delete(k)
  }
}, 5 * 60 * 1000).unref?.()
// the support relay maps are keyed by strangers, so cap them the same way
const trimMap = (m, max) => {
  if (m.size <= max) return
  let n = 0
  for (const k of m.keys()) { m.delete(k); if (++n >= Math.ceil(max / 2)) break }
}
setInterval(() => {
  trimMap(supportHits, 5000)
  trimMap(supportMap, 5000)
}, 10 * 60 * 1000).unref?.()
// a request killed mid-conversion never reaches its finally, so sweep its folder later
setInterval(async () => {
  try {
    for (const e of await fs.readdir(WORK_DIR)) {
      const d = path.join(WORK_DIR, e)
      const st = await fs.stat(d).catch(() => null)
      if (st && Date.now() - st.mtimeMs > 20 * 60 * 1000) await fs.rm(d, { recursive: true, force: true }).catch(() => {})
    }
  } catch {}
}, 10 * 60 * 1000).unref?.()
// a ceiling on distinct numbers per hour: many addresses cannot drain it by repeating one number
const PAIR_GLOBAL_MAX = Number(process.env.PAIR_GLOBAL_MAX || 100)
const pairGlobalNumbers = new Map()
const pairGlobalAllowed = (number) => {
  const now = Date.now()
  for (const [n, t] of pairGlobalNumbers) if (now - t > 3600 * 1000) pairGlobalNumbers.delete(n)
  if (!pairGlobalNumbers.has(number) && pairGlobalNumbers.size >= PAIR_GLOBAL_MAX) return false
  pairGlobalNumbers.set(number, now)
  return true
}
const MAX_PENDING = Number(process.env.MAX_PENDING || 3)
const pendingCount = () => [...users.values()].filter(u => !u.registered).length

// ---- conversion concurrency: at most N videos in flight for the whole service ----
const CONVERT_MAX = Number(process.env.CONVERT_MAX || 2)
let convertActive = 0
const convertAcquire = () => {
  if (convertActive >= CONVERT_MAX) return false
  convertActive++
  return true
}
const convertRelease = () => { if (convertActive > 0) convertActive-- }

// ---- try it without linking: a visitor's own clip, converted and returned, nothing kept ----
const TRY_MAX_BYTES = Number(process.env.TRY_MAX_BYTES || 8 * 1024 * 1024)
const TRY_SECONDS = Number(process.env.TRY_SECONDS || 3)
const TRY_HOURLY_MAX = Number(process.env.TRY_HOURLY_MAX || 6)
const TRY_TYPES = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/x-matroska': 'mkv' }
// a still picture is allowed too: the sticker comes back without sound
const TRY_IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
function looksLikeImage(buf, ext) {
  if (!buf || buf.length < 64) return false
  if (ext === 'png') return buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG'
  if (ext === 'jpg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  return buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP'
}
// the declared type is not trusted on its own: the first bytes have to be a real video container
function looksLikeVideo(buf, ext) {
  if (!buf || buf.length < 1024) return false
  if (ext === 'webm' || ext === 'mkv') return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3
  return buf.length > 12 && buf.toString('latin1', 4, 8) === 'ftyp'
}
// reads a raw upload up to `limit`; past the limit it stops buffering but keeps draining,
// so the visitor gets a clean 413 instead of a dropped connection
function readBodyBuffer(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0
    let over = false
    const chunks = []
    req.on('data', c => {
      if (over) return
      size += c.length
      if (size > limit) { over = true; chunks.length = 0; reject(new Error('too large')); return }
      chunks.push(c)
    })
    req.on('end', () => { if (!over) resolve(Buffer.concat(chunks)) })
    req.on('error', reject)
  })
}

// ---- sticker conversions per number per hour, kept on disk so a restart cannot reset it ----
const TT_HOURLY_MAX = Number(process.env.TT_HOURLY_MAX || 12)
const ttHits = new Map()
const TT_STATE_FILE = path.join(path.dirname(SESSIONS_DIR), 'tt-hits.json')
const ttPrune = (now) => {
  for (const [n, arr] of ttHits) {
    const keep = arr.filter(t => now - t < 3600 * 1000)
    if (keep.length) ttHits.set(n, keep); else ttHits.delete(n)
  }
}
let ttSaveTimer = null
const ttSave = () => {
  if (ttSaveTimer) return
  ttSaveTimer = setTimeout(async () => {
    ttSaveTimer = null
    try { await fs.writeFile(TT_STATE_FILE, JSON.stringify([...ttHits])) } catch (e) { log('tt hits save failed', String(e?.message || e).slice(0, 120)) }
  }, 200)
  ttSaveTimer.unref?.()
}
const ttAllowed = (number) => {
  const now = Date.now()
  ttPrune(now)
  const arr = ttHits.get(number) || []
  if (arr.length >= TT_HOURLY_MAX) return false
  arr.push(now)
  ttHits.set(number, arr)
  ttSave()
  return true
}
const loadTtHits = async () => {
  try {
    const raw = await fs.readFile(TT_STATE_FILE, 'utf8')
    const parsed = JSON.parse(raw)
    const now = Date.now()
    for (const [n, times] of parsed) {
      const keep = (Array.isArray(times) ? times : []).filter(t => typeof t === 'number' && now - t < 3600 * 1000)
      if (keep.length) ttHits.set(String(n), keep)
    }
    if (ttHits.size) log('restored sticker counters', ttHits.size)
  } catch (e) { if (e && e.code !== 'ENOENT') log('tt hits load failed', String(e?.message || e).slice(0, 120)) }
}

// ---- pairing slots: one synchronous claim, so parallel requests cannot all pass ----
const PAIR_CODE_TTL_MS = Number(process.env.PAIR_CODE_TTL_MS || 60 * 1000)
const livePairCode = (u) => !!(u && u.code && u.codeAt && Date.now() - Date.parse(u.codeAt) < PAIR_CODE_TTL_MS)
function claimPendingSlot(number) {
  // count, make room and claim all happen without an await, so two requests cannot both see a free slot
  const already = users.get(number)
  if (already) return { ok: true, u: already }
  if (registeredCount() >= MAX_USERS) return { ok: false, full: true }
  while (pendingCount() >= MAX_PENDING) {
    const old = [...users.values()].filter(u => !u.registered && !u.pairing).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))[0]
    if (!old) return { ok: false }
    log('evicting a stale pending pairing', mask(old.number))
    try { old.sock?.end(undefined) } catch {}
    users.delete(old.number)
  }
  const u = userFor(number)
  u.claimedAt = Date.now()
  return { ok: true, u }
}

// ---- control server: public page + pairing, health, owner-only status ----
const selfTestPage = () => `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>فحص الحماية</title>
<style>
:root{--bg:#0b1220;--card:#151c2c;--line:#243049;--txt:#eaf0ff;--dim:#93a0bd;--ok:#25d366;--err:#f85149}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(1200px 600px at 50% -10%,#1b2748,#0b1220 60%);color:var(--txt);font:16px/1.7 -apple-system,"Segoe UI",Tahoma,Arial,sans-serif;padding:18px}
.wrap{max-width:620px;margin:0 auto}
h1{font-size:22px;margin:10px 0 6px}
.sub{color:var(--dim);font-size:14px;margin:0 0 16px}
.row{display:flex;gap:12px;align-items:flex-start;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin-bottom:10px}
.ic{width:26px;height:26px;border-radius:50%;flex:0 0 auto;display:grid;place-items:center;font-weight:700;font-size:15px;background:#26314a;color:var(--dim)}
.ic.ok{background:rgba(37,211,102,.16);color:var(--ok)}
.ic.err{background:rgba(248,81,73,.16);color:var(--err)}
.t{font-weight:600;margin:0}
.d{color:var(--dim);font-size:14px;margin:2px 0 0}
.foot{color:var(--dim);font-size:14px;text-align:center;margin:16px 0 4px}
</style>
</head>
<body><div class="wrap">
<h1>فحص الحماية</h1>
<p class="sub">كل سطر بيجرب حاجة على السيرفر الحقيقي وبيقولهالك بالنتيجة. مفيش حاجة بتتغير ومفيش أي رسالة بتتبعت.</p>
<div id="list"></div>
<div class="foot" id="foot">بيفحص…</div>
</div>
<script>
var list = document.getElementById('list'), foot = document.getElementById('foot');
var passed = 0, total = 0;
function mkRow(title) {
  var d = document.createElement('div'); d.className = 'row';
  var ic = document.createElement('div'); ic.className = 'ic'; ic.textContent = '…';
  var box = document.createElement('div');
  var t = document.createElement('p'); t.className = 't'; t.textContent = title;
  var p = document.createElement('p'); p.className = 'd'; p.textContent = 'بيفحص…';
  box.appendChild(t); box.appendChild(p); d.appendChild(ic); d.appendChild(box); list.appendChild(d);
  return { ic: ic, p: p };
}
function done(r, ok, text) {
  r.ic.className = 'ic ' + (ok ? 'ok' : 'err');
  r.ic.textContent = ok ? '✓' : '✕';
  r.p.textContent = text;
  total++; if (ok) passed++;
  foot.textContent = passed + ' من ' + total + ' تمام';
  return ok;
}
function J(u, o) {
  return fetch(u, o).then(function (r) {
    return r.text().then(function (t) {
      var b = null; try { b = JSON.parse(t); } catch (e) {}
      return { s: r.status, b: b, h: r.headers };
    });
  }).catch(function (e) { return { s: 0, b: null, h: null }; });
}
(async function () {
  var who = await J('/api/whoami');
  var owner = !!(who.b && who.b.owner);

  var r1 = mkRow('طلب فيه كوكي مشوّه (اللي كان بيوقّف البوت)');
  if (!owner) {
    document.cookie = 'bs=%zz; Path=/';
    var bad = await J('/status');
    document.cookie = 'bs=; Max-Age=0; Path=/';
    var heal = await J('/health');
    var ok1 = bad.s === 401 && heal.s === 200;
    done(r1, ok1, ok1 ? 'الطلب المشوّه رجع 401 والسيرفر فضل شغال بعده (الصحة 200).' : 'الطلب رجع ' + bad.s + ' والصحة ' + heal.s + '.');
  } else {
    var pr = await J('/api/selftest/probe?value=%25zz');
    var heal2 = await J('/health');
    var ok1b = pr.s === 200 && pr.b && pr.b.ok === true && heal2.s === 200;
    done(r1, ok1b, ok1b ? 'المتصفح ده متفعّل بكودك، فجرّبنا نفس الدالة بقيمة مشوّهة من غير ما نلمس الكوكي بتاعك، والسيرفر فضل شغال.' : 'الرد كان ' + pr.s + ' والصحة ' + heal2.s + '.');
  }

  var r2 = mkRow('حد يعرف رقم مش بتاعه يبعت ملصق');
  var st = await J('/api/sticker', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://vt.tiktok.com/ZSsWHn4dc/', number: '201000000000' }) });
  var ok2 = st.s === 409;
  done(r2, ok2, ok2 ? 'رقم مش مربوط اترفض (409) ومفيش أي ملصق اتبعت.' : 'الرد كان ' + st.s + '، يعني الطلب عدّي.');

  var r3 = mkRow('لينك مش بتاع تيك توك');
  var bu = await J('/api/sticker', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://evil.example/x', number: '201000000000' }) });
  var ok3 = bu.s === 400;
  done(r3, ok3, ok3 ? 'اللينك الغريب اترفض قبل أي تنزيل.' : 'الرد كان ' + bu.s + '.');

  var r4 = mkRow('أرقام المستخدمين مش ظاهرة لأي زائر');
  var ss = await J('/api/status?anon=1');
  var ok4 = ss.s === 200 && ss.b && !('users' in ss.b);
  done(r4, ok4, ok4 ? 'الزائر العادي بياخد رد فاضي من غير عدد المستخدمين.' : 'الرد فيه بيانات زيادة.');

  var r5 = mkRow('السجل وصفحة التحكم مقفولين من غير الكود');
  var a1 = await J('/api/logs?anon=1'), a2 = await J('/logs?anon=1');
  var ok5 = a1.s === 401 && a2.s === 401;
  done(r5, ok5, ok5 ? 'الاتنين رجعوا 401 من غير الكود.' : 'الردود كانت ' + a1.s + ' و ' + a2.s + '.');

  var r6 = mkRow('محاولة الوصول لملفات السيرفر');
  var t1 = await J('/%2e%2e%2fbot.js'), t2 = await J('/..%2f..%2fetc%2fpasswd');
  var ok6 = t1.s !== 200 && t2.s !== 200;
  done(r6, ok6, ok6 ? 'المحاولات اترفضت (' + t1.s + ' و ' + t2.s + ') ومفيش أي ملف رجع.' : 'فيه ملف رجع 200.');

  var r7 = mkRow('هيدرز الحماية على الصفحات');
  var hp = await J('/');
  var xf = hp.h ? (hp.h.get('x-frame-options') || '') : '';
  var nx = hp.h ? (hp.h.get('x-content-type-options') || '') : '';
  var ok7 = xf.toUpperCase().indexOf('DENY') >= 0 && nx.toLowerCase().indexOf('nosniff') >= 0;
  done(r7, ok7, ok7 ? 'الصفحة بتمنع إن حد يحطها في إطار وبتقفل تخمين نوع الملف.' : 'الهيدرز ناقصة.');

  foot.textContent = passed + ' من ' + total + ' تمام' + (passed === total ? ' ✅' : '');
})();
</script>
</body></html>`

function readRawBody(req, limit = 200000) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', c => {
      size += c.length
      if (size > limit) { reject(new Error('too large')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function tgSupport(method, payload) {
  try {
    const r = await fetch('https://api.telegram.org/bot' + TG_SUPPORT_TOKEN + '/' + method, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    })
    const body = await r.json().catch(() => ({}))
    if (!body.ok) log('support telegram error', method, JSON.stringify(body).slice(0, 200))
    return body
  } catch (e) {
    log('support telegram failed', method, String(e?.message || e).slice(0, 200))
    return { ok: false }
  }
}

async function handleSupportUpdate(update) {
  if (!TG_SUPPORT_TOKEN || !TG_SUPPORT_OWNER) return
  const msg = update.message || update.edited_message
  if (!msg || !msg.chat) return
  const chatId = String(msg.chat.id)

  // the owner replying (Telegram Reply) on a relayed message goes back to that visitor
  if (chatId === String(TG_SUPPORT_OWNER)) {
    const quoted = msg.reply_to_message
    if (!quoted) return
    const target = supportMap.get(quoted.message_id)
    if (!target) {
      // never read a chat id out of the quoted text: that text is the visitor's own words,
      // so anyone could plant a chat id and steer the owner's reply to another chat
      log('support reply has no visitor to go to', quoted.message_id)
      await tgSupport('sendMessage', {
        chat_id: TG_SUPPORT_OWNER,
        text: 'مش قادر أوصل الرد للزائر من الرسالة دي. رد على رسالة أحدث من الزائر عشان توصله.',
        reply_to_message_id: msg.message_id
      })
      return
    }
    const replyText = msg.text || msg.caption || ''
    if (!replyText) return
    const sent = await tgSupport('sendMessage', { chat_id: target, text: replyText })
    if (!sent.ok) {
      await tgSupport('sendMessage', { chat_id: TG_SUPPORT_OWNER, text: 'الرد مش راح للزائر. يمكن الزائر قافل المحادثة مع البوت.', reply_to_message_id: msg.message_id })
    } else {
      log('support reply forwarded to', target)
    }
    return
  }

  const now = Date.now()
  const seen = (supportHits.get(chatId) || []).filter(t => now - t < SUPPORT_WINDOW_MS)
  if (seen.length >= SUPPORT_MAX_PER_WINDOW) return
  seen.push(now)
  supportHits.set(chatId, seen)

  const from = msg.from || {}
  const who = [from.first_name, from.last_name].filter(Boolean).join(' ') || 'زائر'
  const handle = from.username ? '@' + from.username : 'بدون يوزر'
  const header = 'رسالة من ' + who + ' (' + handle + ')\nchat id: ' + chatId + '\n—————'

  const copied = await tgSupport('copyMessage', {
    chat_id: TG_SUPPORT_OWNER,
    from_chat_id: chatId,
    message_id: msg.message_id
  })
  if (!copied.ok) {
    const text = msg.text || msg.caption || '(رسالة من نوع مش مدعوم)'
    const h = await tgSupport('sendMessage', { chat_id: TG_SUPPORT_OWNER, text: header + '\n' + text })
    if (h.ok && h.result) supportMap.set(h.result.message_id, chatId)
  } else {
    supportMap.set(copied.result.message_id, chatId)
    const h = await tgSupport('sendMessage', { chat_id: TG_SUPPORT_OWNER, text: header, reply_to_message_id: copied.result.message_id })
    if (h.ok && h.result) supportMap.set(h.result.message_id, chatId)
  }

  if (!msg.reply_mark) {
    await tgSupport('sendMessage', { chat_id: chatId, text: 'وصلت رسالتك ✅ هنرد عليك هنا في أقرب وقت.' })
  }
  log('support relayed', chatId)
}

// every response carries these; the site has no external scripts, fonts or images
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; script-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data: https://fonts.gstatic.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
  'permissions-policy': 'geolocation=(), microphone=(), camera=(), payment=(), usb=()'
}

const handleRequest = async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const send = (code, body, type = 'application/json') => {
    res.writeHead(code, {
      ...SECURITY_HEADERS,
      'content-type': type,
      'cache-control': 'no-store'
    })
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }
  if (url.pathname === '/health') return send(200, 'ok', 'text/plain')
  // Telegram webhook for the support bot (no auth: Telegram cannot send our token)
  if (url.pathname.startsWith('/tg/')) {
    if (!TG_SUPPORT_SECRET || url.pathname !== '/tg/' + TG_SUPPORT_SECRET) return send(404, { error: 'not found' })
    // the URL secret alone is not enough: Telegram echoes the secret_token we registered with it
    if (String(req.headers['x-telegram-bot-api-secret-token'] || '') !== TG_SUPPORT_SECRET) return send(403, { error: 'forbidden' })
    if (req.method !== 'POST') return send(405, { error: 'method not allowed' })
    let raw = ''
    try { raw = await readRawBody(req) } catch { return send(413, { error: 'too large' }) }
    send(200, 'ok', 'text/plain')
    try {
      handleSupportUpdate(JSON.parse(raw)).catch(e => log('support update failed', String(e?.message || e).slice(0, 200)))
    } catch {}
    return
  }
  // the static site lives in ./web; if the folder is missing we fall back to the built-in page
  {
    const WEB_FILES = { '/': 'index.html', '/index.html': 'index.html', '/app.js': 'app.js', '/ui.js': 'ui.js', '/demo.js': 'demo.js',
      '/robots.txt': 'robots.txt', '/sitemap.xml': 'sitemap.xml', '/og-image.png': 'og-image.png', '/favicon.svg': 'favicon.svg',
      '/how-to-voice-sticker': 'how-to-voice-sticker.html', '/tiktok-to-sticker': 'tiktok-to-sticker.html', '/faq': 'faq.html',
      '/contact': 'contact.html', '/i18n.js': 'i18n.js',
      '/en': 'en/index.html', '/en/': 'en/index.html',
      '/en/how-to-voice-sticker': 'en/how-to-voice-sticker.html',
      '/en/tiktok-to-sticker': 'en/tiktok-to-sticker.html', '/en/faq': 'en/faq.html' }
    const WEB_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' }
    const name = WEB_FILES[url.pathname]
    if (name && (req.method === 'GET' || req.method === 'HEAD')) {
      try {
        // assets live in ./web; og-image.png may also sit at the repo root
        let buf = null
        for (const cand of ['./web/' + name, './' + name]) {
          try { buf = await fs.readFile(new URL(cand, import.meta.url)); break } catch {}
        }
        if (!buf && name === 'og-image.png') {
          try { buf = Buffer.from((await fs.readFile(new URL('./web/og-image.b64', import.meta.url), 'utf8')).trim(), 'base64') } catch {}
        }
        if (!buf) throw new Error('missing ' + name)
        const type = WEB_TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream'
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'content-type': type,
          'cache-control': name === 'index.html' ? 'no-store' : 'public, max-age=300'
        })
        return res.end(req.method === 'HEAD' ? undefined : buf)
      } catch (e) { log('web file missing, falling back to built-in page', name, e && e.message) }
    }
  }
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    return send(200, page({}), 'text/html; charset=utf-8')
  }
  // ---- try it before linking: a visitor's clip comes back as a sticker, nothing stored ----
  if (url.pathname === '/api/try' && req.method === 'POST') {
    if (!ipAllowed('t:' + clientIp(req), TRY_HOURLY_MAX, 60 * 60 * 1000)) return send(429, { error: 'جربت كتير من الشبكة دي. استنى شوية وجرب تاني.' })
    const shape = String(url.searchParams.get('shape') || '') === 'heart' ? 'heart' : 'square'
    const ctype = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
    const videoExt = TRY_TYPES[ctype]
    const imageExt = TRY_IMAGE_TYPES[ctype]
    const isImage = !videoExt && !!imageExt
    const ext = videoExt || imageExt
    if (!ext) return send(415, { error: 'الملف ده مش فيديو ولا صورة. ارفع فيديو mp4 أو mov أو webm، أو صورة png أو jpg أو webp.' })
    let buf = null
    try { buf = await readBodyBuffer(req, TRY_MAX_BYTES) } catch { return send(413, { error: 'الملف كبير. ارفع حاجة أصغر من ٨ ميجا.' }) }
    if (!buf || !buf.length) return send(400, { error: 'الملف فاضي.' })
    if (isImage ? !looksLikeImage(buf, ext) : !looksLikeVideo(buf, ext)) return send(415, { error: isImage ? 'الملف ده مش صورة صالحة.' : 'الملف ده مش فيديو صالح.' })
    if (!convertAcquire()) return send(503, { error: 'الموقع مشغول دلوقتي، جرب تاني بعد شوية' })
    const id = 'try' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex')
    const dir = path.join(WORK_DIR, id)
    try {
      await fs.mkdir(dir, { recursive: true })
      const inputPath = path.join(dir, 'in.' + ext)
      await fs.writeFile(inputPath, buf)
      buf = null
      if (isImage) {
        const ri = await makeImageSticker({ inputPath, outDir: dir, maxBytes: 430 * 1024, shape })
        const stickerI = await fs.readFile(ri.webpPath)
        log('try image conversion', JSON.stringify({ shape: ri.shape, kb: Math.round(ri.bytes / 1024) }))
        pushEvent('ok', 'تجربة صورة من غير ربط: ملصق ' + (ri.shape === 'heart' ? 'قلب' : 'مربع') + ' ' + Math.round(ri.bytes / 1024) + ' كيلو')
        return send(200, { ok: true, kind: 'image', shape: ri.shape, seconds: 0, kb: Math.round(ri.bytes / 1024), sticker: stickerI.toString('base64'), audio: null })
      }
      const info = await probe(inputPath)
      if (!info.hasVideo) return send(415, { error: 'الملف ده مفيهوش فيديو.' })
      const r = await makeSoundSticker({ inputPath, outDir: dir, maxSeconds: TRY_SECONDS, maxBytes: 430 * 1024, shape })
      const sticker = await fs.readFile(r.webpPath)
      const audio = r.hasAudio ? await fs.readFile(r.oggPath) : null
      log('try conversion', JSON.stringify({ shape: r.shape, kb: Math.round(r.bytes / 1024), seconds: r.seconds, audio: !!audio }))
      pushEvent('ok', 'تجربة من غير ربط: ملصق ' + (r.shape === 'heart' ? 'قلب' : 'مربع') + ' ' + Math.round(r.bytes / 1024) + ' كيلو' + (audio ? '، بصوت' : ''))
      return send(200, {
        ok: true,
        shape: r.shape,
        seconds: Math.round(r.seconds * 10) / 10,
        kb: Math.round(r.bytes / 1024),
        sticker: sticker.toString('base64'),
        audio: audio ? audio.toString('base64') : null
      })
    } catch (e) {
      const msg = String((e && e.message) || e)
      log('try conversion failed', msg.slice(0, 200))
      if (/even at lowest quality/.test(msg)) return send(400, { error: isImage ? 'الصورة دي تفاصيلها كتير، مش بتتحول لملصق بحجم مسموح. جرب صورة أبسط.' : 'الفيديو ده تفاصيله كتير، مش بيتحول لملصق بحجم مسموح. جرب فيديو أبسط.' })
      if (/no video stream/.test(msg)) return send(415, { error: 'الملف ده مفيهوش فيديو.' })
      return send(500, { error: 'حصلت مشكلة وأنا بحوّل الفيديو. جرب تاني.' })
    } finally {
      // every path, including a throw: the visitor's video and the sticker leave no trace
      try { await fs.rm(dir, { recursive: true, force: true }) } catch {}
      convertRelease()
    }
  }
  // ---- tiktok link -> sound sticker -> straight into the number's own self chat ----
  const TT_CDN = /(^|\.)(tiktokcdn\.com|tiktokcdn-us\.com|tiktok\.com|tiktokv\.com|tikwm\.com)$/i
  // Accepts the number in any reasonable shape: exact key, or a local form that
  // ends with the same digits (e.g. 01559077557 vs 201559077557). Only when unambiguous.
  const resolveNumber = (digits) => {
    if (!digits) return null
    if (users.has(digits)) return digits
    const cands = [...users.keys()].filter(k => k.length >= 9 && (k.endsWith(digits) || digits.endsWith(k)))
    return cands.length === 1 ? cands[0] : null
  }
  if (url.pathname === '/api/session' && req.method === 'GET') {
    if (!ipAllowed('s:' + clientIp(req), 60, 60 * 60 * 1000)) return send(429, { error: 'طلبات كتير. جرب بعد شوية.' })
    const number = String(url.searchParams.get('number') || '').replace(/\D/g, '')
    // exact match only: no probing other people's numbers through a suffix
    const key = users.has(number) ? number : null
    const u = key ? users.get(key) : null
    // a stranger must not learn from this endpoint whether a number is linked: unless the
    // browser holds that number's bsk cookie (or the owner token), the answer is always "not paired"
    const proven = authed(req, url) || !!(u && u.secret && cookieOf(req, 'bsk') === stickerKey(u))
    if (!proven) return send(200, { paired: false, connected: false, number: null })
    return send(200, { paired: !!(u && u.registered), connected: !!(u && u.connection === 'open' && u.sock), number: authed(req, url) ? (key || null) : null })
  }
  if (url.pathname === '/api/sticker' && req.method === 'POST') {
    let raw = ''
    try { raw = await readRawBody(req, 4096) } catch { return send(413, { error: 'الطلب كبير أوي.' }) }
    let link = ''
    let number = ''
    let dry = false
    let stickerLang = ''
    let shapeReq = ''
    let secondsReq = 0
    try { const b = JSON.parse(raw || '{}'); link = String(b.url || '').trim(); number = String(b.number || '').replace(/\D/g, ''); dry = !!b.dry; stickerLang = String(b.lang || ''); shapeReq = String(b.shape || ''); secondsReq = Number(b.seconds || 0) } catch {}
    const canDry = !!(dry && tokenOk(req.headers['x-control-token'] || ''))
    if (!/^https?:\/\/([a-z0-9-]+\.)*(tiktok\.com|tiktokv\.com)\//i.test(link)) return send(400, { error: 'حط لينك تيك توك صحيح.' })
    if (!canDry && (number.length < 8 || number.length > 15)) return send(400, { error: 'اكتب رقمك في خانة الربط فوق الأول.' })
    if (!canDry && !ipAllowed('k:' + clientIp(req), 30, 60 * 60 * 1000)) return send(429, { error: 'طلبات كتير. جرب بعد شوية.' })
    // the sticker box has to name the number exactly; suffix matching stays on the pair path
    const key = users.has(number) ? number : null
    const u = key ? users.get(key) : null
    setLang(u, stickerLang)
    if (shapeReq === 'heart' || shapeReq === 'square') setShape(u, shapeReq)
    const shape = shapeReq === 'heart' ? 'heart' : (u ? userShape(u) : 'square')
    if (LENGTHS.includes(secondsReq)) setLen(u, secondsReq)
    const clipSeconds = u ? userLen(u) : pickLen(secondsReq)
    if (!canDry) {
      // knowing the number is not owning it: the browser that linked it holds bsk, or the owner token is present.
      // this check comes first so "not linked" and "not this browser" give a stranger the same answer.
      const proven = authed(req, url) || !!(u && u.secret && cookieOf(req, 'bsk') === stickerKey(u))
      if (!proven) return send(409, { error: 'الصندوق ده مش مفعّل من المتصفح ده. افتح لينك السجل بتاعك مرة واحدة من المتصفح ده، أو اربط رقمك من فوق.' })
      if (!u || !u.registered) return send(409, { error: 'الرقم ده مش مربوط لسه. اربط رقمك من خطوات الربط فوق، وبعدها ارجع هنا.' })
      if (u.connection !== 'open' || !u.sock) return send(409, { error: 'الرقم مربوط بس مش متصل دلوقتي. افتح واتساب من الموبايل واستنى ثانية وجرب تاني.' })
      if (!ttAllowed(number)) return send(429, { error: 'طلبات كتير من الرقم ده. استنى شوية وجرب تاني.' })
    }
    if (!convertAcquire()) return send(503, { error: 'الموقع مشغول دلوقتي، جرب تاني بعد شوية' })
    try {
    let d = null
    try {
      const api = 'https://www.tikwm.com/api/?hd=1&url=' + encodeURIComponent(link)
      const r = await fetch(api, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' } })
      const j = await r.json().catch(() => null)
      d = j && j.code === 0 ? j.data : null
      if (!d) log('tiktok refused', link.slice(0, 60), j && j.msg)
    } catch (e) {
      log('tiktok api failed', e && e.message)
      return send(504, { error: 'مش قادر أوصل لتيك توك دلوقتي. جرب تاني بعد شوية.' })
    }
    if (!d) return send(502, { error: 'تيك توك رفض الطلب ده دلوقتي. جرب لينك تاني أو بعد شوية.' })
    const willTrim = Number(d.duration || 0) > (u ? userLen(u) : pickLen(secondsReq)) + 0.5
    if (Number(d.size || 0) > MAX_VIDEO_BYTES) return send(400, { error: 'الفيديو أكبر من ٤٨ ميجا. جرب فيديو أصغر.' })
    let playUrl = null
    try { playUrl = new URL(d.hdplay || d.play || d.wmplay || '') } catch {}
    if (!playUrl || playUrl.protocol !== 'https:' || !TT_CDN.test(playUrl.hostname)) return send(502, { error: 'تيك توك رفض الطلب ده دلوقتي. جرب لينك تاني أو بعد شوية.' })
    const id = 'tt' + Date.now().toString(36)
    const dir = path.join(WORK_DIR, (u ? u.number : 'dry') + '-' + id)
    try {
      const vr = await fetch(playUrl.toString(), { signal: AbortSignal.timeout(90000), headers: { 'user-agent': 'Mozilla/5.0', referer: 'https://www.tiktok.com/' } })
      let finalHost = ''
      try { finalHost = new URL(vr.url).hostname } catch {}
      if (!vr.ok || !vr.body || !TT_CDN.test(finalHost)) return send(502, { error: 'تيك توك رفض تنزيل الفيديو ده. جرب لينك تاني.' })
      if (Number(vr.headers.get('content-length') || 0) > MAX_VIDEO_BYTES) return send(400, { error: 'الفيديو أكبر من ٤٨ ميجا. جرب فيديو أصغر.' })
      const chunks = []
      let total = 0
      for await (const c of vr.body) {
        total += c.length
        if (total > MAX_VIDEO_BYTES) return send(400, { error: 'الفيديو أكبر من ٤٨ ميجا. جرب فيديو أصغر.' })
        chunks.push(c)
      }
      await fs.mkdir(dir, { recursive: true })
      const inputPath = path.join(dir, 'in.mp4')
      await fs.writeFile(inputPath, Buffer.concat(chunks))
      const inInfo = await probe(inputPath)
      let audioPath = null
      if (!inInfo.hasAudio) {
        const mUrl = d.music_info && d.music_info.play
        if (mUrl) {
          try {
            const au = new URL(mUrl)
            if (au.protocol === 'https:' && TT_CDN.test(au.hostname)) {
              const ar = await fetch(au.toString(), { signal: AbortSignal.timeout(45000), headers: { 'user-agent': 'Mozilla/5.0', referer: 'https://www.tiktok.com/' } })
              let mHost = ''
              try { mHost = new URL(ar.url).hostname } catch {}
              if (ar.ok && TT_CDN.test(mHost)) {
                const ab = Buffer.from(await ar.arrayBuffer())
                if (ab.length > 2000 && ab.length < 12 * 1024 * 1024) {
                  audioPath = path.join(dir, 'audio.src')
                  await fs.writeFile(audioPath, ab)
                  log('tiktok video had no audio, using its music track', ab.length)
                }
              }
            }
          } catch (e) { log('music fetch failed', e && e.message) }
        }
      }
      let r2 = null
      try {
        r2 = await makeSoundSticker({ inputPath, outDir: dir, maxSeconds: clipSeconds, audioPath, maxBytes: 430 * 1024, shape })
      } catch (e1) {
        if (!/even at lowest quality/.test(String(e1 && e1.message))) throw e1
        for (const s of [5, 3]) {
          try { r2 = await makeSoundSticker({ inputPath, outDir: dir, maxSeconds: s, audioPath, maxBytes: 430 * 1024, shape }); break } catch (e2) {
            if (!/even at lowest quality/.test(String(e2 && e2.message))) throw e2
          }
        }
        if (!r2) return send(400, { error: 'الفيديو ده تفاصيله كتير، مش بيتحول لملصق بحجم مسموح. جرب فيديو أبسط.' })
      }
      const usedSeconds = Math.round(r2.seconds)
      const trimmed = willTrim || usedSeconds < Math.round(Number(d.duration || 0))
      const sticker = await fs.readFile(r2.webpPath)
      if (canDry) return send(200, { ok: true, dry: true, seconds: usedSeconds, kb: Math.round(r2.bytes / 1024), audio: !!r2.hasAudio, audioBytes: r2.audioBytes, inputAudio: !!inInfo.hasAudio, musicTrack: !!audioPath, trimmed, shape: r2.shape })
      const jid = jidNormalizedUser(u.sock.user.id)
      assertSelf(u, jid)
      if (r2.hasAudio) {
        const audio = await fs.readFile(r2.oggPath)
        await sendSoundSticker(u.sock, jid, { sticker, audio, mimetype: 'audio/ogg; codecs=opus', seconds: Math.round(r2.seconds), isAnimated: true })
      } else {
        await u.sock.sendMessage(jid, { sticker })
      }
      await bumpStickers()
      log('sent sticker from page', JSON.stringify({ number: u.number.slice(-3), shape: r2.shape, seconds: r2.seconds, bytes: r2.bytes, audio: r2.hasAudio, audioBytes: r2.audioBytes, inputAudio: !!inInfo.hasAudio, music: !!audioPath }))
      pushEvent('ok', 'ملصق من لينك لـ ' + mask(u.number) + ': ' + Math.round(r2.bytes / 1024) + ' كيلو' + (r2.hasAudio ? '، بصوت' : '، من غير صوت'))
      return send(200, { ok: true, seconds: usedSeconds, kb: Math.round(r2.bytes / 1024), audio: !!r2.hasAudio, audioBytes: r2.audioBytes, trimmed, shape: r2.shape })
    } catch (e) {
      log('tiktok sticker failed', e && e.message)
      return send(500, canDry ? { error: 'حصلت مشكلة وأنا بجهز الملصق. جرب تاني.', detail: String(e && e.message).slice(0, 160) } : { error: 'حصلت مشكلة وأنا بجهز الملصق. جرب تاني.' })
    } finally {
      try { await fs.rm(dir, { recursive: true, force: true }) } catch {}
    }
    } finally { convertRelease() }
  }
  if (url.pathname === '/api/status') {
    // the page only needs to know the bot is up; the counts are for the owner
    const uptimeSeconds = Math.max(0, Math.floor((Date.now() - STARTED_AT) / 1000))
    const startedAt = new Date(STARTED_AT).toISOString()
    const launchedAt = LAUNCHED_AT
    const stickers = stickersTotal
    if (!authed(req, url)) return send(200, { ok: true, uptimeSeconds, startedAt, launchedAt, stickers })
    return send(200, { users: registeredCount(), connected: connectedCount(), uptimeSeconds, startedAt, launchedAt, stickers })
  }
  if (url.pathname === '/api/pair' && req.method === 'POST') {
    let raw = ''
    try { raw = await readRawBody(req, 2048) } catch { return send(413, { error: 'الطلب كبير أوي.' }) }
    let number = ''
    let pairLang = ''
    try {
      const body = JSON.parse(raw || '{}')
      number = String(body.number || '').replace(/\D/g, '')
      pairLang = String(body.lang || '')
    } catch {}
    if (!ipAllowed('p:' + clientIp(req), 5, 60 * 60 * 1000)) return send(429, { error: 'طلبات كتير من الشبكة دي. جرب بعد شوية.' })
    if (number.length < 8 || number.length > 15) return send(400, { error: 'اكتب الرقم بالكود الدولي، مثال 201234567890' })
    if (/^0/.test(number)) return send(400, { error: 'اكتب الرقم بالكود الدولي من غير ٠ في الأول، مثال 201559077557.' })
    const key0 = resolveNumber(number)
    const existing = key0 ? users.get(key0) : null
    if (existing?.registered) {
      log('pair asked for an already-paired number', mask(existing.number))
      // only the browser that linked it, or the owner, is told it is linked;
      // anyone else gets a neutral answer so the endpoint cannot be used to probe numbers
      const proven = authed(req, url) || (existing.secret && cookieOf(req, 'bsk') === stickerKey(existing))
      if (!proven) return send(409, { error: 'لو الرقم ده مربوط قبل كده، افتح نفس المتصفح اللي ربطت منه، أو كلم الدعم من صفحة كلّمنا.' })
      return send(200, { already: true, connected: existing.connection === 'open', number: authed(req, url) ? existing.number : null })
    }
    const keyFor = key0 || number
    // a code that is still live, or a request already minting one, keeps its socket
    if (existing && !existing.registered && (existing.pairing || livePairCode(existing))) {
      return send(429, { error: 'استنى شوية، فيه كود لسه شغال للرقم ده. جربه الأول، أو استنى دقيقة وجرب تاني.' })
    }
    if (!pairGlobalAllowed(keyFor)) return send(429, { error: 'الخدمة مشغولة دلوقتي. جرب بعد شوية.' })
    const gate = pairAllowed(keyFor)
    if (!gate.ok) {
      if (gate.hourly) return send(429, { error: 'طلبت كود كتير للرقم ده. استنى ساعة وجرب تاني.' })
      return send(429, { error: `استنى ${Math.ceil((gate.wait || 60) / 60)} دقيقة قبل ما تطلب كود جديد.` })
    }
    // claim the slot and mark the number as pairing in one synchronous step
    const claim = claimPendingSlot(keyFor)
    if (!claim.ok) return send(429, { error: claim.full ? 'الخدمة كاملة دلوقتي. جرب تاني بعد شوية.' : 'الخدمة مشغولة دلوقتي. جرب بعد شوية.' })
    const u = claim.u
    u.pairing = true
    setLang(u, pairLang)
    u.lastPairAt = Date.now()
    u.pairTimes.push(u.lastPairAt)
    let code = null
    try { code = await requestPair(keyFor) } finally { u.pairing = false }
    // this browser did the linking, so it gets the cookie the sticker box asks for
    const fresh = users.get(keyFor)
    if (code && fresh) res.setHeader('set-cookie', 'bsk=' + stickerKey(fresh) + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000')
    if (!code) return send(504, { error: 'السيرفر مش قادر يطلع كود دلوقتي. جرب تاني بعد شوية.' })
    return send(200, { code })
  }
  if (url.pathname === '/api/unlink' && req.method === 'POST') {
    let raw = ''
    try { raw = await readRawBody(req, 1024) } catch { return send(413, { error: 'الطلب كبير أوي.' }) }
    let number = ''
    try { number = String(JSON.parse(raw || '{}').number || '').replace(/\D/g, '') } catch {}
    const key = users.has(number) ? number : null
    const u = key ? users.get(key) : null
    // only the browser that linked this number can unlink it, and everyone else gets one answer
    // that does not say whether the number exists or is linked
    const proven = authed(req, url) || !!(u && u.secret && cookieOf(req, 'bsk') === stickerKey(u))
    if (!proven) return send(403, { error: 'الفصل لازم يتم من نفس المتصفح اللي ربط الرقم.' })
    if (!u || !u.registered) return send(404, { error: 'الرقم ده مش مربوط أصلًا.' })
    try { await u.sock?.logout() } catch {}
    try { u.sock?.end(undefined) } catch {}
    await fs.rm(u.dir, { recursive: true, force: true }).catch(() => {})
    u.sock = null
    u.connection = 'logged_out'
    u.registered = false
    users.delete(u.number)
    log('unlinked by owner', mask(u.number))
    pushEvent('warn', 'فصل الرقم ' + mask(u.number) + ' من الصفحة')
    return send(200, { ok: true })
  }
  if (url.pathname === '/api/whoami') {
    return send(200, { owner: authed(req, url) })
  }
  // runs the real cookie reader on a hostile value, so the page can prove it no longer throws
  if (url.pathname === '/api/selftest/probe') {
    const raw = String(url.searchParams.get('value') || '%')
    let threw = false
    let out = ''
    try { out = cookieOf({ headers: { cookie: 'bs=' + raw } }, 'bs') } catch { threw = true }
    return send(200, { ok: !threw, threw, value: String(out).slice(0, 20) })
  }
  if (req.method === 'GET' && url.pathname === '/selftest') {
    return send(200, selfTestPage(), 'text/html; charset=utf-8')
  }
  if (!authed(req, url)) return send(401, { error: 'unauthorized' })
  if (req.method === 'GET' && (url.pathname === '/logs' || url.pathname === '/logs/')) {
    if (TOKEN) res.setHeader('set-cookie', 'bs=' + encodeURIComponent(TOKEN) + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000')
    return send(200, logsPage(), 'text/html; charset=utf-8')
  }
  if (url.pathname === '/api/logs') {
    return send(200, { events: events.slice(-200).reverse() })
  }
  if (url.pathname === '/status') {
    return send(200, {
      uptime: Math.round(process.uptime()),
      users: [...users.values()].map(u => ({
        number: u.number.slice(0, 4) + '***' + u.number.slice(-2),
        registered: u.registered,
        connection: u.connection,
        lastError: u.lastError
      }))
    })
  }
  return send(404, { error: 'not found' })
}
// one bad request must never take the bot down: anything unexpected becomes a 500
const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((e) => {
    log('request failed', String(e?.message || e).slice(0, 200))
    try {
      res.writeHead(500, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end('{"error":"server error"}')
    } catch {}
  })
})
server.requestTimeout = 60000
server.headersTimeout = 20000

server.listen(PORT, () => log('control server on', PORT))

// keep-alive: free hosts sleep without inbound traffic
const selfUrl = process.env.RENDER_EXTERNAL_URL
  || (process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : '')
  || (process.env.PUBLIC_URL || '')
if (selfUrl) {
  setInterval(() => {
    fetch(selfUrl.replace(/\/$/, '') + '/health').catch(() => {})
  }, 4 * 60 * 1000)
}

// drop half-finished pairing folders so the disk does not fill with junk
setInterval(() => {
  const now = Date.now()
  for (const u of [...users.values()]) {
    if (u.registered) continue
    if (now - u.createdAt < PENDING_TTL_MS) continue
    try { if (u.sock) u.sock.end(undefined) } catch {}
    users.delete(u.number)
    fs.rm(u.dir, { recursive: true, force: true }).catch(() => {})
    log('dropped stale pending session', u.number.slice(-3))
    pushEvent('info', 'اتشال ربط ناقص لـ ' + mask(u.number))
  }
}, 5 * 60 * 1000)

const boot = async () => {
  await ensureDirs()
  await loadStats()
  await loadLangs()
  await loadShapes()
  await loadLens()
  await migrateLegacy()
  const entries = await fs.readdir(SESSIONS_DIR, { withFileTypes: true }).catch(() => [])
  for (const e of entries) {
    if (!e.isDirectory()) continue
    const number = e.name.replace(/\D/g, '')
    if (number.length < 8) continue
    if (!existsSync(path.join(SESSIONS_DIR, e.name, 'creds.json'))) continue
    const u = userFor(number)
    connectUser(u).catch(err => log('boot connect failed', number.slice(-3), err?.message))
  }
  log('booted with', users.size, 'session folders')
  pushEvent('info', 'البوت اشتغل: ' + users.size + ' رقم مربوط')
}
boot().catch(e => { log('startup failed', e?.message); process.exit(1) })
