// One resolver for TikTok links, used by both the site box and the WhatsApp chat.
// Nothing here talks to WhatsApp or to the page; it only turns a link into bytes.
export const TT_CDN = /(^|\.)(tiktokcdn\.com|tiktokcdn-us\.com|tiktok\.com|tiktokv\.com|tikwm\.com)$/i
export const TT_LINK_RE = /^https?:\/\/([a-z0-9-]+\.)*(tiktok\.com|tiktokv\.com)\//i

// the first link in a message, if it is one we handle
export function findTikTokLink(text) {
  const m = String(text || '').match(/https?:\/\/[^\s<>"']+/i)
  if (!m) return null
  const url = m[0].replace(/[),.!?]+$/, '')
  return TT_LINK_RE.test(url) ? url : null
}

export function findAnyLink(text) {
  const m = String(text || '').match(/https?:\/\/[^\s<>"']+/i)
  return m ? m[0].replace(/[),.!?]+$/, '') : null
}

// { data, playUrl, clean } or { error: 'unreachable' | 'refused' }
export async function resolveTikTok(link, { fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  let d = null
  try {
    const r = await fetchImpl('https://www.tikwm.com/api/?hd=1&url=' + encodeURIComponent(link), {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' }
    })
    const j = await r.json().catch(() => null)
    d = j && j.code === 0 ? j.data : null
    if (!d) return { error: 'refused', detail: (j && j.msg) || '' }
  } catch (e) {
    return { error: 'unreachable', detail: String(e && e.message).slice(0, 120) }
  }
  let playUrl = null
  try { playUrl = new URL(d.hdplay || d.play || d.wmplay || '') } catch {}
  if (!playUrl || playUrl.protocol !== 'https:' || !TT_CDN.test(playUrl.hostname)) return { error: 'refused' }
  // hdplay/play are TikTok's clean copies; wmplay carries the watermark
  return { data: d, playUrl, clean: !!(d.hdplay || d.play) }
}

// { buffer, bytes } or { error: 'cdn' | 'big' }
export async function fetchTikTokVideo(playUrl, { maxBytes, fetchImpl = fetch, timeoutMs = 90000 } = {}) {
  let vr
  try {
    vr = await fetchImpl(playUrl.toString(), {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': 'Mozilla/5.0', referer: 'https://www.tiktok.com/' }
    })
  } catch { return { error: 'cdn' } }
  let finalHost = ''
  try { finalHost = new URL(vr.url).hostname } catch {}
  if (!vr.ok || !vr.body || !TT_CDN.test(finalHost)) return { error: 'cdn' }
  if (Number(vr.headers.get('content-length') || 0) > maxBytes) return { error: 'big' }
  const chunks = []
  let total = 0
  for await (const c of vr.body) {
    total += c.length
    if (total > maxBytes) return { error: 'big' }
    chunks.push(c)
  }
  return { buffer: Buffer.concat(chunks), bytes: total }
}

// the video had no audio of its own: the post's music track stands in for it
export async function fetchTikTokMusic(data, { maxBytes = 12 * 1024 * 1024, fetchImpl = fetch, timeoutMs = 45000 } = {}) {
  const mUrl = data && data.music_info && data.music_info.play
  if (!mUrl) return { error: 'none' }
  let au = null
  try { au = new URL(mUrl) } catch { return { error: 'none' } }
  if (au.protocol !== 'https:' || !TT_CDN.test(au.hostname)) return { error: 'none' }
  try {
    const ar = await fetchImpl(au.toString(), {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': 'Mozilla/5.0', referer: 'https://www.tiktok.com/' }
    })
    let host = ''
    try { host = new URL(ar.url).hostname } catch {}
    if (!ar.ok || !TT_CDN.test(host)) return { error: 'cdn' }
    const buf = Buffer.from(await ar.arrayBuffer())
    if (buf.length <= 2000 || buf.length >= maxBytes) return { error: 'size' }
    return { buffer: buf, bytes: buf.length }
  } catch { return { error: 'cdn' } }
}
