// Turns a video into something WhatsApp will actually deliver as a video message.
// WhatsApp plays H.264/AAC; a TikTok HD file is often HEVC, so most cases get re-encoded.
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'

const FFMPEG = () => process.env.FFMPEG_PATH || 'ffmpeg'
const FFPROBE = () => process.env.FFPROBE_PATH || 'ffprobe'

const run = (bin, args) => new Promise((resolve, reject) => {
  const p = spawn(bin, ['-y', '-nostdin', '-hide_banner', '-loglevel', 'error', ...args])
  let err = ''
  p.stderr.on('data', d => { err += d.toString().slice(0, 4000) })
  p.on('error', reject)
  p.on('close', code => code === 0 ? resolve() : reject(new Error(bin + ' ' + code + ': ' + err.trim().slice(0, 300))))
})

export async function videoInfo(file) {
  const p = spawn(FFPROBE(), ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file])
  let out = ''
  p.stdout.on('data', d => { out += d })
  const j = await new Promise((res, rej) => {
    p.on('error', rej)
    p.on('close', code => code === 0 ? res(JSON.parse(out || '{}')) : rej(new Error('ffprobe failed')))
  })
  const v = (j.streams || []).find(s => s.codec_type === 'video')
  const a = (j.streams || []).find(s => s.codec_type === 'audio')
  const st = await fs.stat(file).catch(() => null)
  return {
    bytes: st ? st.size : 0,
    duration: Number(j.format?.duration || v?.duration || 0),
    width: Number(v?.width || 0),
    height: Number(v?.height || 0),
    vcodec: String(v?.codec_name || ''),
    acodec: String(a?.codec_name || ''),
    hasAudio: !!a
  }
}

// already a video message WhatsApp can carry as it is
export const whatsappReady = (info, maxBytes) =>
  !!info && info.bytes > 0 && info.bytes <= maxBytes && info.vcodec === 'h264' && (!info.hasAudio || info.acodec === 'aac')

// Re-encodes down to fit maxBytes, dropping resolution when the bitrate would starve the picture.
// Returns null when even the smallest attempt is still too big.
export async function fitVideo({ inputPath, outDir, maxBytes, heights = [720, 480, 360] }) {
  const info = await videoInfo(inputPath)
  if (!info.hasVideo && info.vcodec === '') return null
  const dur = Math.max(1, info.duration || 1)
  const audioK = info.hasAudio ? 64 : 0
  const src = info.height || 720
  // never upscale: try the source height, then the rungs below it
  const tries = [...new Set([Math.min(src, heights[0]), ...heights.filter(h => h < src)])].filter(h => h >= 240)
  for (const h of tries) {
    const budgetK = Math.floor((maxBytes * 8) / dur / 1000 * 0.9) - audioK
    if (budgetK < 100) continue
    const out = path.join(outDir, 'wa-' + h + '.mp4')
    const args = [
      '-i', inputPath,
      '-vf', 'scale=-2:' + h + ':force_original_aspect_ratio=decrease,fps=30',
      '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'main', '-pix_fmt', 'yuv420p',
      '-b:v', budgetK + 'k', '-maxrate', budgetK + 'k', '-bufsize', budgetK * 2 + 'k'
    ]
    if (info.hasAudio) args.push('-c:a', 'aac', '-b:a', Math.min(96, audioK) + 'k', '-ac', '2')
    else args.push('-an')
    args.push('-movflags', '+faststart', out)
    try { await run(FFMPEG(), args) } catch { continue }
    const st = await fs.stat(out).catch(() => null)
    if (st && st.size <= maxBytes) return { path: out, bytes: st.size, height: h, reencoded: true }
    await fs.rm(out, { force: true }).catch(() => {})
  }
  return null
}
