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
  p.on('close', code => code === 0 ? resolve() : reject(new Error(bin + ' ' + code + ': ' + err.trim().slice(0, 400))))
})

export async function probe(file) {
  const p = spawn(FFPROBE(), ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file])
  let out = ''
  p.stdout.on('data', d => { out += d })
  const j = await new Promise((res, rej) => {
    p.on('error', rej)
    p.on('close', code => code === 0 ? res(JSON.parse(out || '{}')) : rej(new Error('ffprobe failed')))
  })
  const v = (j.streams || []).find(s => s.codec_type === 'video')
  const a = (j.streams || []).find(s => s.codec_type === 'audio')
  return {
    duration: Number(j.format?.duration || v?.duration || 0),
    width: Number(v?.width || 0),
    height: Number(v?.height || 0),
    hasVideo: !!v,
    hasAudio: !!a
  }
}

// Center-crop to square, scale to the 512x512 WhatsApp sticker canvas.
const squareFilter = (fps, size = 512) =>
  `crop='min(iw,ih)':'min(iw,ih)':'(iw-min(iw,ih))/2':'(ih-min(iw,ih))/2',scale=${size}:${size}:flags=fast_bilinear,fps=${fps}`

export async function makeSoundSticker({ inputPath, outDir, maxSeconds = 8, maxBytes = 500 * 1024, audioPath = null }) {
  await fs.mkdir(outDir, { recursive: true })
  const info = await probe(inputPath)
  if (!info.hasVideo) throw new Error('no video stream')
  const audioSrc = audioPath || inputPath
  const hasAudio = audioPath ? !!(await probe(audioPath)).hasAudio : !!info.hasAudio
  const seconds = Math.max(0.6, Math.min(info.duration || maxSeconds, maxSeconds))
  const webpPath = path.join(outDir, 'sticker.webp')
  const oggPath = path.join(outDir, 'sound.ogg')

  let used = null
  // compression_level 0 is far faster than 6 for a small size penalty: matters on a 0.1 vCPU box.
  outer: for (const fps of [8, 6]) {
    for (const q of [35, 28, 22, 16]) {
      await run(FFMPEG(), ['-t', String(seconds), '-i', inputPath,
        '-vf', squareFilter(fps), '-c:v', 'libwebp_anim', '-lossless', '0',
        '-q:v', String(q), '-compression_level', '0', '-loop', '0', '-an', webpPath])
      const st = await fs.stat(webpPath)
      if (st.size <= maxBytes) { used = { fps, q, bytes: st.size }; break outer }
    }
  }
  if (!used) {
    const st = await fs.stat(webpPath)
    throw new Error(`sticker is ${st.size} bytes even at lowest quality (limit ${maxBytes})`)
  }

  let audioBytes = 0
  if (hasAudio) {
    await run(FFMPEG(), ['-t', String(seconds), '-i', audioSrc, '-vn', '-c:a', 'libopus',
      '-b:a', '24k', '-ac', '1', '-ar', '48000', '-f', 'ogg', oggPath])
    audioBytes = (await fs.stat(oggPath)).size
  }
  return {
    webpPath, oggPath: hasAudio ? oggPath : null, seconds, hasAudio,
    bytes: used.bytes, fps: used.fps, q: used.q, audioBytes
  }
}
