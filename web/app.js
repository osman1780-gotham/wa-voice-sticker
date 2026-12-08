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
var ttLen = 8
try { var savedLen = Number(localStorage.getItem('bs_len')); if (savedLen === 8 || savedLen === 15) ttLen = savedLen } catch (e) {}
function paintLen() {
  var a = $('len8'), b = $('len15')
  if (!a || !b) return
  a.className = 'shapebtn' + (ttLen === 8 ? ' on' : '')
  b.className = 'shapebtn' + (ttLen === 15 ? ' on' : '')
  a.setAttribute('aria-checked', ttLen === 8 ? 'true' : 'false')
  b.setAttribute('aria-checked', ttLen === 15 ? 'true' : 'false')
}
function pickLen(n) {
  ttLen = n === 15 ? 15 : 8
  try { localStorage.setItem('bs_len', String(ttLen)) } catch (e) {}
  paintLen()
}
if ($('len8')) $('len8').addEventListener('click', function () { pickLen(8) })
if ($('len15')) $('len15').addEventListener('click', function () { pickLen(15) })
paintLen()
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
    var r = await fetch('/api/sticker', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: link, number: number, shape: ttShape, seconds: ttLen, lang: (window.BS && BS.lang()) || 'ar' }) })
    var j = await r.json()
    if (j.ok) {
      var msg = 'تم ✅ الملصق في شات «رسالة لنفسك»'
      if (j.trimmed) msg += ' — أول ' + (j.seconds || ttLen) + ' ثانية من الفيديو'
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

// try it before linking: upload a clip, get the sticker back, nothing leaves a number behind
var tryBusy = false
var tryUrls = []
function trySay(msg, kind) {
  var h = $('tryhint')
  if (h) { h.textContent = msg || ''; h.className = 'hintline' + (kind === 'good' ? ' good' : '') }
}
function tryFail(msg) {
  $('tryerr').textContent = msg
  show('tryerr', true)
  show('tryout', false)
}
function b64Blob(b64, type) {
  var bin = atob(b64), n = bin.length, arr = new Uint8Array(n)
  for (var i = 0; i < n; i++) arr[i] = bin.charCodeAt(i)
  return new Blob([arr], { type: type })
}
if ($('trygo')) $('trygo').addEventListener('click', function () { if (!tryBusy) $('tryfile').click() })
if ($('trycta')) $('trycta').addEventListener('click', function () {
  var p = $('pairPanel')
  if (p) p.scrollIntoView({ behavior: 'smooth', block: 'start' })
  if ($('num')) setTimeout(function () { $('num').focus() }, 400)
})
var tryBlob = null
if ($('trydl')) $('trydl').addEventListener('click', function () {
  if (!tryBlob) return
  var a = document.createElement('a')
  a.href = URL.createObjectURL(tryBlob)
  a.download = 'sticker.webp'
  document.body.appendChild(a); a.click()
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove() }, 1500)
})
if ($('tryshare')) {
  var canShareFiles = !!(navigator.canShare && navigator.share)
  try { canShareFiles = canShareFiles && navigator.canShare({ files: [new File([new Blob(['x'], { type: 'image/webp' })], 'sticker.webp', { type: 'image/webp' })] }) } catch (e) { canShareFiles = false }
  if (canShareFiles) {
    show('tryshare', true)
    $('tryshare').addEventListener('click', async function () {
      if (!tryBlob) return
      try { await navigator.share({ files: [new File([tryBlob], 'sticker.webp', { type: 'image/webp' })], title: 'ستيكر بصوت' }) } catch (e) {}
    })
  }
}
if ($('tryfile')) $('tryfile').addEventListener('change', async function () {
  var f = this.files && this.files[0]
  this.value = ''
  if (!f || tryBusy) return
  show('tryerr', false); show('tryout', false)
  var ftype = f.type || ''
  var isImg = /^image\/(png|jpeg|webp)$/.test(ftype)
  if (!isImg && !/^video\/(mp4|quicktime|webm|x-matroska)$/.test(ftype)) { tryFail('الملف ده مش فيديو ولا صورة. ارفع فيديو mp4 أو mov أو webm، أو صورة png أو jpg أو webp.'); return }
  if (f.size > 8 * 1024 * 1024) { tryFail('الملف كبير. ارفع حاجة أصغر من ٨ ميجا.'); return }
  tryBusy = true; $('trygo').disabled = true; $('trygo').textContent = 'بجهز الملصق…'
  trySay(isImg ? 'بحوّل الصورة… ثانية واحدة.' : 'بحوّل الفيديو… ثانية واحدة.')
  try {
    var r = await fetch('/api/try?shape=' + encodeURIComponent(ttShape), { method: 'POST', headers: { 'content-type': f.type }, body: f })
    var j = await r.json().catch(function () { return {} })
    if (!r.ok || !j.ok) { tryFail(j.error || 'حصلت مشكلة وأنا بحوّل الفيديو. جرب تاني.'); trySay(''); return }
    for (var k = 0; k < tryUrls.length; k++) { try { URL.revokeObjectURL(tryUrls[k]) } catch (e) {} }
    tryUrls = []
    tryBlob = b64Blob(j.sticker, 'image/webp')
    var img = URL.createObjectURL(tryBlob)
    tryUrls.push(img)
    $('tryimg').src = img
    if (j.audio) {
      var au = URL.createObjectURL(b64Blob(j.audio, 'audio/ogg'))
      tryUrls.push(au)
      $('tryaudio').src = au
      show('tryaudio', true)
    } else {
      $('tryaudio').removeAttribute('src')
      show('tryaudio', false)
    }
    if (j.kind === 'image') {
      $('tryline').textContent = (j.shape === 'heart' ? 'الملصق ده صورة على شكل قلب' : 'الملصق ده صورة مربعة') + ' · ' + (j.kb || '') + ' كيلو'
      $('tryfine').textContent = 'الصورة ملهاش صوت، فالملصق هيوصل ساكت.'
    } else {
      $('tryline').textContent = (j.shape === 'heart' ? 'الملصق ده على شكل قلب' : 'الملصق ده مربع') + ' · ' + (j.seconds || 3) + ' ثانية · ' + (j.kb || '') + ' كيلو'
      $('tryfine').textContent = j.audio
        ? 'الصوت هنا لوحده، لأن المتصفح مش بيشغّل صوت جوه الملصق. في واتساب بيوصل الصوت جوه الملصق نفسه.'
        : 'الفيديو ده مفيهوش صوت، فالملصق هيوصل ساكت.'
    }
    show('tryout', true)
    trySay('تمام ✅ ده الملصق زي ما هيوصل في واتساب.', 'good')
  } catch (e) {
    tryFail('مش قادر أوصل للسيرفر دلوقتي. جرب تاني بعد شوية.'); trySay('')
  } finally {
    tryBusy = false; $('trygo').disabled = false; $('trygo').textContent = 'اختار فيديو أو صورة وجرّب'
  }
})

refresh()
setInterval(refresh, 15000)
