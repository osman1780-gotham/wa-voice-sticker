export const logsPage = () => `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>سجل البوت</title>
<style>
:root{--bg:#0d1117;--card:#161b22;--line:#232b36;--txt:#e6edf3;--dim:#8b949e;--ok:#25d366;--warn:#f0b429;--err:#f85149}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--txt);font:15px/1.6 -apple-system,"Segoe UI",Tahoma,Arial,sans-serif;padding:16px}
.wrap{max-width:560px;margin:0 auto}
h1{font-size:20px;margin:8px 0 4px}
.sub{color:var(--dim);font-size:13px;margin:0 0 14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:12px}
.row{display:flex;gap:10px;padding:9px 4px;border-bottom:1px solid var(--line);align-items:flex-start}
.row:last-child{border-bottom:0}
.t{color:var(--dim);font-size:12px;min-width:64px;direction:ltr;text-align:left;font-variant-numeric:tabular-nums;padding-top:2px}
.m{flex:1;word-break:break-word}
.dot{width:9px;height:9px;border-radius:50%;margin-top:6px;flex:0 0 auto}
.ok{background:var(--ok)}.warn{background:var(--warn)}.err{background:var(--err)}.info{background:#58a6ff}
.empty{color:var(--dim);text-align:center;padding:22px 0}
.foot{color:var(--dim);font-size:12px;text-align:center;margin-top:14px}
</style>
</head>
<body>
<div class="wrap">
  <h1>سجل البوت</h1>
  <p class="sub">آخر ٢٠٠ حدث، الأحدث فوق. بيتحدث لوحده كل ٤ ثواني. التوقيت بتوقيت القاهرة.</p>
  <div class="card" id="list"><div class="empty">جاري التحميل…</div></div>
  <div class="foot" id="foot"></div>
</div>
<script>
const TOKEN = new URLSearchParams(location.search).get('t') || ''
const H = TOKEN ? { 'x-control-token': TOKEN } : {}
const el = document.getElementById('list')
const foot = document.getElementById('foot')
const fmt = (iso) => {
  try { return new Date(iso).toLocaleTimeString('ar-EG', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', second: '2-digit' }) }
  catch { return '' }
}
const esc = (s) => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
let lastCount = -1

async function tick() {
  try {
    const r = await fetch('/api/logs', { cache: 'no-store', headers: H })
    if (!r.ok) throw new Error('http ' + r.status)
    const j = await r.json()
    const ev = j.events || []
    foot.textContent = ev.length ? 'آخر تحديث ' + fmt(new Date().toISOString()) : ''
    if (ev.length === lastCount) return
    lastCount = ev.length
    if (!ev.length) { el.innerHTML = '<div class="empty">مفيش أحداث لسه.</div>'; return }
    el.innerHTML = ev.map(e => '<div class="row"><span class="dot ' + esc(e.level || 'info') + '"></span><span class="t">' + esc(fmt(e.ts)) + '</span><span class="m">' + esc(e.text) + '</span></div>').join('')
  } catch (e) {
    el.innerHTML = '<div class="empty">مش قادر أجيب السجل. اتأكد إن اللينك فيه الكود الصح.</div>'
  }
}
tick()
setInterval(tick, 4000)
</script>
</body>
</html>`
