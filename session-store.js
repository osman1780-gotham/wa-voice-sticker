// Keeps the WhatsApp login across restarts on hosts with no disk.
// The whole session folder is packed, encrypted, and PUT to SESSION_BACKUP_URL;
// restored at boot. Without those env vars it just stays on local disk.
import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'

const URL_ = () => process.env.SESSION_BACKUP_URL || ''
const KEY = () => crypto.createHash('sha256').update(process.env.SESSION_KEY || '').digest()

function encrypt(text) {
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', KEY(), iv)
  const data = Buffer.concat([c.update(text, 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64')
}

function decrypt(b64) {
  const buf = Buffer.from(b64, 'base64')
  const d = crypto.createDecipheriv('aes-256-gcm', KEY(), buf.subarray(0, 12))
  d.setAuthTag(buf.subarray(12, 28))
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8')
}

async function readFolder(dir) {
  const out = {}
  const walk = async (d, prefix = '') => {
    for (const e of await fs.readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      const k = prefix ? prefix + '/' + e.name : e.name
      if (e.isDirectory()) await walk(p, k)
      else out[k] = await fs.readFile(p, 'utf8')
    }
  }
  await walk(dir)
  return out
}

export async function restoreSession(dir) {
  if (!URL_() || !process.env.SESSION_KEY) return { restored: false, reason: 'no backup configured' }
  try {
    const res = await fetch(URL_(), { cache: 'no-store' })
    if (!res.ok) return { restored: false, reason: 'backup fetch ' + res.status }
    const body = (await res.text()).trim()
    if (!body) return { restored: false, reason: 'backup empty' }
    const files = JSON.parse(decrypt(body))
    await fs.mkdir(dir, { recursive: true })
    const root = path.resolve(dir)
    for (const [name, content] of Object.entries(files)) {
      // never let a name in the backup climb out of the session folder
      const safe = String(name).replace(/\\/g, '/')
      if (!safe || safe.includes('..') || safe.startsWith('/')) continue
      const p = path.resolve(root, safe)
      if (p !== root && !p.startsWith(root + path.sep)) continue
      await fs.mkdir(path.dirname(p), { recursive: true })
      await fs.writeFile(p, content)
    }
    return { restored: true, files: Object.keys(files).length }
  } catch (e) {
    return { restored: false, reason: 'restore failed: ' + String(e?.message || e) }
  }
}

let started = false
export function startSessionBackup(dir, { intervalMs = 15000, onLog = console.log } = {}) {
  if (!URL_() || !process.env.SESSION_KEY || started) return false
  started = true
  let lastHash = ''
  let busy = false
  const tick = async () => {
    if (busy) return
    busy = true
    try {
      const files = await readFolder(dir)
      const json = JSON.stringify(files)
      const hash = crypto.createHash('sha256').update(json).digest('hex')
      if (hash === lastHash) return
      const res = await fetch(URL_(), { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: encrypt(json) })
      if (res.ok) lastHash = hash
      else onLog('session backup failed', res.status)
    } catch (e) {
      onLog('session backup error', String(e?.message || e))
    } finally {
      busy = false
    }
  }
  setInterval(tick, intervalMs)
  setTimeout(tick, 2000)
  return true
}
