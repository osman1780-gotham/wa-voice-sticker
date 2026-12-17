// The full video behind a short, random, expiring link.
// Files sit next to the sessions on the Railway volume; a sidecar .json holds the metadata.
import fs from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export const VIDEO_TTL_MS = 24 * 60 * 60 * 1000
export const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/

const fileOf = (dir, token) => path.join(dir, token + '.mp4')
const metaOf = (dir, token) => path.join(dir, token + '.json')

export async function saveVideo({ dir, srcPath, number, ttlMs = VIDEO_TTL_MS, now = Date.now() }) {
  await fs.mkdir(dir, { recursive: true })
  let token = ''
  for (let i = 0; i < 5 && !token; i++) {
    const t = crypto.randomBytes(16).toString('base64url')
    if (!(await fs.stat(fileOf(dir, t)).catch(() => null))) token = t
  }
  if (!token) throw new Error('could not mint a token')
  try { await fs.rename(srcPath, fileOf(dir, token)) } catch { await fs.copyFile(srcPath, fileOf(dir, token)) }
  const st = await fs.stat(fileOf(dir, token))
  const meta = { token, bytes: st.size, number: String(number || ''), createdAt: now, expiresAt: now + ttlMs }
  await fs.writeFile(metaOf(dir, token), JSON.stringify(meta))
  return meta
}

export async function resolveVideo(dir, token, now = Date.now()) {
  if (!TOKEN_RE.test(String(token || ''))) return null
  let meta = null
  try { meta = JSON.parse(await fs.readFile(metaOf(dir, token), 'utf8')) } catch { return null }
  if (!meta || meta.token !== token) return null
  const st = await fs.stat(fileOf(dir, token)).catch(() => null)
  if (!st) return null
  return { meta, file: fileOf(dir, token), bytes: st.size, expired: now >= Number(meta.expiresAt || 0) }
}

export async function removeVideo(dir, token) {
  if (!TOKEN_RE.test(String(token || ''))) return
  await fs.rm(fileOf(dir, token), { force: true }).catch(() => {})
  await fs.rm(metaOf(dir, token), { force: true }).catch(() => {})
}

// Expired links go first; over the cap, the oldest go too.
export async function sweepVideos(dir, { now = Date.now(), maxBytes = 300 * 1024 * 1024 } = {}) {
  let names = []
  try { names = await fs.readdir(dir) } catch { return { removed: 0, bytes: 0 } }
  const items = []
  let removed = 0
  for (const n of names) {
    if (!n.endsWith('.json')) continue
    const token = n.slice(0, -5)
    const r = await resolveVideo(dir, token, now)
    if (!r || r.expired) { await removeVideo(dir, token); removed++; continue }
    items.push({ token, bytes: r.bytes, createdAt: Number(r.meta.createdAt || 0) })
  }
  let total = items.reduce((s, i) => s + i.bytes, 0)
  items.sort((a, b) => a.createdAt - b.createdAt)
  while (total > maxBytes && items.length) {
    const it = items.shift()
    await removeVideo(dir, it.token)
    total -= it.bytes
    removed++
  }
  return { removed, bytes: total }
}

// "bytes=0-", "bytes=100-200", "bytes=-500". null means the whole file.
export function parseRange(header, size) {
  if (!header || typeof header !== 'string') return null
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!m) return null
  const [, a, b] = m
  if (!a && !b) return null
  if (!size) return 'unsatisfiable'
  let start, end
  if (!a) {
    const n = Number(b)
    if (!Number.isFinite(n) || n <= 0) return 'unsatisfiable'
    start = Math.max(0, size - n)
    end = size - 1
  } else {
    start = Number(a)
    if (!Number.isFinite(start) || start >= size) return 'unsatisfiable'
    end = b ? Number(b) : size - 1
    if (!Number.isFinite(end) || end >= size) end = size - 1
    if (end < start) return 'unsatisfiable'
  }
  return { start, end }
}

