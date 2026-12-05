export const page = (opts = {}) => `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#14125c">
<title>ستيكر بصوت</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Lalezar&display=swap" rel="stylesheet">
<style>
:root{
  --ink:#14125c;--ink-2:#1e1b7d;--ink-3:#0d0b3d;
  --paper:#fff9ef;--paper-2:#f4ead8;--paper-ink:#1a1745;--paper-dim:#5d5a86;
  --text:#f6f3ff;--text-dim:rgba(246,243,255,.74);--line:rgba(246,243,255,.16);
  --green:#25d366;--green-deep:#159a47;--green-ink:#0b2e1a;
  --yellow:#ffd23f;--coral:#ff5a6e;--lilac:#b9b2ff;--mint:#4de3b0;
  --r-l:30px;--r-m:20px;--r-s:12px;
  --font-display:'Lalezar','IBM Plex Sans Arabic',system-ui,sans-serif;
  --font-body:'IBM Plex Sans Arabic',system-ui,-apple-system,'Segoe UI',sans-serif;
  --gutter:clamp(16px,4vw,40px);
}
*{box-sizing:border-box}
html,body{margin:0}
body{
  background:var(--ink);color:var(--text);font-family:var(--font-body);
  font-size:16px;line-height:1.75;-webkit-font-smoothing:antialiased;
  min-height:100vh;position:relative;overflow-x:hidden;
  background-image:radial-gradient(circle at 1px 1px,rgba(246,243,255,.10) 1px,transparent 0);
  background-size:22px 22px;
}
body::before{
  content:"";position:fixed;inset:-20% -10% auto -10%;height:80vh;pointer-events:none;z-index:0;
  background:
    radial-gradient(1200px 600px at 85% -10%,rgba(139,108,255,.35),rgba(0,0,0,0) 70%),
    radial-gradient(900px 500px at 0% 10%,rgba(255,90,110,.16),rgba(0,0,0,0) 70%);
}
.shell{position:relative;z-index:1;max-width:1080px;margin:0 auto;padding:22px var(--gutter) 44px}
a{color:var(--lilac)}

/* header */
.top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:clamp(22px,5vw,46px)}
.brand{display:flex;align-items:center;gap:10px}
.mark{width:44px;height:44px;border-radius:14px;background:linear-gradient(160deg,#ff8a5c,#ff5a6e);display:grid;place-items:center;box-shadow:0 8px 20px rgba(255,90,110,.28);flex:none}
.mark svg{width:24px;height:24px;display:block}
.brand b{font-family:var(--font-display);font-weight:400;font-size:24px;letter-spacing:.2px}
.status{display:inline-flex;align-items:center;gap:9px;padding:8px 15px;border-radius:999px;border:1px solid var(--line);background:rgba(246,243,255,.06);color:var(--text-dim);font-size:13.5px;font-weight:500;white-space:nowrap;backdrop-filter:blur(6px)}
.status .dot{width:8px;height:8px;border-radius:50%;background:var(--lilac);flex:none;box-shadow:0 0 0 0 rgba(185,178,255,.55);animation:pulse 2.4s infinite}
.status.ok{color:#d9ffe9;border-color:rgba(37,211,102,.45);background:rgba(37,211,102,.12)}
.status.ok .dot{background:var(--green);box-shadow:0 0 0 0 rgba(37,211,102,.6);animation:pulse 2.4s infinite}
@keyframes pulse{0%{box-shadow:0 0 0 0 rgba(37,211,102,.5)}70%{box-shadow:0 0 0 9px rgba(37,211,102,0)}100%{box-shadow:0 0 0 0 rgba(37,211,102,0)}}

/* hero */
.hero{display:grid;grid-template-columns:1fr auto;align-items:center;gap:clamp(12px,3vw,28px);margin-bottom:clamp(22px,4vw,34px)}
.heroText{max-width:640px}
.stickerArt{width:clamp(130px,17vw,188px);height:auto;animation:float 6.5s ease-in-out infinite;filter:drop-shadow(0 18px 30px rgba(6,4,40,.45))}
@keyframes float{50%{transform:translateY(-9px)}}
@media (max-width:640px){.stickerArt{display:none}}
@media (prefers-reduced-motion:reduce){.stickerArt{animation:none}}
h1{font-family:var(--font-display);font-weight:400;font-size:clamp(30px,5.2vw,52px);line-height:1.18;margin:0 0 12px;color:var(--text)}
h1 em{font-style:normal;color:var(--yellow)}
.lead{color:var(--text-dim);font-size:clamp(14.5px,1.6vw,17px);margin:0}

/* layout */
.grid{display:grid;grid-template-columns:1.02fr .98fr;gap:clamp(16px,2.2vw,22px);align-items:start}
@media (max-width:880px){.grid{grid-template-columns:1fr}}
.side{display:grid;gap:clamp(14px,2vw,18px)}

/* paper cards */
.paper{background:var(--paper);color:var(--paper-ink);border-radius:var(--r-l);padding:clamp(20px,3vw,30px);box-shadow:0 26px 60px rgba(6,4,40,.42);position:relative}
.paper.soft{background:var(--paper-2);box-shadow:0 18px 44px rgba(6,4,40,.34)}
.paper.main::after{content:"";position:absolute;inset-inline-start:0;top:0;width:58px;height:58px;background:var(--ink);clip-path:polygon(0 0,100% 0,0 100%);opacity:.05}
.paper h2{font-family:var(--font-display);font-weight:400;font-size:clamp(22px,2.6vw,28px);margin:0 0 14px;color:var(--paper-ink)}
.paper p{margin:0;color:var(--paper-dim)}
.label{display:inline-flex;align-items:center;gap:8px;font-size:12.5px;font-weight:600;letter-spacing:.2px;color:var(--paper-dim);text-transform:none;margin-bottom:12px}
.label::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--coral)}

/* steps chips */
.chips{display:flex;gap:8px;margin:0 0 20px}
.chip{flex:1;display:flex;align-items:center;justify-content:center;gap:7px;font-size:13px;font-weight:600;color:var(--paper-dim);background:rgba(26,23,69,.06);border-radius:999px;padding:8px 6px;transition:background .25s,color .25s}
.chip i{font-style:normal;width:20px;height:20px;border-radius:50%;display:grid;place-items:center;background:rgba(26,23,69,.12);font-size:11.5px;font-weight:700}
.chip.on{background:var(--green);color:var(--green-ink)}
.chip.on i{background:rgba(11,46,26,.18)}
.chip.done{background:rgba(37,211,102,.18);color:#116b3a}
.chip.done i{background:var(--green);color:var(--green-ink)}

/* form */
label.f{display:block;font-size:13.5px;font-weight:600;color:var(--paper-dim);margin:0 0 8px}
input#num{
  width:100%;padding:15px 16px;border-radius:var(--r-m);border:1.5px solid #e3d7bf;background:#fff;
  color:var(--paper-ink);font-family:var(--font-body);font-size:17px;font-weight:600;
  direction:ltr;text-align:left;letter-spacing:.4px;outline:none;transition:border-color .18s,box-shadow .18s;
}
input#num::placeholder{color:#b8ae97;font-weight:500}
input#num:focus{border-color:var(--green);box-shadow:0 0 0 4px rgba(37,211,102,.18)}
.btn{
  width:100%;margin-top:14px;padding:15px 18px;border:0;border-radius:16px;cursor:pointer;
  background:var(--green);color:var(--green-ink);font-family:var(--font-body);font-weight:700;font-size:16.5px;
  box-shadow:0 5px 0 var(--green-deep);transition:transform .12s ease,box-shadow .12s ease,filter .18s;
}
.btn:hover{filter:brightness(1.04)}
.btn:active{transform:translateY(3px);box-shadow:0 2px 0 var(--green-deep)}
.btn:disabled{opacity:.65;cursor:default;transform:none;box-shadow:0 5px 0 var(--green-deep)}
.code{font-family:var(--font-display);font-size:clamp(30px,7vw,40px);letter-spacing:.14em;direction:ltr;text-align:center;color:var(--ink-2);margin:6px 0 10px}
.hint{font-size:13.5px;color:var(--paper-dim);text-align:center;margin:0}
.err{margin-top:12px;background:#ffe7e9;border:1px solid #ffc4ca;color:#8e1c2b;border-radius:var(--r-s);padding:10px 12px;font-size:14px;font-weight:600}
.note{margin-top:14px;background:#fff0b8;border:1px dashed #e8cf7a;border-radius:var(--r-m);padding:11px 13px;font-size:13.5px;color:#6b5410;display:flex;gap:9px;align-items:flex-start}
.note svg{width:16px;height:16px;flex:none;margin-top:3px}

/* steps list */
ol.list{margin:0;padding:0;list-style:none;counter-reset:s}
ol.list li{position:relative;padding-inline-start:36px;margin-bottom:12px;font-size:14.5px;color:var(--paper-ink)}
ol.list li:last-child{margin-bottom:0}
ol.list li::before{
  counter-increment:s;content:counter(s);position:absolute;inset-inline-start:0;top:2px;
  width:24px;height:24px;border-radius:50%;background:#fff;border:1.5px solid #e3d7bf;color:var(--ink-2);
  font-size:12.5px;font-weight:700;display:grid;place-items:center;font-family:var(--font-body);
}
.bullets{list-style:none;margin:0;padding:0}
.bullets li{display:flex;gap:10px;align-items:flex-start;font-size:14.5px;color:var(--paper-ink);margin-bottom:10px}
.bullets li:last-child{margin-bottom:0}
.bullets svg{width:18px;height:18px;flex:none;margin-top:4px}

.paper.tt{margin-top:clamp(16px,2.2vw,22px)}
.paper.tt .lead2{color:var(--paper-dim);font-size:14.5px;margin:0 0 16px;max-width:60ch}
.paper.tt input{width:100%;padding:14px 16px;border-radius:var(--r-m);border:1.5px solid #e3d7bf;background:#fff;color:var(--paper-ink);font-family:var(--font-body);font-size:15px;direction:ltr;text-align:left;outline:none;transition:border-color .18s,box-shadow .18s}
.paper.tt input:focus{border-color:var(--green);box-shadow:0 0 0 4px rgba(37,211,102,.18)}
footer{margin-top:clamp(24px,4vw,40px);color:rgba(246,243,255,.5);font-size:12.5px;text-align:center;line-height:1.8}
.hide{display:none!important}

/* motion */
.fade{animation:rise .6s cubic-bezier(.2,.7,.3,1) both}
.fade.d1{animation-delay:.06s}.fade.d2{animation-delay:.14s}.fade.d3{animation-delay:.22s}
@keyframes rise{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.fade{animation:none}.status .dot{animation:none}.btn{transition:none}}
</style>
</head>
<body>
<div class="shell">
  <header class="top">
    <div class="brand">
      <span class="mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v9A2.5 2.5 0 0 1 17.5 17H10l-4.2 3.4A.8.8 0 0 1 4.5 19.8V17A2.5 2.5 0 0 1 4 15.4V5.5Z" fill="#fff9ef"/><path d="M8.6 9.2v3.2M11.9 7.4v6.8M15.2 9.9v1.8" stroke="#ff5a6e" stroke-width="1.9" stroke-linecap="round"/></svg></span>
      <b>ستيكر بصوت</b>
    </div>
    <div id="status" class="status"><span class="dot"></span><span id="statusText">جاري التحقق…</span></div>
  </header>

  <section class="hero fade">
    <div class="heroText">
      <h1>ابعت فيديو لنفسك،<br>يرجعلك ملصق <em>بصوته</em>.</h1>
      <p class="lead">اربط رقمك مرة واحدة، وبعدها أي فيديو تبعته في شات «رسالة لنفسك» على واتساب يرجعلك ملصق متحرك بصوته الأصلي. أي حد يقدر يربط رقمه.</p>
    </div>
    <svg class="stickerArt" viewBox="0 0 200 200" aria-hidden="true">
      <defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff9a6c"/><stop offset="1" stop-color="#ff5a6e"/></linearGradient></defs>
      <rect x="26" y="16" width="148" height="148" rx="44" fill="url(#g1)" stroke="#fff9ef" stroke-width="6" transform="rotate(-6 100 90)"/>
      <circle cx="100" cy="76" r="37" fill="#ffd23f"/>
      <circle cx="87" cy="69" r="5.5" fill="#1a1745"/>
      <circle cx="113" cy="69" r="5.5" fill="#1a1745"/>
      <path d="M84 86c6 7 26 7 32 0" stroke="#1a1745" stroke-width="5.5" stroke-linecap="round" fill="none"/>
      <g fill="#fff9ef"><rect x="72" y="140" width="7" height="11" rx="3.5"/><rect x="88" y="132" width="7" height="19" rx="3.5"/><rect x="104" y="124" width="7" height="27" rx="3.5"/><rect x="120" y="134" width="7" height="17" rx="3.5"/></g>
      <circle cx="156" cy="148" r="23" fill="#fff9ef"/>
      <path d="M150 140v16l13-8-13-8z" fill="#25d366"/>
    </svg>
  </section>

  <div class="grid">
    <div class="paper main fade d1">
      <h2>نصّب البوت على رقمك</h2>
      <div class="chips" id="chips">
        <div class="chip on" id="chip1"><i>1</i><span>رقمك</span></div>
        <div class="chip" id="chip2"><i>2</i><span>الكود</span></div>
        <div class="chip" id="chip3"><i>3</i><span>جاهز</span></div>
      </div>

      <div id="pairBox">
        <label class="f" for="num">رقم الواتساب اللي هيربط عليه البوت</label>
        <input id="num" type="tel" inputmode="tel" autocomplete="tel" placeholder="201234567890" value="${opts.numberHint || ''}">
        <button id="go" class="btn">هات كود الربط</button>
        <div id="err" class="err hide"></div>
    <div id="pok" class="note hide" style="background:#e7fbef;border-color:#a9e8c4;color:#0f6b3a"></div>
      </div>

      <div id="codeBox" class="hide">
        <div class="code" id="code"></div>
        <div class="hint" id="codeHint">الكود صالح دقيقتين تقريبًا. لو خلص، اضغط تاني.</div>
        <div class="note">
          <svg viewBox="0 0 24 24" fill="none"><path d="M12 3 2.5 20h19L12 3Z" stroke="#b8860b" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 9.5v5M12 17.4v.2" stroke="#b8860b" stroke-width="1.8" stroke-linecap="round"/></svg>
          <span>الكود بيتبدل بسرعة، لو ظهرلك «كود غلط» ارجع واضغط «هات كود الربط» تاني.</span>
        </div>
      </div>
    </div>

    <div class="side">
      <div class="paper soft fade d2" id="steps">
        <div class="label">خطوات الربط</div>
        <ol class="list">
          <li>افتح واتساب على الموبايل ← الإعدادات ← الأجهزة المرتبطة.</li>
          <li>اختار «ربط جهاز»، وبعدين «الربط برقم الهاتف بدلًا من».</li>
          <li>اكتب الكود اللي فوق، واستنى رسالة التأكيد في الشات.</li>
        </ol>
      </div>

      <div class="paper soft fade d3" id="how">
        <div class="label">بعد الربط</div>
        <ul class="bullets">
          <li><svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill="#25d366"/><path d="m7.5 12.4 3.1 3.1 6-6.4" stroke="#0b2e1a" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg><span>افتح شات «رسالة لنفسك» وابعت فيديو.</span></li>
          <li><svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill="#25d366"/><path d="m7.5 12.4 3.1 3.1 6-6.4" stroke="#0b2e1a" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg><span>أول ٨ ثواني منه هي اللي بتتحول، عشان الملصق يفضل صغير وسريع.</span></li>
        </ul>
      </div>
    </div>
  </div>

  <div class="paper tt fade d2">
    <div class="label">تيك توك</div>
    <h2>حوّل فيديو تيك توك لملصق</h2>
    <p class="lead2">الصق لينك الفيديو، والبوت ينزّله ويحوّله ملصق بصوته، وينزّله في شات «رسالة لنفسك» على واتساب على طول. الرقم لازم يكون مربوط ومتصل.</p>
    <label class="f" for="tturl">لينك الفيديو</label>
    <input id="tturl" type="url" inputmode="url" autocomplete="off" dir="ltr" placeholder="https://vm.tiktok.com/…">
    <button id="ttgo" class="btn">حوّله لملصق وابعته</button>
    <div id="tterr" class="err hide"></div>
    <div id="ttok" class="note hide" style="background:#e7fbef;border-color:#a9e8c4;color:#0f6b3a">
      <svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill="#25d366"/><path d="m7.5 12.4 3.1 3.1 6-6.4" stroke="#0b2e1a" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <span id="ttokText">تم ✅ الملصق في شات «رسالة لنفسك».</span>
    </div>
  </div>

</div>
<script>
var $ = function (id) { return document.getElementById(id) }
var show = function (id, on) { var el = $(id); if (el) el.classList.toggle('hide', !on) }
var busy = false

function chip(step) {
  var c1 = $('chip1'), c2 = $('chip2'), c3 = $('chip3')
  if (!c1) return
  c1.className = 'chip' + (step > 1 ? ' done' : ' on')
  c2.className = 'chip' + (step > 2 ? ' done' : (step === 2 ? ' on' : ''))
  c3.className = 'chip' + (step > 2 ? ' on' : '')
}

async function refresh() {
  try {
    var r = await fetch('/api/status', { cache: 'no-store' })
    if (!r.ok) throw new Error('bad status')
    $('statusText').textContent = 'البوت شغال ✅'
    $('status').className = 'status ok'
  } catch (e) {
    $('statusText').textContent = 'مش قادر أوصل للسيرفر'
    $('status').className = 'status'
  }
}

$('go').addEventListener('click', async function () {
  if (busy) return
  var number = ($('num').value || '').replace(/\\D/g, '')
  show('err', false); show('pok', false)
  if (number.length < 8) { $('err').textContent = 'اكتب الرقم بالكود الدولي، مثال 201234567890'; show('err', true); return }
  busy = true; $('go').disabled = true; $('go').textContent = 'بجهز الكود…'
  try {
    var r = await fetch('/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ number: number }) })
    var j = await r.json()
    if (j.code) {
      $('code').textContent = j.code.replace(/(\\d{4})(\\d{4})/, '$1-$2')
      show('codeBox', true); show('steps', true); chip(2); show('err', false); show('pok', false)
    } else if (j.already) {
      show('codeBox', false); show('steps', false); chip(3); show('err', false)
      $('pok').textContent = j.connected
        ? 'رقمك مربوط بالفعل ✅ ومتصل دلوقتي — مفيش حاجة تتعمل هنا.'
        : 'رقمك مربوط بالفعل ✅ بس مش متصل دلوقتي. افتح واتساب من الموبايل واستنى ثانية.'
      show('pok', true)
    } else {
      $('err').textContent = j.error || ('حصلت مشكلة (كود ' + r.status + ')، جرب تاني'); show('err', true)
    }
  } catch (e) {
    $('err').textContent = 'مش قادر أوصل للسيرفر'; show('err', true)
  }
  busy = false; $('go').disabled = false; $('go').textContent = 'هات كود الربط'
})

var ttBusy = false
function ttSay(msg) { $('tterr').textContent = msg; show('tterr', true); show('ttok', false) }

$('ttgo').addEventListener('click', async function () {
  if (ttBusy) return
  var link = ($('tturl').value || '').trim()
  var number = ($('num').value || '').replace(/\\D/g, '')
  show('tterr', false); show('ttok', false)
  if (!link) { ttSay('حط لينك الفيديو الأول.'); return }
  if (!number) { ttSay('اكتب رقمك في خانة الربط فوق الأول.'); $('num').focus(); return }
  ttBusy = true; $('ttgo').disabled = true; $('ttgo').textContent = 'بجهز الملصق…'
  try {
    var s = await fetch('/api/session?number=' + encodeURIComponent(number)).then(function (r) { return r.json() })
    if (!s.paired) { ttSay('الرقم ده مش مربوط لسه. اكتبه بالكود الدولي زي 201559077557 من غير ٠ في الأول، أو اربط رقمك من فوق.'); $('num').focus(); return }
    if (!s.connected) { ttSay('الرقم مربوط بس مش متصل دلوقتي. افتح واتساب من الموبايل واستنى ثانية وجرب تاني.'); return }
    var r = await fetch('/api/sticker', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: link, number: number }) })
    var j = await r.json()
    if (j.ok) {
      var msg = 'تم ✅ الملصق في شات «رسالة لنفسك»'
      if (j.trimmed) msg += ' — أول ' + (j.seconds || 8) + ' ثواني من الفيديو'
      else if (j.seconds) msg += ' (' + j.seconds + ' ثانية)'
      if (j.audio) msg += '، بصوت'
      else msg += ' — الفيديو ده مفيهوش صوت، فالملصق ساكت'
      $('ttokText').textContent = msg + '.'
      show('ttok', true)
    } else {
      ttSay(j.error || 'حصلت مشكلة، جرب تاني.')
    }
  } catch (e) {
    ttSay('مش قادر أوصل للسيرفر دلوقتي. جرب تاني بعد شوية.')
  } finally {
    ttBusy = false; $('ttgo').disabled = false; $('ttgo').textContent = 'حوّله لملصق وابعته'
  }
})

refresh()
setInterval(refresh, 15000)
</script>
</body>
</html>`
