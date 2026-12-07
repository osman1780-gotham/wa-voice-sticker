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
  var number = ($('num').value || '').replace(/\D/g, '')
  show('err', false); show('pok', false)
  if (number.length < 8) { $('err').textContent = 'اكتب الرقم بالكود الدولي، مثال 201234567890'; show('err', true); return }
  busy = true; $('go').disabled = true; $('go').textContent = 'بجهز الكود…'
  try {
    var r = await fetch('/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ number: number, lang: (window.BS && BS.lang()) || 'ar' }) })
    var j = await r.json()
    if (j.code) {
      $('code').textContent = j.code.replace(/(\d{4})(\d{4})/, '$1-$2')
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
var ttShape = 'square'
try { var savedShape = localStorage.getItem('bs_shape'); if (savedShape === 'heart' || savedShape === 'square') ttShape = savedShape } catch (e) {}

function paintShape() {
  var sq = $('shapesq'), ht = $('shapeht')
  if (!sq || !ht) return
  sq.className = 'shapebtn' + (ttShape === 'square' ? ' on' : '')
  ht.className = 'shapebtn' + (ttShape === 'heart' ? ' on' : '')
  sq.setAttribute('aria-checked', ttShape === 'square' ? 'true' : 'false')
  ht.setAttribute('aria-checked', ttShape === 'heart' ? 'true' : 'false')
}
function pickShape(s) {
  ttShape = s === 'heart' ? 'heart' : 'square'
  try { localStorage.setItem('bs_shape', ttShape) } catch (e) {}
  paintShape()
}
if ($('shapesq')) $('shapesq').addEventListener('click', function () { pickShape('square') })
if ($('shapeht')) $('shapeht').addEventListener('click', function () { pickShape('heart') })
paintShape()
function ttSay(msg) { $('tterr').textContent = msg; show('tterr', true); show('ttok', false) }

$('ttgo').addEventListener('click', async function () {
  if (ttBusy) return
  var link = ($('tturl').value || '').trim()
  var number = ($('num').value || '').replace(/\D/g, '')
  show('tterr', false); show('ttok', false)
  if (!link) { ttSay('حط لينك الفيديو الأول.'); return }
  if (!number) { ttSay('اكتب رقمك في خانة الربط فوق الأول.'); $('num').focus(); return }
  ttBusy = true; $('ttgo').disabled = true; $('ttgo').textContent = 'بجهز الملصق…'
  try {
    var s = await fetch('/api/session?number=' + encodeURIComponent(number)).then(function (r) { return r.json() })
    if (!s.paired) { ttSay('الرقم ده مش مربوط لسه. اكتبه بالكود الدولي زي 201559077557 من غير ٠ في الأول، أو اربط رقمك من فوق.'); $('num').focus(); return }
    if (!s.connected) { ttSay('الرقم مربوط بس مش متصل دلوقتي. افتح واتساب من الموبايل واستنى ثانية وجرب تاني.'); return }
    var r = await fetch('/api/sticker', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: link, number: number, shape: ttShape, lang: (window.BS && BS.lang()) || 'ar' }) })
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
