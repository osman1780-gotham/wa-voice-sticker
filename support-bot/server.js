// Support relay for the sticker site's contact page.
// Receives Telegram updates on /tg/<WEBHOOK_SECRET> and forwards them to the owner's chat.
import http from 'node:http'

const BOT_TOKEN = process.env.BOT_TOKEN || ''
const OWNER_CHAT_ID = process.env.OWNER_CHAT_ID || ''
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || ''
const PORT = Number(process.env.PORT || 8080)
const API = `https://api.telegram.org/bot${BOT_TOKEN}`

const hits = new Map() // chat_id -> [timestamps]
const WINDOW_MS = 10 * 60 * 1000
const MAX_PER_WINDOW = 6

function log(...a) { console.log(new Date().toISOString(), ...a) }

async function tg(method, payload) {
  const res = await fetch(`${API}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  })
  const body = await res.json().catch(() => ({}))
  if (!body.ok) log('telegram error', method, JSON.stringify(body).slice(0, 300))
  return body
}

function rateLimited(chatId) {
  const now = Date.now()
  const arr = (hits.get(chatId) || []).filter(t => now - t < WINDOW_MS)
  if (arr.length >= MAX_PER_WINDOW) { hits.set(chatId, arr); return true }
  arr.push(now)
  hits.set(chatId, arr)
  return false
}

function readBody(req, limit = 200000) {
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

async function handleUpdate(update) {
  const msg = update.message || update.edited_message
  if (!msg || !msg.chat) return
  const chatId = String(msg.chat.id)
  if (OWNER_CHAT_ID && chatId === String(OWNER_CHAT_ID)) return // owner's own messages are not relayed

  if (rateLimited(chatId)) {
    log('rate limited', chatId)
    return
  }

  const from = msg.from || {}
  const who = [from.first_name, from.last_name].filter(Boolean).join(' ') || 'زائر'
  const handle = from.username ? '@' + from.username : 'بدون يوزر'
  const header = `رسالة من ${who} (${handle})\nchat id: ${chatId}\n—————`

  // forward the message itself so photos, voice notes and videos arrive intact
  const copied = await tg('copyMessage', {
    chat_id: OWNER_CHAT_ID,
    from_chat_id: chatId,
    message_id: msg.message_id
  })

  if (!copied.ok) {
    const text = msg.text || msg.caption || '(رسالة من نوع مش مدعوم)'
    await tg('sendMessage', { chat_id: OWNER_CHAT_ID, text: `${header}\n${text}` })
  } else {
    await tg('sendMessage', { chat_id: OWNER_CHAT_ID, text: header, reply_to_message_id: copied.result.message_id })
  }

  if (!msg.reply_mark) {
    await tg('sendMessage', {
      chat_id: chatId,
      text: 'وصلت رسالتك ✅ هنرد عليك هنا في أقرب وقت.'
    })
  }
  log('relayed', chatId)
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  if (url.pathname === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' })
    return res.end('ok')
  }
  if (req.method === 'POST' && url.pathname === `/tg/${WEBHOOK_SECRET}` && WEBHOOK_SECRET) {
    let body = ''
    try { body = await readBody(req) } catch { res.writeHead(413); return res.end('too large') }
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end('ok')
    try {
      const update = JSON.parse(body)
      handleUpdate(update).catch(e => log('handle failed', e?.message))
    } catch (e) { log('bad update', e?.message) }
    return
  }
  res.writeHead(404, { 'content-type': 'text/plain' })
  res.end('not found')
})

server.listen(PORT, () => log('support relay listening on', PORT, 'owner set:', !!OWNER_CHAT_ID))