// iPhone will not play a video without byte ranges, so the 206 branch matters.
export function sendVideoStream(req, res, { file, bytes, headers = {} }) {
  const base = {
    ...headers,
    'content-type': 'video/mp4',
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=0, no-store',
    'content-disposition': 'inline; filename="video.mp4"'
  }
  const range = parseRange(req.headers.range, bytes)
  if (range === 'unsatisfiable') {
    res.writeHead(416, { ...base, 'content-range': 'bytes */' + bytes })
    return res.end()
  }
  if (range) {
    res.writeHead(206, {
      ...base,
      'content-range': 'bytes ' + range.start + '-' + range.end + '/' + bytes,
      'content-length': String(range.end - range.start + 1)
    })
    if (req.method === 'HEAD') return res.end()
    return createReadStream(file, { start: range.start, end: range.end }).pipe(res)
  }
  res.writeHead(200, { ...base, 'content-length': String(bytes) })
  if (req.method === 'HEAD') return res.end()
  return createReadStream(file).pipe(res)
}

// ---- wording, kept here so it can be tested without a WhatsApp socket ----
const AR = '٠١٢٣٤٥٦٧٨٩'
const FA = '۰۱۲۳۴۵۶۷۸۹'
export function norm(s) {
  return String(s == null ? '' : s)
    .replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)))
    .replace(/[\u200c-\u200f\u061c]/g, '')
    .trim()
    .toLowerCase()
}

export function choiceOf(text) {
  const t = norm(text).replace(/[.!،,]+$/g, '')
  if (!t) return null
  if (/^(1|ملصق|ستيكر|استيكر|sticker)$/.test(t)) return 'sticker'
  if (/^(2|فيديو|فديو|video|full)$/.test(t)) return 'video'
  return null
}

export function askText(lang) {
  return lang === 'en'
    ? 'Which one? 1 = sound sticker, 2 = the full video'
    : 'عايز إيه؟ ١ = ملصق بصوت، ٢ = الفيديو كامل'
}

// kind: 'clean' (TikTok file without its watermark) | 'wm' (only a watermarked copy exists) | 'upload' (his own file)
export function linkText(kind, url, lang) {
  if (lang === 'en') {
    if (kind === 'clean') return 'Full video, no watermark: ' + url + '\nThe link works for 24 hours.'
    if (kind === 'wm') return 'The clean copy is not available, so this one carries the TikTok watermark: ' + url + '\nThe link works for 24 hours.'
    return 'The full video, exactly as you sent it: ' + url + '\nThe link works for 24 hours. Any watermark already in it stays.'
  }
  if (kind === 'clean') return 'الفيديو الكامل من غير علامة مائية: ' + url + '\nاللينك شغال ٢٤ ساعة.'
  if (kind === 'wm') return 'النسخة النضيفة مش متاحة، ودي نسخة عليها علامة تيك توك: ' + url + '\nاللينك شغال ٢٤ ساعة.'
  return 'الفيديو الكامل زي ما بعته: ' + url + '\nاللينك شغال ٢٤ ساعة، وأي علامة مائية فيه بتفضل.'
}

// how the full video is delivered: 'video' (as it is), 'compressed' (re-encoded to fit), 'document'
export function videoText(kind, mode, lang) {
  const base = lang === 'en'
    ? { clean: 'The full video, no watermark.', wm: 'The clean copy is not available, so this one carries the TikTok watermark.', upload: 'The full video, exactly as you sent it.' }[kind]
    : { clean: 'الفيديو الكامل من غير علامة مائية.', wm: 'النسخة النضيفة مش متاحة، ودي نسخة عليها علامة تيك توك.', upload: 'الفيديو الكامل زي ما بعته.' }[kind]
  const tail = lang === 'en'
    ? { video: '', compressed: ' Compressed a little so WhatsApp delivers it.', document: ' Sent as a file because of its size.' }[mode]
    : { video: '', compressed: ' اتضغط شوية عشان يوصل على واتساب.', document: ' اتبعت كملف عشان الحجم.' }[mode]
  return (base || '') + (tail || '')
}
