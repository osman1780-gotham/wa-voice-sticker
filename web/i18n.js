/* Arabic/English switch for the sticker tool.
   The page is written in Arabic; this file swaps the text nodes it knows about
   and keeps watching for text that app.js / ui.js write later.
   Nothing here changes what app.js sends to the bot. */
(function () {
  var KEY = 'bs_lang'

  var EN = {
    'ستيكر بصوت': 'Voice Sticker',
    'تجربة سريعة': 'Quick try',
    'جرّبها من غير ما تربط رقمك': 'Try it without linking your number',
    'ارفع فيديو قصير من موبايلك — ٣ ثواني كفاية — وشوف الملصق بنفسك. من غير رقم، ومن غير ربط، ومفيش حاجة بتتخزن.': 'Upload a short clip from your phone — 3 seconds is plenty — and see the sticker for yourself. No number, no linking, nothing kept.',
    'ارفع فيديو قصير من موبايلك — ٣ ثواني كفاية — وشوف الملصق بنفسك. من غير رقم، ومن غير ربط، ومفيش حاجة بتتخزن. المعاينة هنا ٣ ثواني بس، والمدة اللي تختارها تحت بتتطبق على ملصقات واتساب. وصورة كمان بتتحول لملصق، بس من غير صوت.': 'Upload a short clip or a picture from your phone — 3 seconds is plenty for a clip — and see the sticker for yourself. No number, no linking, nothing kept. The preview here is 3 seconds only, and the length you pick below applies to WhatsApp stickers. A picture becomes a sticker too, just without sound.',
    'اختار فيديو أو صورة وجرّب': 'Choose a video or a picture and try',
    'نزّل الملصق': 'Download the sticker',
    'شارك': 'Share',
    'اللي بتنزّله هو صورة الملصق، والصوت ملف لوحده. مفيش تطبيق تاني بيشغّل صوت الـwebp، فالتنزيل مش بيتركب في واتساب كملصق بصوت.': 'What you download is the sticker image, and the sound is a separate file. No other app plays the sound inside a webp, so a download does not install into WhatsApp as a sticker with sound.',
    'الملف ده مش فيديو ولا صورة. ارفع فيديو mp4 أو mov أو webm، أو صورة png أو jpg أو webp.': 'That file is neither a video nor a picture. Upload an mp4, mov or webm, or a png, jpg or webp picture.',
    'الملف كبير. ارفع حاجة أصغر من ٨ ميجا.': 'That file is too big. Upload something under 8 MB.',
    'بحوّل الصورة… ثانية واحدة.': 'Converting the picture… one second.',
    'الصورة ملهاش صوت، فالملصق هيوصل ساكت.': 'The picture has no sound, so the sticker arrives silent.',
    'اختار فيديو وجرّب': 'Choose a video and try',
    'ده شكل الملصق اللي هيتبعت في واتساب.': 'This is the sticker as it arrives in WhatsApp.',
    'الصوت هنا لوحده، لأن المتصفح مش بيشغّل صوت جوه الملصق. في واتساب بيوصل الصوت جوه الملصق نفسه.': 'The sound is separate here, because browsers do not play audio inside a webp. In WhatsApp the sound arrives inside the sticker itself.',
    'عايزه في واتساب؟ اربط رقمك': 'Want it in WhatsApp? Link your number',
    'بحوّل الفيديو… ثانية واحدة.': 'Converting the video… one second.',
    'تمام ✅ ده الملصق زي ما هيوصل في واتساب.': 'Done ✅ that is the sticker as it arrives in WhatsApp.',
    'الملف ده مش فيديو. ارفع فيديو mp4 أو mov أو webm.': 'That file is not a video. Upload an mp4, mov or webm.',
    'الفيديو كبير. ارفع حاجة أصغر من ٨ ميجا.': 'That video is too big. Upload something under 8 MB.',
    'إعدادات الملصق': 'Sticker settings',
    'اختار شكل الملصق وطوله': 'Pick the sticker shape and length',
    'الإعدادات دي بتتحفظ على رقمك، وبتتطبق على كل ملصق بيتبعت في واتساب من عندك.': 'These settings are saved on your number and apply to every sticker sent to WhatsApp from your account.',
    'الطول': 'Length',
    '٨ ثواني': '8 seconds',
    '١٥ ثانية': '15 seconds',
    '٨ أو ١٥ ثانية، انت اللي تختار': '8 or 15 seconds, you choose',
    'أول ٨ أو ١٥ ثانية منه هي اللي بتتحول، على حسب اللي تختاره من إعدادات الملصق.': 'The first 8 or 15 seconds are the ones that get converted, depending on what you pick in the sticker settings.',
    'الشكل': 'Shape',
    'مربع': 'Square',
    'قلب': 'Heart',
    'جاري التحقق…': 'Checking…',
    'ابعت فيديو لنفسك،': 'Send a video to yourself,',
    'يرجعلك ملصق': 'and you get a sticker',
    'بصوته': 'with its sound',
    'اربط رقمك مرة واحدة، وبعدها أي فيديو تبعته في شات «رسالة لنفسك» على واتساب يرجعلك ملصق متحرك بصوته الأصلي. من غير تطبيق، ومن غير ما تبعت لحد. أي حد يقدر يربط رقمه.':
      'Link your number once. After that, any video you send in the WhatsApp "Message yourself" chat comes back as an animated sticker with its original sound. No app, and nothing sent to anyone else. Anyone can link their own number.',
    'بصوته الأصلي': 'with its own sound',
    'من غير تطبيق': 'no app needed',
    'نصّب البوت على رقمك': 'Set the bot on your number',
    'مرة واحدة بس، وكل مرة بعدها هتلاقي الملصق مستنيك في الشات.': 'Just once. After that the sticker is waiting for you in the chat.',
    'رقمك': 'Number',
    'الكود': 'Code',
    'جاهز': 'Ready',
    'رقم الواتساب اللي هيربط عليه البوت': 'The WhatsApp number the bot will link to',
    'اكتب الرقم بالكود الدولي، مثال 201234567890': 'Type the number with the country code, for example 201234567890',
    'هات كود الربط': 'Get the link code',
    'الكود صالح دقيقتين تقريبًا. لو خلص، اضغط تاني.': 'The code is valid for about two minutes. If it runs out, tap again.',
    'الكود بيتبدل بسرعة، لو ظهرلك «كود غلط» ارجع واضغط «هات كود الربط» تاني.': 'The code changes fast. If you see "wrong code", go back and tap "Get the link code" again.',
    'خطوات الربط': 'Linking steps',
    '٣٠ ثانية': '30 seconds',
    'افتح واتساب على الموبايل ← الإعدادات ← الأجهزة المرتبطة.': 'Open WhatsApp on your phone → Settings → Linked devices.',
    'اختار «ربط جهاز»، وبعدين «الربط برقم الهاتف بدلًا من».': 'Choose "Link a device", then "Link with phone number instead".',
    'اكتب الكود اللي فوق، واستنى رسالة التأكيد في الشات.': 'Type the code above, and wait for the confirmation in the chat.',
    'بعد الربط': 'After linking',
    'افتح شات «رسالة لنفسك» وابعت فيديو.': 'Open the "Message yourself" chat and send a video.',
    'أول ملصق ليك هيبقى أحلى واحد في الشات 😄': 'Your first sticker will be the best one in the chat 😄',
    'تيك توك': 'TikTok',
    'حوّل فيديو تيك توك لملصق': 'Turn a TikTok video into a sticker',
    'عندك فيديو على تيك توك وعايزه ملصق؟ الصق اللينك، والبوت ينزّله ويحوّله ملصق بصوته، وينزّله في شات «رسالة لنفسك» على واتساب على طول. الرقم لازم يكون مربوط ومتصل.':
      'Got a TikTok video and want it as a sticker? Paste the link and the bot downloads it, turns it into a sticker with its sound, and drops it in your WhatsApp "Message yourself" chat. Your number has to be linked and connected.',
    'لينك الفيديو': 'Video link',
    'حوّله لملصق وابعته': 'Convert it and send it',
    'تم ✅ الملصق في شات «رسالة لنفسك».': 'Done ✅ the sticker is in your "Message yourself" chat.',
    'إزاي بيشتغل': 'How it works',
    'فيديو واحد، وبيرجعلك ملصق متحرك بصوته في نفس الشات.': 'One video in, one moving sticker with its sound, in the same chat.',
    'الفيديو اللي بتبعته': 'The video you send',
    'الملصق اللي بيرجع': 'The sticker you get back',
    'مثال توضيحي للشكل بس — مش ملصق حقيقي.': 'An illustration of the shape only, not a real sticker.',
    'ابعتها لصاحبك': 'Send it to a friend',
    'حد سألك «إزاي بتعمل الملصقات دي؟» ابعتله الموقع على واتساب.': 'Someone asked how you make these stickers? Send them the site on WhatsApp.',
    'شارك على واتساب': 'Share on WhatsApp',
    'إزاي تعمل ملصق بصوتك': 'How to make a voice sticker',
    'فيديو تيك توك لملصق': 'TikTok video to sticker',
    'أسئلة شائعة': 'FAQ',
    'كلّمنا': 'Contact',
    'البوت بيشتغل على رقمك بس، ومش بيبعت رسايل لحد غيرك.': 'The bot only works on your number, and never messages anyone but you.',

    /* written by app.js and ui.js */
    'البوت شغال ✅': 'Bot is online ✅',
    'مش قادر أوصل للسيرفر': "Can't reach the server",
    'مش قادر أوصل للسيرفر دلوقتي. جرب تاني بعد شوية.': "Can't reach the server right now. Try again in a bit.",
    'بجهز الكود…': 'Getting the code…',
    'بجهز الملصق…': 'Making the sticker…',
    'رقمك مربوط بالفعل ✅ ومتصل دلوقتي — مفيش حاجة تتعمل هنا.': 'Your number is already linked ✅ and connected right now. Nothing to do here.',
    'رقمك مربوط بالفعل ✅ بس مش متصل دلوقتي. افتح واتساب من الموبايل واستنى ثانية.': 'Your number is already linked ✅ but not connected right now. Open WhatsApp on your phone and wait a moment.',
    'حط لينك الفيديو الأول.': 'Paste the video link first.',
    'اكتب رقمك في خانة الربط فوق الأول.': 'Type your number in the linking box above first.',
    'الرقم ده مش مربوط لسه. اكتبه بالكود الدولي زي 201559077557 من غير ٠ في الأول، أو اربط رقمك من فوق.': 'That number is not linked yet. Type it with the country code, like 201559077557 with no leading 0, or link your number above.',
    'الرقم مربوط بس مش متصل دلوقتي. افتح واتساب من الموبايل واستنى ثانية وجرب تاني.': 'The number is linked but not connected right now. Open WhatsApp on your phone, wait a moment, and try again.',
    'حصلت مشكلة، جرب تاني.': 'Something went wrong, try again.',
    'شيل الصفر اللي في الأول، بنكتب الرقم بالكود الدولي': 'Drop the leading zero, the number goes in with the country code',
    'أشيله وأكمل': 'Remove it and continue',
    'الرقم أطول من اللازم، راجعه تاني': 'That number is too long, check it again',
    'تمام، الرقم شكله صح ✓': 'Looks good ✓',

    /* live pill and demo states from demo.js */
    'بنتأكد من البوت…': 'Checking the bot…',
    'البوت شغال دلوقتي': 'Bot is running now',
    'البوت مش متاح دلوقتي': 'Bot is offline right now',
    'البوت مش قادر يرد': "Bot can't reply right now",
    'شغال': 'Running',
    'ملصق اتعمل': 'sticker made',
    'ملصق اتعملوا': 'stickers made',
    'لحد دلوقتي': 'so far',
    'حصلت مشكلة': 'Something went wrong',
    'حصلت مشكلة في السيرفر': 'Something went wrong on the server',
    'جرّب تاني بعد شوية.': 'Try again in a bit.',
    'الرقم مش مربوط': 'Number not linked',
    'الجلسة مش مفتوحة': 'Session not open',
    'الصفحة مش قادرة توصل للسيرفر. يمكن البوت واقع أو النت قطع. جرّب بعد شوية.':
      'The page cannot reach the server. The bot may be down or the connection dropped. Try again in a bit.',
    'الرقم ده مش مربوط بالبوت لسه. اربطه من خطوات الربط فوق وبعدها جرّب تاني.':
      'That number is not linked to the bot yet. Link it in the steps above, then try again.',
    'الرقم مربوط بس الواتساب مش متصل دلوقتي. افتح واتساب من الموبايل واستنى ثانية وجرّب تاني.':
      'The number is linked but WhatsApp is not connected right now. Open WhatsApp on your phone, wait a moment, and try again.'
  }

  var REVERSE = {}
  for (var k in EN) REVERSE[EN[k]] = k

  /* messages built at runtime, matched by shape */
  var AR_MONTH_LIST = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
  var AR_MONTH_EN = { 'يناير': 'January', 'فبراير': 'February', 'مارس': 'March', 'أبريل': 'April', 'مايو': 'May', 'يونيو': 'June', 'يوليو': 'July', 'أغسطس': 'August', 'سبتمبر': 'September', 'أكتوبر': 'October', 'نوفمبر': 'November', 'ديسمبر': 'December' }

  var RULES = [
    [/^حصلت مشكلة \(كود (\d+)\)، جرب تاني$/, 'Something went wrong (code $1), try again'],
    [/^ناقص (\d+) رقم كمان، والكود الدولي في الأول$/, '$1 more digits needed, with the country code first'],
    [/^تم ✅ الملصق في شات «رسالة لنفسك» — أول (\d+) ثواني من الفيديو\.$/, 'Done ✅ the sticker is in your "Message yourself" chat, first $1 seconds of the video.'],
    [/^تم ✅ الملصق في شات «رسالة لنفسك» \((\d+) ثانية\)\.$/, 'Done ✅ the sticker is in your "Message yourself" chat ($1 seconds).'],
    [/^تم ✅ الملصق في شات «رسالة لنفسك»، بصوت\.$/, 'Done ✅ the sticker is in your "Message yourself" chat, with sound.'],
    [/^تم ✅ الملصق في شات «رسالة لنفسك» — الفيديو ده مفيهوش صوت، فالملصق ساكت\.$/, 'Done ✅ the sticker is in your "Message yourself" chat. That video had no sound, so the sticker is silent.'],
    [/^(\d+) ملصق اتعمل لحد دلوقتي$/, '$1 sticker made so far'],
    [/^(\d+) ملصق اتعملوا لحد دلوقتي$/, '$1 stickers made so far'],
    [/^شغال من (\d+) ([ء-ي]+)$/, function (full, day, month) {
      var idx = AR_MONTH_LIST.indexOf(month)
      return 'running since ' + day + (idx >= 0 ? '/' + (idx + 1) : '')
    }]
  ]

  var lang = 'ar'
  try {
    var saved = localStorage.getItem(KEY)
    if (saved === 'en' || saved === 'ar') lang = saved
  } catch (e) {}
  var q = (location.search.match(/[?&]lang=(en|ar)\b/) || [])[1]
  if (q) lang = q

  function toEn(text) {
    var t = text.trim()
    if (!t) return null
    if (EN[t] !== undefined) return text.replace(t, EN[t])
    var norm = t.replace(/[٠-٩]/g, function (c) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)) })
    for (var i = 0; i < RULES.length; i++) {
      if (RULES[i][0].test(norm)) {
        var out = typeof RULES[i][1] === 'function'
          ? norm.replace(RULES[i][0], RULES[i][1])
          : norm.replace(RULES[i][0], RULES[i][1])
        return text.replace(t, out)
      }
    }
    return null
  }

  function toAr(text) {
    var t = text.trim()
    if (!t) return null
    if (REVERSE[t] !== undefined) return text.replace(t, REVERSE[t])
    return null
  }

  function walk(root, fn) {
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null)
    var n, list = []
    while ((n = w.nextNode())) list.push(n)
    for (var i = 0; i < list.length; i++) {
      var node = list[i]
      var tag = node.parentNode && node.parentNode.nodeName
      if (tag === 'SCRIPT' || tag === 'STYLE') continue
      var next = fn(node.nodeValue)
      if (next !== null && next !== node.nodeValue) node.nodeValue = next
    }
  }

  function apply() {
    var html = document.documentElement
    html.setAttribute('lang', lang === 'en' ? 'en' : 'ar')
    html.setAttribute('dir', lang === 'en' ? 'ltr' : 'rtl')
    walk(document.body, lang === 'en' ? toEn : toAr)
    var btn = document.getElementById('langBtn')
    if (btn) btn.textContent = lang === 'en' ? 'عربي' : 'EN'
    try { localStorage.setItem(KEY, lang) } catch (e) {}
  }

  function set(l) {
    lang = l === 'en' ? 'en' : 'ar'
    apply()
    if (typeof window.BS_afterLang === 'function') { try { window.BS_afterLang(lang) } catch (e) {} }
  }

  document.addEventListener('click', function (e) {
    var t = e.target
    if (t && t.id === 'langBtn') { set(lang === 'en' ? 'ar' : 'en') }
  })

  function boot() {
    apply()
    var obs = new MutationObserver(function () {
      if (lang !== 'en') return
      walk(document.body, toEn)
    })
    obs.observe(document.body, { childList: true, subtree: true, characterData: true })
  }

  window.BS = { t: function (s) { return lang === 'en' ? (toEn(s) || s) : s }, lang: function () { return lang }, set: set }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot)
  else boot()
})()
