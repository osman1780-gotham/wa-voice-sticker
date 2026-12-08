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

// Heart silhouette used when the visitor picks shape=heart: 512x512, anti-aliased,
// white inside the heart and black outside. alphamerge() turns the white into alpha.
const HEART_MASK_B64 = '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'

async function writeHeartMask(outDir) {
  const p = path.join(outDir, 'heart-mask.png')
  await fs.writeFile(p, Buffer.from(HEART_MASK_B64, 'base64'))
  return p
}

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

export async function makeSoundSticker({ inputPath, outDir, maxSeconds = 8, maxBytes = 500 * 1024, audioPath = null, shape = 'square' }) {
  await fs.mkdir(outDir, { recursive: true })
  const info = await probe(inputPath)
  if (!info.hasVideo) throw new Error('no video stream')
  const audioSrc = audioPath || inputPath
  const hasAudio = audioPath ? !!(await probe(audioPath)).hasAudio : !!info.hasAudio
  const seconds = Math.max(0.6, Math.min(info.duration || maxSeconds, maxSeconds))
  const webpPath = path.join(outDir, 'sticker.webp')
  const oggPath = path.join(outDir, 'sound.ogg')
  // square is the old, untouched path; heart adds the silhouette as an alpha channel
  const heart = shape === 'heart'
  const maskPath = heart ? await writeHeartMask(outDir) : null

  let used = null
  // compression level 3 costs a little time and saves about a fifth of the bytes at the same
  // quality: that is what makes a 15 second sticker fit in WhatsApp's 500 KB.
  // The frame rate starts lower for longer clips so the first attempt is close to the limit
  // instead of re-encoding the same 15 seconds a dozen times on a slow box.
  const fpsList = seconds > 12 ? [5, 4, 3] : seconds > 8 ? [6, 5, 4] : [8, 6, 5, 4]
  const tries = []
  for (const fps of fpsList) for (const q of [35, 28, 22, 16, 12]) tries.push([fps, q])
  const clevel = 3
  outer: for (const [fps, q] of tries) {
    if (heart) {
      await run(FFMPEG(), ['-t', String(seconds), '-i', inputPath,
        '-loop', '1', '-t', String(seconds), '-i', maskPath,
        '-filter_complex', `[0:v]${squareFilter(fps)},format=rgba[base];` +
          `[1:v]format=gray,scale=512:512:flags=neighbor[mask];` +
          `[base][mask]alphamerge,format=yuva420p[out]`,
        '-map', '[out]', '-c:v', 'libwebp_anim', '-lossless', '0',
        '-q:v', String(q), '-compression_level', String(clevel), '-loop', '0', '-an', webpPath])
    } else {
      await run(FFMPEG(), ['-t', String(seconds), '-i', inputPath,
        '-vf', squareFilter(fps), '-c:v', 'libwebp_anim', '-lossless', '0',
        '-q:v', String(q), '-compression_level', String(clevel), '-loop', '0', '-an', webpPath])
    }
    const st = await fs.stat(webpPath)
    if (st.size <= maxBytes) { used = { fps, q, bytes: st.size }; break outer }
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
    bytes: used.bytes, fps: used.fps, q: used.q, audioBytes, shape: heart ? 'heart' : 'square'
  }
}

// A still picture becomes a sticker too: no sound, same square or heart shape,
// same size ladder as a clip so the result stays inside WhatsApp's limit.
export async function makeImageSticker({ inputPath, outDir, maxBytes = 430 * 1024, shape = 'square' }) {
  await fs.mkdir(outDir, { recursive: true })
  const heart = shape === 'heart'
  const maskPath = heart ? await writeHeartMask(outDir) : null
  const webpPath = path.join(outDir, 'sticker.webp')
  const still = 1.2
  let used = null
  for (const q of [35, 28, 22, 16, 12]) {
    if (heart) {
      await run(FFMPEG(), ['-loop', '1', '-t', String(still), '-i', inputPath,
        '-loop', '1', '-t', String(still), '-i', maskPath,
        '-filter_complex', `[0:v]${squareFilter(8)},format=rgba[base];` +
          `[1:v]format=gray,scale=512:512:flags=neighbor[mask];` +
          `[base][mask]alphamerge,format=yuva420p[out]`,
        '-map', '[out]', '-c:v', 'libwebp_anim', '-lossless', '0',
        '-q:v', String(q), '-compression_level', '3', '-loop', '0', '-an', webpPath])
    } else {
      await run(FFMPEG(), ['-loop', '1', '-t', String(still), '-i', inputPath,
        '-vf', squareFilter(8), '-c:v', 'libwebp_anim', '-lossless', '0',
        '-q:v', String(q), '-compression_level', '3', '-loop', '0', '-an', webpPath])
    }
    const st = await fs.stat(webpPath)
    if (st.size <= maxBytes) { used = { q, bytes: st.size }; break }
  }
  if (!used) throw new Error('image is too detailed even at lowest quality')
  return { webpPath, oggPath: null, seconds: 0, hasAudio: false, bytes: used.bytes, q: used.q, shape: heart ? 'heart' : 'square', kind: 'image' }
}
