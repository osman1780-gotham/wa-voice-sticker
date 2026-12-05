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

// 64-bar loudness waveform that WhatsApp draws for a sound sticker.
export async function waveformFromFile(file, bars = 64) {
  const pcm = await new Promise((resolve, reject) => {
    const p = spawn(FFMPEG(), ['-v', 'error', '-i', file, '-vn', '-f', 's16le', '-ac', '1', '-ar', '8000', '-'])
    const chunks = []
    p.stdout.on('data', d => chunks.push(d))
    p.stderr.on('data', () => {})
    p.on('error', reject)
    p.on('close', c => c === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error('waveform pcm failed')))
  })
  const samples = Math.floor(pcm.length / 2)
  const levels = new Array(bars).fill(0)
  if (!samples) return Uint8Array.from(levels)
  const per = Math.max(1, Math.floor(samples / bars))
  for (let b = 0; b < bars; b++) {
    const from = b * per
    const to = Math.min(samples, from + per)
    let sum = 0
    for (let i = from; i < to; i++) sum += Math.abs(pcm.readInt16LE(i * 2))
    levels[b] = to > from ? sum / (to - from) : 0
  }
  const peak = Math.max(...levels) || 1
  return Uint8Array.from(levels.map(v => Math.round((v / peak) * 100)))
}

// Exact animation length of a WebP, summed from its ANMF frame durations.
export function webpDurationMs(buffer) {
  if (!buffer || buffer.length < 12) return 0
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') return 0
  let pos = 12
  let ms = 0
  while (pos + 8 <= buffer.length) {
    const type = buffer.toString('ascii', pos, pos + 4)
    const size = buffer.readUInt32LE(pos + 4)
    const data = pos + 8
    if (type === 'ANMF' && data + 15 <= buffer.length) ms += buffer.readUIntLE(data + 12, 3)
    pos = data + size + (size & 1)
  }
  return ms
}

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
  // WhatsApp plays the sticker's sound only when the audio is exactly as long as the
  // animation, so measure the WebP and pad/trim the audio to that length.
  const animMs = webpDurationMs(await fs.readFile(webpPath))
  const animSeconds = animMs > 0 ? animMs / 1000 : seconds
  if (hasAudio) {
    const wavPath = path.join(outDir, 'sound.wav')
    const dur = animSeconds.toFixed(3)
    await run(FFMPEG(), ['-t', dur, '-i', audioSrc, '-vn', '-map', '0:a:0',
      '-af', `aresample=48000:first_pts=0,apad=whole_dur=${dur}`,
      '-ac', '1', '-c:a', 'pcm_s16le', wavPath])
    await run(FFMPEG(), ['-i', wavPath, '-c:a', 'libopus', '-b:a', '24k',
      '-map_metadata', '-1', '-f', 'ogg', oggPath])
    audioBytes = (await fs.stat(oggPath)).size
  }
  const waveform = hasAudio ? await waveformFromFile(oggPath) : null
  return {
    webpPath, oggPath: hasAudio ? oggPath : null, seconds: animSeconds, hasAudio, waveform,
    bytes: used.bytes, fps: used.fps, q: used.q, audioBytes
  }
}
