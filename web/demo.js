(function () {
  var css = [
    '.statsbar{display:flex;align-items:center;gap:12px;flex-wrap:wrap;font-size:12.5px;color:var(--muted);margin:0 0 16px;padding:8px 12px;border:1px solid var(--line);border-radius:12px;background:#FFFDF8}',
    '.live{display:inline-flex;align-items:center;gap:6px}',
    '.live i{width:8px;height:8px;border-radius:50%;background:#0E6B3E;box-shadow:0 0 0 3px rgba(14,107,62,.15)}',
    '.live.off i{background:#B03A2E;box-shadow:0 0 0 3px rgba(176,58,46,.15)}',
    '.chip{position:relative}',
    '.tickb{position:absolute;top:-6px;inset-inline-end:-6px;width:16px;height:16px;border-radius:50%;background:#0E6B3E;color:#fff;font-size:10px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 3px rgba(0,0,0,.25);animation:pop .4s ease}',
    '@keyframes pop{0%{transform:scale(.6)}60%{transform:scale(1.18)}100%{transform:scale(1)}}',
    '#codeWrap{position:relative}',
    '#code{font-size:clamp(30px,9.5vw,42px)!important;letter-spacing:6px;direction:ltr;text-align:center;font-weight:800;line-height:1.25}',
    '.wasteps{margin-top:10px;padding:10px 12px;border:1px dashed var(--line-2);border-radius:12px;background:#FFFDF8;font-size:13.5px;line-height:1.75}',
    '.wasteps b{display:block;font-size:12.5px;color:var(--muted);font-weight:600;margin-bottom:4px}',
    '.wasteps ol{margin:0;padding-inline-start:20px}',
    '.wasteps li{margin:1px 0}',
    '.wasteps .clips{display:block;margin-top:7px;color:#0E6B3E;font-weight:600;font-size:12.5px}',
    '.codectl{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}',
    '.cbtn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:9px 14px;border-radius:999px;border:1px solid var(--line-2);background:#FFFDF8;color:var(--ink);font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;text-decoration:none}',
    '.cbtn.pri,.cbtn.pri:visited{background:#0A5C4A!important;color:#FFFDF8!important;border-color:#0A5C4A!important;text-decoration:none}',
    '.cbtn.done{background:#DFF3E6;border-color:#9FD8B4;color:#0E6B3E}',
    '.copynote{font-size:12px;color:var(--muted);margin-top:6px;display:none}',
    '.copynote.show{display:block}',
    '.diag{display:none;margin-top:10px;padding:10px 12px;border-radius:12px;border:1px solid #E7C9A8;background:#FFF6EC;font-size:13.5px;line-height:1.55}',
    '.diag.show{display:block}',
    '.diag b{display:block;font-size:13.5px;color:#8A4B00;margin-bottom:2px}',
    '.diag span{color:#5A4A38}',
    '#connectedPanel{display:none}',
    '#connectedPanel.show{display:block}',
    '.conn{display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:14px;background:#DFF3E6;border:1px solid #9FD8B4;color:#0E6B3E;font-weight:700;font-size:15px}',
    '.conn .dotc{width:10px;height:10px;border-radius:50%;background:#0E6B3E;box-shadow:0 0 0 4px rgba(14,107,62,.18)}',
    '.conn-num{font-size:15px;color:var(--ink);margin:10px 0 2px;direction:ltr;text-align:right;font-weight:600;letter-spacing:.4px}',
    '.conn-sub{font-size:12.5px;color:var(--muted);margin-bottom:12px}',
    '.conn-btns{display:flex;gap:8px;flex-wrap:wrap}',
    '.conf{position:fixed;top:-12px;width:8px;height:14px;border-radius:2px;z-index:9999;pointer-events:none;animation:fall 1.5s linear forwards}',
    '@keyframes fall{to{transform:translateY(105vh) rotate(540deg);opacity:.1}}'
  ].join('');
  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  var AR_D = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
  function arNum(n) { return String(n).replace(/[0-9]/g, function (d) { return AR_D[+d]; }); }

  // ---------- sound: only ever from a user action ----------
  var actx = null;
  function ac() {
    if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; } }
    if (actx && actx.state === 'suspended') actx.resume();
    return actx;
  }
  function tone(freq, dur, type, gain) {
    var c = ac(); if (!c) return;
    try {
      var o = c.createOscillator(), g = c.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      o.connect(g); g.connect(c.destination);
      var t = c.currentTime;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain || 0.06, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (dur || 0.15));
      o.start(t); o.stop(t + (dur || 0.15) + 0.03);
    } catch (e) {}
  }
  function buzz(ms) { if (navigator.vibrate) { try { navigator.vibrate(ms || 14); } catch (e) {} } }
  function confetti(n) {
    var colors = ['#0A5C4A', '#FF8A5C', '#FFC94D', '#0F7A62', '#E8EFEA'];
    for (var i = 0; i < (n || 24); i++) {
      var d = document.createElement('div');
      d.className = 'conf';
      d.style.left = (Math.random() * 96 + 2) + 'vw';
      d.style.background = colors[i % colors.length];
      d.style.animationDelay = (Math.random() * 0.3) + 's';
      d.style.animationDuration = (1.1 + Math.random() * 0.7) + 's';
      document.body.appendChild(d);
      (function (el) { setTimeout(function () { el.remove(); }, 2300); })(d);
    }
  }

  // ---------- the status strip (moved out of the removed demo card) ----------
  var cols = document.querySelector('.cols');
  if (cols && cols.parentNode) {
    var bar = document.createElement('div');
    bar.className = 'statsbar';
    bar.innerHTML = '<span class="live" id="livePill"><i></i><span id="liveStatus">بنتأكد من البوت…</span></span><span id="launchText"></span><span id="totalText" style="display:none"></span>';
    cols.parentNode.insertBefore(bar, cols);
  }

  // ---------- one-tap WhatsApp + copy, in the code box ----------
  var codeBox = document.getElementById('codeBox');
  var codeEl = document.getElementById('code');
  var waBtn = null, copyNote = null;
  function codeDigits() { return (codeEl && codeEl.textContent || '').replace(/\D/g, ''); }
  // the code is typed inside WhatsApp itself (Linked devices -> Link with phone number),
  // so the button opens WhatsApp with the code already on the clipboard. No chat picker.
  function refreshWaHref() {
    if (waBtn) waBtn.setAttribute('href', 'whatsapp://');
  }
  if (codeBox && codeEl && !document.getElementById('codeWrap')) {
    var wrap = document.createElement('div');
    wrap.id = 'codeWrap';
    var ctl = document.createElement('div');
    ctl.className = 'codectl';

    var copyBtn = document.createElement('button');
    copyBtn.id = 'copyCode'; copyBtn.type = 'button'; copyBtn.className = 'cbtn';
    copyBtn.innerHTML = '<span>انسخ الكود</span>';

    waBtn = document.createElement('a');
    waBtn.id = 'waOpen'; waBtn.className = 'cbtn pri';
    waBtn.textContent = 'افتح واتساب';
    waBtn.setAttribute('href', 'whatsapp://');

    ctl.appendChild(copyBtn);
    ctl.appendChild(waBtn);

    codeEl.parentNode.insertBefore(wrap, codeEl);
    wrap.appendChild(codeEl);
    wrap.appendChild(ctl);

    copyNote = document.createElement('div');
    copyNote.className = 'copynote';
    copyNote.id = 'copyNote';
    copyNote.textContent = 'الكود بيتكتب جوه واتساب نفسه: الإعدادات ← الأجهزة المرتبطة ← ربط جهاز ← «الربط برقم الهاتف بدلًا من»، والصقه من الكليبورد.';
    ctl.parentNode.insertBefore(copyNote, ctl.nextSibling);

    function doCopy(then) {
      var txt = codeDigits();
      var ok = function () { then && then(true); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(ok, function () { ok(false); });
      } else {
        var ta = document.createElement('textarea');
        ta.value = txt; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); } catch (e) {}
        ta.remove(); ok(true);
      }
    }
    copyBtn.addEventListener('click', function () {
      doCopy(function () {
        copyBtn.classList.add('done');
        copyBtn.querySelector('span').textContent = 'اتنسخ ✓';
        tone(880, 0.12, 'sine', 0.07);
        buzz(16);
        setTimeout(function () { copyBtn.classList.remove('done'); copyBtn.querySelector('span').textContent = 'انسخ الكود'; }, 2200);
      });
    });
    // one tap: code to the clipboard, then WhatsApp opens with the code prefilled
    waBtn.addEventListener('click', function () {
      doCopy();
      tone(660, 0.1, 'sine', 0.06);
      buzz(12);
      if (copyNote) copyNote.classList.add('show');
      copyBtn.classList.add('done');
      copyBtn.querySelector('span').textContent = 'اتنسخ ✓';
      setTimeout(function () { copyBtn.classList.remove('done'); copyBtn.querySelector('span').textContent = 'انسخ الكود'; }, 2200);
    });
    var codeWatch = new MutationObserver(function () { refreshWaHref(); });
    codeWatch.observe(codeEl, { childList: true, characterData: true, subtree: true });
    refreshWaHref();
  }

  // ---------- plain-Arabic diagnostics instead of a raw error ----------
  function classify(status, body, netErr) {
    var msg = String((body && (body.error || body.message)) || '');
    if (netErr) return { t: 'البوت مش متاح دلوقتي', d: 'الصفحة مش قادرة توصل للسيرفر. يمكن البوت واقع أو النت قطع. جرّب بعد شوية.' };
    if (status === 400 && /الكود الدولي/.test(msg)) {
      if (/من غير ٠/.test(msg)) return { t: 'الرقم فيه صفر زيادة في الأول', d: 'اكتب الرقم بالكود الدولي من غير ٠، مثال 201559077557.' };
      return { t: 'الرقم مش مكتوب صح', d: 'اكتب الرقم بالكود الدولي كامل، مثال 201559077557 (من غير + ومن غير ٠).' };
    }
    if (status === 404) return { t: 'الرقم مش مربوط', d: 'الرقم ده مش مربوط بالبوت. اربطه الأول من فوق.' };
    if (status === 409 && /مش مربوط/.test(msg)) return { t: 'الرقم مش مربوط', d: 'الرقم ده مش مربوط بالبوت لسه. اربطه من خطوات الربط فوق وبعدها جرّب تاني.' };
    if (status === 409 && /مش متصل/.test(msg)) return { t: 'الجلسة مش مفتوحة', d: 'الرقم مربوط بس الواتساب مش متصل دلوقتي. افتح واتساب من الموبايل واستنى ثانية وجرّب تاني.' };
    if (status === 409 && /مش مفعّل من المتصفح/.test(msg)) return { t: 'المتصفح ده مش مفعّل للرقم', d: 'اربط الرقم من المتصفح ده، أو افتح لينك السجل بتاعك مرة من هنا.' };
    if (status === 403) return { t: 'مش من نفس المتصفح', d: 'العملية دي لازم تتم من المتصفح اللي ربط الرقم.' };
    if (status === 429) return { t: 'طلبات كتير', d: msg || 'استنى شوية وجرّب تاني.' };
    if (status === 502 || status === 504) return { t: 'البوت مش قادر يرد', d: msg || 'تيك توك أو السيرفر مردّش. جرّب تاني بعد شوية.' };
    if (status >= 500) return { t: 'حصلت مشكلة في السيرفر', d: msg || 'جرّب تاني بعد شوية.' };
    if (msg) return { t: 'حصلت مشكلة', d: msg };
    return { t: 'حصلت مشكلة', d: 'جرّب تاني بعد شوية.' };
  }
  function mkDiag(afterEl) {
    if (!afterEl || !afterEl.parentNode) return null;
    var d = document.createElement('div');
    d.className = 'diag';
    d.innerHTML = '<b></b><span></span>';
    d._raw = afterEl;
    afterEl.parentNode.insertBefore(d, afterEl.nextSibling);
    return d;
  }
  function showDiag(el, info) {
    if (!el) return;
    el.querySelector('b').textContent = info.t;
    el.querySelector('span').textContent = info.d;
    el.classList.add('show');
    // one message, not two: the plain-Arabic diagnosis replaces the raw error box
    if (el._raw) el._raw.style.display = 'none';
  }
  function hideDiag(el) {
    if (!el) return;
    el.classList.remove('show');
    if (el._raw) el._raw.style.display = '';
  }
  var pairDiag = mkDiag(document.getElementById('err'));
  var ttDiag = mkDiag(document.getElementById('tterr'));

  // ---------- watch the real API calls so failures can be classified ----------
  var origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function () {
      var url = String((arguments[0] && arguments[0].url) || arguments[0] || '');
      var p = origFetch.apply(this, arguments);
      if (url.indexOf('/api/pair') !== -1 || url.indexOf('/api/sticker') !== -1 || url.indexOf('/api/unlink') !== -1) {
        var isPair = url.indexOf('/api/pair') !== -1;
        var isSticker = url.indexOf('/api/sticker') !== -1;
        var target = isPair ? pairDiag : (isSticker ? ttDiag : null);
        if (target) hideDiag(target);
        p.then(function (r) {
          return r.clone().json().then(function (j) {
            if (r.ok) {
              if (isSticker && j && j.ok) { confetti(26); tone(720, 0.16, 'sine', 0.07); }
              return;
            }
            if (target) showDiag(target, classify(r.status, j, false));
          }).catch(function () {});
        }).catch(function () { if (target) showDiag(target, classify(0, null, true)); });
      }
      return p;
    };
  }

  // ---------- step chips tick themselves ----------
  ['chip1', 'chip2', 'chip3'].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    new MutationObserver(function () {
      var isDone = el.classList.contains('done');
      var badge = el.querySelector('.tickb');
      if (isDone && !badge) {
        var b = document.createElement('span');
        b.className = 'tickb'; b.textContent = '✓';
        (el.querySelector('i') || el).appendChild(b);
        tone(760, 0.1, 'sine', 0.05); buzz(10);
      } else if (!isDone && badge) {
        badge.remove();
      }
    }).observe(el, { attributes: true, attributeFilter: ['class'] });
  });

  // ---------- remember the number, then show a real connected state ----------
  var pairPanel = document.getElementById('pairPanel');
  var pairBox = document.getElementById('pairBox');
  var numInput = document.getElementById('num');
  var connPanel = null;
  if (pairPanel) {
    connPanel = document.createElement('div');
    connPanel.id = 'connectedPanel';
    connPanel.innerHTML = [
      '<div class="conn"><span class="dotc"></span><span>متصل وشغال</span></div>',
      '<div class="conn-num" id="connNum"></div>',
      '<div class="conn-sub">البوت مربوط على الرقم ده. ابعت أي فيديو تيك توك من تحت وهيرجعلك ملصق بصوته في شات «رسالة لنفسك».</div>',
      '<div class="conn-btns">',
      '  <button class="cbtn pri" id="connTry" type="button">جرّب ملصق دلوقتي</button>',
      '  <button class="cbtn" id="connUnlink" type="button">افصل الرقم</button>',
      '</div>',
      '<div class="diag" id="unlinkDiag"><b></b><span></span></div>'
    ].join('');
    pairPanel.appendChild(connPanel);
  }
  function fmtNum(n) {
    var s = String(n || '');
    if (s.length < 9) return s;
    return '+' + s.slice(0, s.length - 9) + ' ' + s.slice(-9, -6) + ' ' + s.slice(-6, -3) + ' ' + s.slice(-3);
  }
  function savedNumber() { try { return localStorage.getItem('wsk_num') || ''; } catch (e) { return ''; } }
  function saveNumber(n) { try { if (n) localStorage.setItem('wsk_num', n); } catch (e) {} }
  function clearNumber() { try { localStorage.removeItem('wsk_num'); } catch (e) {} }

  function showConnected(number) {
    if (!connPanel) return;
    document.getElementById('connNum').textContent = fmtNum(number);
    connPanel.classList.add('show');
    if (pairBox) pairBox.style.display = 'none';
    if (codeBox) codeBox.classList.add('hide');
  }
  function hideConnected() {
    if (!connPanel) return;
    connPanel.classList.remove('show');
    if (pairBox) pairBox.style.display = '';
  }
  function checkSession() {
    var n = (numInput && numInput.value || '').replace(/\D/g, '') || savedNumber();
    if (!n) return;
    origFetch('/api/session?number=' + encodeURIComponent(n), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j && j.paired && j.connected) showConnected(n);
        else if (j && j.paired) { hideConnected(); if (pairDiag) showDiag(pairDiag, { t: 'الجلسة مش مفتوحة', d: 'الرقم مربوط بس الواتساب مش متصل دلوقتي. افتح واتساب من الموبايل واستنى ثانية.' }); }
        else hideConnected();
      })
      .catch(function () {});
  }
  if (numInput && savedNumber() && !numInput.value) numInput.value = savedNumber();
  var origGo = document.getElementById('go');
  if (origGo) origGo.addEventListener('click', function () {
    setTimeout(function () { saveNumber((numInput && numInput.value || '').replace(/\D/g, '')); }, 600);
  });
  if (codeBox) new MutationObserver(function () {
    if (!codeBox.classList.contains('hide')) {
      saveNumber((numInput && numInput.value || '').replace(/\D/g, ''));
      refreshWaHref();
      celebrateOnce();
      setTimeout(checkSession, 4000);
    }
  }).observe(codeBox, { attributes: true, attributeFilter: ['class'] });

  var connTry = document.getElementById('connTry');
  if (connTry) connTry.addEventListener('click', function () {
    var tt = document.getElementById('tturl');
    if (numInput && !numInput.value) numInput.value = savedNumber();
    if (tt && tt.scrollIntoView) tt.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(function () { if (tt) tt.focus(); }, 400);
    tone(660, 0.1, 'sine', 0.05);
  });
  var connUnlink = document.getElementById('connUnlink');
  var unlinkDiag = document.getElementById('unlinkDiag');
  if (connUnlink) connUnlink.addEventListener('click', function () {
    var n = savedNumber() || (numInput && numInput.value || '').replace(/\D/g, '');
    if (!n) return;
    if (!window.confirm('متأكد إنك عايز تفصل الرقم ' + fmtNum(n) + ' عن البوت؟ هتحتاج تربطه من الأول بعد كده.')) return;
    connUnlink.disabled = true;
    origFetch('/api/unlink', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ number: n }) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, j: j }; }); })
      .then(function (res) {
        connUnlink.disabled = false;
        if (res.ok) {
          clearNumber();
          hideConnected();
          if (unlinkDiag) unlinkDiag.classList.remove('show');
          tone(520, 0.14, 'sine', 0.06);
          if (pairDiag) showDiag(pairDiag, { t: 'الرقم اتفصل', d: 'لو عايز تربطه تاني، اطلب كود جديد من فوق.' });
        } else if (unlinkDiag) {
          var info = classify(res.status, res.j, false);
          unlinkDiag.querySelector('b').textContent = info.t;
          unlinkDiag.querySelector('span').textContent = info.d;
          unlinkDiag.classList.add('show');
        }
      })
      .catch(function () {
        connUnlink.disabled = false;
        if (unlinkDiag) {
          var info = classify(0, null, true);
          unlinkDiag.querySelector('b').textContent = info.t;
          unlinkDiag.querySelector('span').textContent = info.d;
          unlinkDiag.classList.add('show');
        }
      });
  });

  // ---------- celebration when a code actually appears ----------
  var celebrated = 0;
  function celebrateOnce() {
    if (celebrated) return;
    celebrated = 1;
    confetti(36); tone(660, 0.16, 'sine', 0.08);
    setTimeout(function () { tone(880, 0.16, 'sine', 0.07); }, 130);
    setTimeout(function () { tone(1180, 0.2, 'sine', 0.06); }, 270);
    buzz(26);
  }
  var pok = document.getElementById('pok');
  if (pok) new MutationObserver(function () {
    if (!pok.classList.contains('hide')) celebrateOnce();
  }).observe(pok, { attributes: true, attributeFilter: ['class'] });

  // ---------- launch date + all-time sticker count ----------
  var launchEl = document.getElementById('launchText');
  var totalEl = document.getElementById('totalText');
  var AR_MONTH = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
  function fmtLaunch(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    if (!m) return '';
    var d = Number(m[3]), mo = Number(m[2]);
    if (!d || !mo || mo > 12) return '';
    return 'شغال من ' + arNum(d) + ' ' + AR_MONTH[mo - 1];
  }
  function paintStats(j) {
    if (launchEl && j && j.launchedAt) {
      var txt = fmtLaunch(j.launchedAt);
      if (txt) launchEl.textContent = txt;
    }
    if (totalEl && j && typeof j.stickers === 'number') {
      if (j.stickers > 0) {
        totalEl.textContent = j.stickers + (j.stickers === 1 ? ' ملصق اتعمل' : ' ملصق اتعملوا') + ' لحد دلوقتي';
        totalEl.style.display = '';
      } else {
        totalEl.textContent = '';
        totalEl.style.display = 'none';
      }
    }
  }
  function pollStats() {
    try {
      origFetch('/api/status', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(paintStats).catch(function () {});
    } catch (e) {}
  }
  pollStats();
  setInterval(pollStats, 30000);
  setInterval(checkSession, 20000);

  // ---------- mirror the real bot status into the strip ----------
  var statusText = document.getElementById('statusText');
  var livePill = document.getElementById('livePill');
  var liveStatus = document.getElementById('liveStatus');
  if (statusText && liveStatus) {
    var sync = function () {
      var txt = statusText.textContent || '';
      var ok = txt.indexOf('شغال') !== -1 || /online/i.test(txt);
      liveStatus.textContent = ok ? 'البوت شغال دلوقتي' : 'البوت مش متاح دلوقتي';
      livePill.classList.toggle('off', !ok);
    };
    new MutationObserver(sync).observe(statusText, { childList: true, characterData: true, subtree: true });
    sync();
  }
  // ---------- the exact WhatsApp labels under the code, and a big readable code ----------
  (function () {
    var box = document.getElementById('codeBox');
    var code = document.getElementById('code');
    if (!box) return;
    if (!document.getElementById('waSteps')) {
      var d = document.createElement('div');
      d.className = 'wasteps';
      d.id = 'waSteps';
      d.innerHTML = [
        '<b>جوه واتساب، بالترتيب:</b>',
        '<ol>',
        '  <li>الإعدادات</li>',
        '  <li>الأجهزة المرتبطة</li>',
        '  <li>الربط برقم الهاتف</li>',
        '</ol>',
        '<span class="clips">الكود بقى في الكليبورد أول ما تدوس فوق — دوس مطوّل على أول خانة واختار «لصق»، أو اقراه من الشاشة واكتبه.</span>'
      ].join('');
      var note = document.getElementById('copyNote');
      if (note && note.parentNode) note.parentNode.insertBefore(d, note.nextSibling);
      else box.appendChild(d);
    }
    // show the code as 1234 5678 instead of 1234-5678 so it reads off the screen
    if (code) {
      var fix = function () {
        var t = code.textContent || '';
        if (t.indexOf('-') !== -1) {
          var clean = t.replace('-', ' ');
          if (code.textContent !== clean) code.textContent = clean;
        }
      };
      new MutationObserver(fix).observe(code, { childList: true, characterData: true, subtree: true });
      fix();
    }
  })();

  checkSession();
})();
