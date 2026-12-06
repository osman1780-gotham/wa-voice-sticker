/* Friendly layer on top of app.js: live number help, tap feedback, celebration.
   Nothing here changes what app.js sends to the bot. */
(function () {
  var $ = function (id) { return document.getElementById(id) }
  var num = $('num'), hint = $('hint'), hintText = $('hintText'), go = $('go')
  if (!num || !hint || !hintText) return

  var DEFAULT = hintText.textContent
  var fixBtn = null

  function setHint(text, state) {
    hintText.innerHTML = text
    hint.className = 'hintline' + (state ? ' ' + state : '')
  }

  function clearFix() {
    if (fixBtn) { fixBtn.remove(); fixBtn = null }
  }

  function addFix(label, apply) {
    clearFix()
    fixBtn = document.createElement('button')
    fixBtn.type = 'button'
    fixBtn.className = 'fix'
    fixBtn.textContent = label
    fixBtn.addEventListener('click', function () {
      apply()
      check()
      num.focus()
    })
    hint.appendChild(fixBtn)
  }

  function chipReady(on) {
    var c1 = $('chip1')
    if (!c1) return
    if (on) { if (c1.className.indexOf('ready') === -1 && c1.className.indexOf('done') === -1) c1.className += ' ready' }
    else c1.className = c1.className.replace(' ready', '')
  }

  function check() {
    var digits = (num.value || '').replace(/\D/g, '')
    num.className = ''
    clearFix()
    if (!digits) {
      setHint(DEFAULT, '')
      chipReady(false)
      return
    }
    if (digits.charAt(0) === '0') {
      num.className = 'bad'
      setHint('شيل الصفر اللي في الأول، بنكتب الرقم بالكود الدولي', 'bad')
      chipReady(false)
      addFix('أشيله وأكمل', function () { num.value = '20' + digits.replace(/^0+/, '') })
      return
    }
    if (digits.length < 8) {
      num.className = 'bad'
      setHint('ناقص <b>' + (8 - digits.length) + '</b> رقم كمان، والكود الدولي في الأول', 'bad')
      chipReady(false)
      return
    }
    if (digits.length > 15) {
      num.className = 'bad'
      setHint('الرقم أطول من اللازم، راجعه تاني', 'bad')
      chipReady(false)
      return
    }
    num.className = 'good'
    setHint('تمام، الرقم شكله صح ✓', 'good')
    chipReady(true)
  }

  num.addEventListener('input', check)
  num.addEventListener('blur', check)
  check()

  /* tap feedback */
  function ripple(btn) {
    if (!btn) return
    btn.addEventListener('click', function (e) {
      var r = btn.getBoundingClientRect()
      var d = Math.max(r.width, r.height)
      var s = document.createElement('span')
      s.className = 'ripple'
      s.style.width = s.style.height = d + 'px'
      s.style.left = (e.clientX - r.left - d / 2) + 'px'
      s.style.top = (e.clientY - r.top - d / 2) + 'px'
      btn.appendChild(s)
      setTimeout(function () { s.remove() }, 600)
    })
  }
  ripple(go); ripple($('ttgo'))

  /* celebration */
  function confetti(n) {
    var box = document.createElement('div')
    box.className = 'confetti'
    var colors = ['#0A5C4A', '#0F7A62', '#FFC94D', '#FF8A5C', '#B7E2C9']
    for (var i = 0; i < n; i++) {
      var s = document.createElement('span')
      s.style.left = (Math.random() * 100) + '%'
      s.style.top = (-10 - Math.random() * 20) + 'px'
      s.style.background = colors[i % colors.length]
      s.style.animationDelay = (Math.random() * .25) + 's'
      s.style.transform = 'rotate(' + (Math.random() * 180) + 'deg)'
      box.appendChild(s)
    }
    document.body.appendChild(box)
    setTimeout(function () { box.remove() }, 2000)
  }

  function watch(id, onShow) {
    var el = $(id)
    if (!el) return
    var was = el.className.indexOf('hide') === -1
    new MutationObserver(function () {
      var now = el.className.indexOf('hide') === -1
      if (now && !was) onShow()
      was = now
    }).observe(el, { attributes: true, attributeFilter: ['class'] })
  }

  var panel = $('pairPanel')
  watch('codeBox', function () {
    var code = $('code')
    if (code) { code.className = 'code pop'; setTimeout(function () { code.className = 'code' }, 500) }
    if (panel) panel.className = 'panel hot'
  })
  watch('pok', function () {
    var pok = $('pok')
    if (pok) { pok.className = 'note ok cheer'; setTimeout(function () { pok.className = 'note ok' }, 600) }
    confetti(18)
  })
  watch('ttok', function () { confetti(12) })
})()
