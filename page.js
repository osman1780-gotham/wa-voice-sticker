export const page = (opts = {}) => `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ستيكر بصوت</title>
<style>
:root{--bg:#0d1117;--card:#161b22;--line:#232b36;--txt:#e6edf3;--dim:#8b949e;--acc:#25d366;--warn:#f0b429}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--txt);font:16px/1.7 -apple-system,"Segoe UI",Tahoma,Arial,sans-serif;padding:20px}
.wrap{max-width:460px;margin:0 auto}
h1{font-size:24px;margin:18px 0 6px}
p.lead{color:var(--dim);margin:0 0 20px;font-size:15px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;margin-bottom:14px}
label{display:block;font-size:13px;color:var(--dim);margin-bottom:6px}
input{width:100%;padding:12px;border-radius:10px;border:1px solid var(--line);background:#0b0f14;color:var(--txt);font-size:16px;direction:ltr;text-align:left}
button{width:100%;margin-top:10px;padding:12px;border:0;border-radius:10px;background:var(--acc);color:#04170b;font-weight:700;font-size:16px}
button:disabled{opacity:.6}
.code{font-size:30px;letter-spacing:4px;direction:ltr;text-align:center;font-weight:800;color:var(--acc);margin:10px 0 4px}
.hint{font-size:13px;color:var(--dim);text-align:center}
ol{padding-inline-start:20px;margin:8px 0 0}
ol li{margin-bottom:8px}
.pill{display:inline-block;padding:3px 10px;border-radius:99px;font-size:13px;border:1px solid var(--line);color:var(--dim)}
.pill.ok{color:var(--acc);border-color:#1f4d33}
.err{color:var(--warn);font-size:14px;margin-top:10px}
.hide{display:none}
footer{color:var(--dim);font-size:12px;text-align:center;margin:18px 0 8px}
</style>
</head>
<body>
<div class="wrap">
  <h1>ستيكر بصوت</h1>
  <p class="lead">ابعت أي فيديو في شات «رسالة لنفسك» على واتساب، وهي راجعة لك ملصق متحرك بصوته الأصلي.</p>

  <div class="card">
    <div id="status" class="pill">جاري التحقق…</div>
    <div id="pairBox">
      <label for="num">رقم الواتساب اللي هيربط عليه البوت</label>
      <input id="num" type="tel" inputmode="tel" placeholder="201234567890" value="${opts.numberHint || ''}">
      <button id="go">هات كود الربط</button>
      <div id="err" class="err hide"></div>
    </div>
    <div id="codeBox" class="hide">
      <div class="code" id="code"></div>
      <div class="hint" id="codeHint">الكود صالح دقيقتين تقريبًا. لو خلص، اضغط تاني.</div>
    </div>
  </div>

  <div class="card" id="steps">
    <label>خطوات الربط</label>
    <ol>
      <li>افتح واتساب على الموبايل ← الإعدادات ← الأجهزة المرتبطة.</li>
      <li>اختار «ربط جهاز»، وبعدين «الربط برقم الهاتف بدلًا من».</li>
      <li>اكتب الكود اللي فوق، واستنى رسالة التأكيد في الشات.</li>
    </ol>
  </div>

  <div class="card" id="how">
    <label>بعد الربط</label>
    <p class="lead" style="margin:0">افتح شات «رسالة لنفسك» وابعت فيديو. أول ٨ ثواني منه هي اللي بتتحول، عشان الملصق يفضل صغير وسريع.</p>
  </div>
  <footer>البوت ده مش تابع لواتساب رسميًا.</footer>
</div>
<script>
const TOKEN = new URLSearchParams(location.search).get('t') || ''
const H = TOKEN ? { 'x-control-token': TOKEN } : {}
const $ = (id) => document.getElementById(id)
const show = (id, on) => $(id).classList.toggle('hide', !on)
let busy = false

async function refresh() {
  try {
    const r = await fetch('/api/status', { cache: 'no-store', headers: H })
    const j = await r.json()
    const el = $('status')
    if (j.paired) { el.textContent = 'متصل ✅'; el.className = 'pill ok'; show('pairBox', false) }
    else { el.textContent = j.connection === 'open' ? 'جاهز للربط' : 'جاري التجهيز…'; el.className = 'pill' }
  } catch { $('status').textContent = 'مش قادر أوصل للسيرفر' }
}

$('go').addEventListener('click', async () => {
  if (busy) return
  const number = ($('num').value || '').replace(/\\D/g, '')
  show('err', false)
  if (number.length < 8) { $('err').textContent = 'اكتب الرقم بالكود الدولي، مثال 201234567890'; show('err', true); return }
  busy = true; $('go').disabled = true; $('go').textContent = 'بجهز الكود…'
  try {
    const r = await fetch('/api/pair', { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify({ number }) })
    const j = await r.json()
    if (j.code) { $('code').textContent = j.code.replace(/(\\d{4})(\\d{4})/, '$1-$2'); show('codeBox', true); show('steps', true) }
    else { $('err').textContent = j.error || 'حصلت مشكلة، جرب تاني'; show('err', true) }
  } catch { $('err').textContent = 'مش قادر أوصل للسيرفر'; show('err', true) }
  busy = false; $('go').disabled = false; $('go').textContent = 'هات كود الربط'
})

refresh()
setInterval(refresh, 15000)
</script>
</body>
</html>`
