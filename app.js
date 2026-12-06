/* ==========================================================================
   نَفَس — app.js
   الحالة، المحرّك، الواجهات، المؤقت
   ========================================================================== */
'use strict';

/* ---------- أدوات ---------- */
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const pad = n => String(n).padStart(2, '0');
const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const nf = new Intl.NumberFormat('en-US');
const num = n => nf.format(Math.round(n || 0));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const icon = (name, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dayDiff = (a, b) => Math.round((new Date(b) - new Date(a)) / 86400000);
const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const prettyDate = d => `${AR_DAYS[d.getDay()]} ${d.getDate()} ${AR_MONTHS[d.getMonth()]}`;
const hhmm = sec => `${pad(Math.floor(sec / 60))}:${pad(Math.floor(sec % 60))}`;

/* ---------- الحالة ---------- */
const KEY = 'nafas_v2';
const OLD_KEY = 'nafas_pro_data';
const OLD_PREF = 'nafas_pro_prefs';

function defaultState() {
  return {
    v: 2,
    profile: {
      name: '', quitAt: null, cigsPerDay: 20, packPrice: 45, cigsPerPack: 20,
      yearsSmoked: 0, why: '', hardestTime: '', goal: 100
    },
    log: {},          // 'YYYY-MM-DD': {status, cigs, craving, mood, sleep, note, breath, tasks:[]}
    xp: 0,
    medals: [],
    sessions: [],     // {ts, mode, sec, cycles}
    urges: [],        // {ts, intensity, trigger, outcome}
    notes: [],        // {ts, text}
    rewards: {},      // day -> {text, claimed}
    settings: { theme: 'auto', font: 'readex', motion: 'full', sound: false, remindAt: '21:00', remind: false, ring: true },
    meta: { onboarded: false, createdAt: Date.now(), seen: [], lastOpen: null }
  };
}

let S = load();

function load() {
  const base = defaultState();
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { raw = null; }
  if (raw) {
    const merged = {
      ...base, ...raw,
      profile: { ...base.profile, ...(raw.profile || {}) },
      settings: { ...base.settings, ...(raw.settings || {}) },
      meta: { ...base.meta, ...(raw.meta || {}) },
      log: raw.log || {}, rewards: raw.rewards || {}
    };
    /* الافتراضي القديم كان «ليل»: بنحوّله لتلقائي مرة واحدة، ولو المستخدم اختار ثيم بنفسه بنحترمه */
    if (merged.settings.theme === 'night' && !(raw.meta && raw.meta.themePicked)) merged.settings.theme = 'auto';
    return merged;
  }
  return migrateOld(base) || base;
}

/* ترحيل بيانات النسخة القديمة (nafas_pro_data) بدون فقدان تقدم */
function migrateOld(base) {
  let old = null;
  try { old = JSON.parse(localStorage.getItem(OLD_KEY) || 'null'); } catch (e) { return null; }
  if (!old || !old.onboardingDone) return null;
  const quitAt = old.startDate ? new Date(old.startDate) : new Date(Date.now() - (old.days || 0) * 86400000);
  base.profile = {
    ...base.profile,
    name: old.name || '',
    quitAt: quitAt.toISOString(),
    cigsPerDay: Number(old.cigsPerDay) || 20,
    packPrice: Number(old.pricePerPack) || 45,
    why: 'بدأت الرحلة قبل كده، وكمّلت.'
  };
  const cleanDays = Math.max(0, Number(old.days) || 0);
  for (let i = 0; i < cleanDays; i++) {
    const d = new Date(quitAt.getTime() + i * 86400000);
    base.log[dayKey(d)] = { status: 'clean', cigs: 0, craving: 0, mood: 0, sleep: 0, note: '', breath: 0, tasks: [], migrated: true };
  }
  base.xp = Number(old.points) || cleanDays * 50;
  base.meta.onboarded = true;
  base.meta.migrated = true;
  if (Array.isArray(old.communityPosts)) {
    base.notes = old.communityPosts.slice(0, 40).map(p => ({ ts: new Date(p.date || Date.now()).getTime(), text: p.text || '' })).filter(n => n.text);
  }
  if (Array.isArray(old.emergencyLog)) base.urges = [];
  try { localStorage.setItem(OLD_PREF, localStorage.getItem(OLD_PREF) || '{}'); } catch (e) {}
  return base;
}

let saveT = null;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { console.warn('save failed', e); }
  }, 120);
}
function saveNow() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }

/* ---------- الحسابات ---------- */
const C = {
  dayIndex() {
    if (!S.profile.quitAt) return 1;
    return clamp(dayDiff(S.profile.quitAt, Date.now()) + 1, 1, 9999);
  },
  dayOf(dateStr) {
    if (!S.profile.quitAt) return 1;
    return clamp(dayDiff(S.profile.quitAt, new Date(dateStr + 'T12:00:00').getTime()) + 1, 1, 9999);
  },
  entries() { return Object.entries(S.log).sort((a, b) => a[0] < b[0] ? -1 : 1); },
  cleanCount() { return this.entries().filter(([, v]) => v.status === 'clean').length; },
  smokedCount() { return this.entries().reduce((n, [, v]) => n + (Number(v.cigs) || 0), 0); },
  streak() {
    let n = 0;
    const d = new Date();
    // اسمح لليوم الحالي إنه لسه مش مسجّل من غير ما يقطع السلسلة
    if (!S.log[dayKey(d)]) d.setDate(d.getDate() - 1);
    while (true) {
      const e = S.log[dayKey(d)];
      if (e && e.status === 'clean') { n++; d.setDate(d.getDate() - 1); } else break;
    }
    return n;
  },
  bestStreak() {
    let best = 0, cur = 0, prev = null;
    for (const [k, v] of this.entries()) {
      if (v.status !== 'clean') { cur = 0; prev = k; continue; }
      cur = (prev && dayDiff(prev, new Date(k + 'T12:00:00')) === 1) ? cur + 1 : 1;
      best = Math.max(best, cur); prev = k;
    }
    return Math.max(best, this.streak());
  },
  pricePerCig() { return (S.profile.packPrice || 0) / (S.profile.cigsPerPack || 20); },
  cigsAvoided() { return Math.max(0, this.cleanCount() * S.profile.cigsPerDay - this.smokedCount()); },
  money() { return this.cigsAvoided() * this.pricePerCig(); },
  lifeMinutes() { return this.cigsAvoided() * 11; },
  level() { return Math.floor(this.xp() / 400) + 1; },
  xp() { return S.xp; },
  xpInLevel() { return this.xp() % 400; },
  today() { return S.log[dayKey()] || null; },
  breathMinutes() { return S.sessions.reduce((n, s) => n + (s.sec || 0) / 60, 0); },
  healthProgress() {
    const mins = (Date.now() - new Date(S.profile.quitAt || Date.now()).getTime()) / 60000;
    const reached = DATA.HEALTH.filter(h => mins >= h.min);
    return { mins, reached, next: DATA.HEALTH.find(h => mins < h.min) || null };
  },
  phaseOf(day) { return DATA.PHASES.find(p => day >= p.from && day <= p.to) || DATA.PHASES[DATA.PHASES.length - 1]; },
  nextMilestone() {
    const d = this.dayIndex();
    return DATA.MILESTONES.find(m => m.day > d) || null;
  },
  tasksForToday() {
    const seed = Math.floor(Date.now() / 86400000);
    const pick = [];
    for (let i = 0; i < 3; i++) pick.push(DATA.TASKS[(seed * 7 + i * 11) % DATA.TASKS.length]);
    return pick;
  },
  addXP(n, why) {
    S.xp += n;
    if (why) toast(`+${n} نقطة · ${why}`, 'sparkles');
    save(); checkBadges();
  }
};

/* ---------- شارات ---------- */
function badgeMet(b) {
  switch (b.type) {
    case 'days': return C.bestStreak() >= b.v;
    case 'money': return C.money() >= b.v;
    case 'sessions': return S.sessions.length >= b.v;
    case 'urges': return S.urges.length >= b.v;
    case 'logs': return Object.keys(S.log).length >= b.v;
    case 'cleanMonth': return C.streak() >= 30;
  }
  return false;
}
function checkBadges() {
  let fresh = [];
  DATA.BADGES.forEach(b => {
    if (!S.medals.includes(b.id) && badgeMet(b)) { S.medals.push(b.id); fresh.push(b); }
  });
  if (fresh.length) { saveNow(); fresh.forEach(b => toast(`شارة جديدة: ${b.name}`, 'medal')); }
  return fresh;
}

/* ---------- توست ---------- */
function toast(msg, ic = 'check') {
  const box = $('#toasts');
  if (!box) return;
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = `${icon(ic)}<span>${esc(msg)}</span>`;
  box.appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 400); }, 3200);
}

/* ---------- الشيت ---------- */
function openSheet(html, onMount) {
  const bg = $('#sheetBg'), sh = $('#sheet');
  sh.innerHTML = `<div class="handle"></div><button class="close" data-act="closeSheet" aria-label="إغلاق">${icon('x')}</button>${html}`;
  bg.classList.add('open'); sh.classList.add('open');
  document.body.style.overflow = 'hidden';
  if (onMount) onMount(sh);
}
function closeSheet() {
  $('#sheetBg').classList.remove('open'); $('#sheet').classList.remove('open');
  document.body.style.overflow = '';
}

/* ---------- الثيم والخط ---------- */
const THEMES = [
  { id: 'auto', name: 'تلقائي', bg: 'linear-gradient(135deg,#FFF8F3 50%,#070810 50%)', a: '#D9542B', b: '#8B7BFF' },
  { id: 'night', name: 'ليل', bg: '#070810', a: '#8B7BFF', b: '#37E5C9' },
  { id: 'sea', name: 'محيط', bg: '#03141A', a: '#2DD4BF', b: '#5AA9FF' },
  { id: 'ink', name: 'حبر', bg: '#0A0A0B', a: '#FFFFFF', b: '#B4B4C0' },
  { id: 'dawn', name: 'فجر', bg: '#FFF8F3', a: '#D9542B', b: '#0E8F7E' },
  { id: 'sand', name: 'رمال', bg: '#FAF5EA', a: '#A85E12', b: '#0F766E' }
];
const FONTS = [
  { id: 'readex', name: 'Readex Pro', css: null },
  { id: 'plex', name: 'IBM Plex Sans Arabic', css: 'IBM+Plex+Sans+Arabic:wght@400;600;700' },
  { id: 'cairo', name: 'Cairo', css: 'Cairo:wght@400;600;800' },
  { id: 'almarai', name: 'Almarai', css: 'Almarai:wght@400;700;800' },
  { id: 'kufi', name: 'Noto Kufi Arabic', css: 'Noto+Kufi+Arabic:wght@400;600;800' },
  { id: 'system', name: 'خط الجهاز', css: null }
];
const loadedFonts = new Set(['readex']);
function loadFont(id) {
  if (loadedFonts.has(id)) return;
  const f = FONTS.find(x => x.id === id);
  if (!f || !f.css) { loadedFonts.add(id); return; }
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = `https://fonts.googleapis.com/css2?family=${f.css}&display=swap`;
  document.head.appendChild(l);
  loadedFonts.add(id);
}
/* الثيم التلقائي: نهار 06:00–18:00، ليل 18:00–06:00 */
const DAY_START = 6, DAY_END = 18, AUTO_DAY = 'dawn', AUTO_NIGHT = 'night';
function nfThemeAt(hour) { return (hour >= DAY_START && hour < DAY_END) ? AUTO_DAY : AUTO_NIGHT; }
window.nfThemeAt = nfThemeAt;
function resolvedTheme() {
  const pref = S.settings.theme;
  if (pref && pref !== 'auto' && THEMES.some(t => t.id === pref)) return pref;
  return nfThemeAt(new Date().getHours());
}
function applyLook() {
  const th = resolvedTheme();
  document.documentElement.dataset.theme = th;
  document.documentElement.dataset.font = S.settings.font;
  document.documentElement.dataset.motion = S.settings.motion;
  const meta = $('meta[name=theme-color]');
  const info = THEMES.find(t => t.id === th);
  if (meta) meta.setAttribute('content', (info && info.bg.charAt(0) === '#') ? info.bg : '#070810');
  loadFont(S.settings.font);
}
/* يتابع الساعة: تحميل، رجوع للتاب، وكل دقيقة */
function watchAutoTheme() {
  const tick = () => {
    if (S.settings.theme !== 'auto') return;
    const th = resolvedTheme();
    if (document.documentElement.dataset.theme !== th) applyLook();
  };
  setInterval(tick, 60000);
  addEventListener('focus', tick);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
}

/* ---------- الراوتر ---------- */
const VIEWS = {};
let currentView = 'home';

function go(view, opts = {}) {
  currentView = view;
  location.hash = '#/' + view + (opts.q ? '?' + opts.q : '');
  render();
  window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}
function render() {
  const host = $('#view');
  const paint = () => {
    host.innerHTML = `<div class="view">${(VIEWS[currentView] || VIEWS.home)()}</div>`;
    $$('.dock button').forEach(b => b.classList.toggle('on', b.dataset.nav === currentView));
    observeReveals();
    if (currentView === 'breath') Timer.mount();
    if (currentView === 'home') { animateHome(); Motion.rot(); }
    if (currentView === 'health') animateGauges();
    Motion.hop();
  };
  paint();
}

function observeReveals() {
  const items = $$('.reveal');
  if (!('IntersectionObserver' in window) || S.settings.motion === 'low') { items.forEach(i => i.classList.add('in')); return; }
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    const el = e.target, i = Number(el.dataset.i || 0);
    el.style.transitionDelay = Math.min(i * 40, 400) + 'ms';
    el.classList.add('in'); io.unobserve(el);
    setTimeout(() => { el.style.transitionDelay = ''; }, 1000 + Math.min(i * 40, 400));
  }), { rootMargin: '0px 0px -8% 0px' });
  items.forEach((el, i) => { el.dataset.i = i % 12; io.observe(el); });
}

/* ---------- الحركة (أقل من 60 سطر) ---------- */
const Motion = {
  hop() {
    clearInterval(this._h);
    if (S.settings.motion === 'low') return;
    const cards = $$('.hop');
    if (!cards.length) return;
    this._h = setInterval(() => {
      if (document.hidden) return;
      const c = cards[Math.floor(Math.random() * cards.length)];
      if (!c) return;
      const r = c.getBoundingClientRect();
      if (r.bottom < 40 || r.top > innerHeight - 40) return;
      cards.forEach(x => x.classList.remove('lit'));
      c.classList.add('lit');
    }, 1200);
  },
  rot() {
    clearInterval(this._r);
    const el = $('#rotLine'); if (!el) return;
    let i = Math.floor(Date.now() / 864e5) % DATA.LINES.length;
    this._r = setInterval(() => {
      if (document.hidden || !el.isConnected) return;
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) return;
      el.classList.add('swap');
      setTimeout(() => { i = (i + 1) % DATA.LINES.length; el.textContent = DATA.LINES[i]; el.classList.remove('swap'); }, 250);
    }, 4500);
  },
  progress() {
    const bar = $('#scrollbar'); if (!bar) return;
    let q = false;
    addEventListener('scroll', () => {
      if (q) return; q = true;
      requestAnimationFrame(() => {
        const h = document.documentElement.scrollHeight - innerHeight;
        bar.style.transform = 'scaleX(' + (h > 0 ? Math.min(1, scrollY / h) : 0) + ')';
        q = false;
      });
    }, { passive: true });
  },
  zoom() {
    if (S.settings.motion === 'low' || sessionStorage.getItem('nfZoom')) return;
    const v = $('#view'); if (!v) return;
    v.classList.add('zoom-in'); sessionStorage.setItem('nfZoom', '1');
    setTimeout(() => v.classList.remove('zoom-in'), 700);
  }
};
function animateHome() {
  const ring = $('#dayArc');
  if (ring) requestAnimationFrame(() => { ring.style.strokeDashoffset = ring.dataset.off || 0; });
}
function animateGauges() {
  requestAnimationFrame(() => $$('.gauge .fill').forEach(f => { f.style.width = f.dataset.w + '%'; }));
  requestAnimationFrame(() => $$('.bar-mini i').forEach(f => { f.style.width = f.dataset.w + '%'; }));
}

/* ---------- الأونبوردينج ---------- */
const OB = {
  step: 0,
  data: {},
  steps: [
    { key: 'name', type: 'text', q: 'نبدأ بإسمك', hint: 'الاسم اللي تحب نناديك بيه.', ph: 'اكتب اسمك', label: 'الاسم' },
    { key: 'cigsPerDay', type: 'number', q: 'كم سيجارة في اليوم؟', hint: 'لو مش متأكد، خد رقم تقريبي.', ph: '20', label: 'سجائر/يوم', min: 1 },
    { key: 'packPrice', type: 'number', q: 'سعر العلبة كام؟', hint: 'بالجنيه المصري. بنحسب بيه الفلوس اللي بتوفرها.', ph: '45', label: 'سعر العلبة', min: 1 },
    { key: 'cigsPerPack', type: 'number', q: 'وكام سيجارة في العلبة؟', hint: 'غالباً 20.', ph: '20', label: 'سيجارة/علبة', min: 1 },
    { key: 'yearsSmoked', type: 'number', q: 'بقالك كام سنة بتدخن؟', hint: 'رقم تقريبي يكفي. بيساعدنا نفهم نقطة البداية.', ph: '5', label: 'سنوات', min: 0 },
    { key: 'quitAt', type: 'datetime', q: 'إمتى بدأت/هتبدأ؟', hint: 'اختار لحظة البداية. لو بدأت خلاص، اختار وقتها.', label: 'لحظة البداية' },
    { key: 'why', type: 'textarea', q: 'ليه بتبطل؟', hint: 'اكتب سببك بكلامك. هنفكّرك بيه في الأيام الصعبة.', ph: 'مثال: نفسي أطلع السلالم من غير ما أتعب، وأوفر فلوس لحاجة مهمة.', label: 'سببك' },
    { key: 'hardestTime', type: 'select', q: 'أصعب وقت في يومك؟', hint: 'هنجهّز لك تنبيه وتمرين قبل الوقت ده.', label: 'الوقت الصعب', opts: [['morning', 'الصبح بعد ما أصحى'], ['aftermeal', 'بعد الأكل'], ['coffee', 'مع القهوة'], ['work', 'وقت الشغل والضغط'], ['night', 'بالليل قبل النوم'], ['friends', 'مع الأصحاب']] }
  ],
  start() {
    this.step = 0; this.data = { quitAt: new Date().toISOString().slice(0, 16) };
    $('#onboard').classList.add('open');
    this.paint();
  },
  paint() {
    const st = this.steps[this.step];
    const dots = this.steps.map((_, i) => `<i class="${i <= this.step ? 'on' : ''}"></i>`).join('');
    let field = '';
    if (st.type === 'text' || st.type === 'number') {
      field = `<input id="obIn" type="${st.type === 'number' ? 'number' : 'text'}" inputmode="${st.type === 'number' ? 'numeric' : 'text'}" placeholder="${st.ph || ''}" value="${esc(this.data[st.key] || '')}" ${st.min != null ? `min="${st.min}"` : ''}>`;
    } else if (st.type === 'textarea') {
      field = `<textarea id="obIn" placeholder="${st.ph || ''}">${esc(this.data[st.key] || '')}</textarea>`;
    } else if (st.type === 'datetime') {
      field = `<input id="obIn" type="datetime-local" value="${esc(this.data.quitAt || '')}">`;
    } else if (st.type === 'select') {
      field = `<div class="grid" style="gap:8px">${st.opts.map(([v, t]) => `<button class="font-opt ${this.data[st.key] === v ? 'on' : ''}" data-obpick="${v}">${t}${this.data[st.key] === v ? icon('check') : ''}</button>`).join('')}</div>`;
    }
    $('#obWrap').innerHTML = `
      <div class="stepdots">${dots}</div>
      <div class="big-q">${st.q}</div>
      <div class="hint">${st.hint}</div>
      ${field}
      <div class="nav">
        ${this.step > 0 ? `<button class="btn ghost" data-ob="back">${icon('arrow-right')} رجوع</button>` : ''}
        <button class="btn primary" data-ob="next">${this.step === this.steps.length - 1 ? 'يلا نبدأ' : 'التالي'} ${icon('arrow-left')}</button>
      </div>
      <p class="tiny muted center mt2">${this.step + 1} من ${this.steps.length} · بياناتك بتتحفظ على جهازك بس</p>`;
    const inp = $('#obIn');
    if (inp) { setTimeout(() => inp.focus({ preventScroll: true }), 120); inp.addEventListener('keydown', e => { if (e.key === 'Enter' && st.type !== 'textarea') { e.preventDefault(); this.next(); } }); }
  },
  collect() {
    const st = this.steps[this.step];
    const inp = $('#obIn');
    if (inp) this.data[st.key] = inp.value.trim();
  },
  next() {
    this.collect();
    const st = this.steps[this.step];
    if (st.type === 'text' && !this.data[st.key]) { toast('اكتب اسمك الأول', 'alert'); return; }
    if (st.type === 'number' && !(Number(this.data[st.key]) >= 0)) { toast('اكتب رقم صحيح', 'alert'); return; }
    if (st.type === 'select' && !this.data[st.key]) { toast('اختار وقت', 'alert'); return; }
    if (this.step < this.steps.length - 1) { this.step++; this.paint(); }
    else this.finish();
  },
  finish() {
    const d = this.data;
    S.profile = {
      ...S.profile,
      name: d.name || '',
      cigsPerDay: Number(d.cigsPerDay) || 20,
      packPrice: Number(d.packPrice) || 45,
      cigsPerPack: Number(d.cigsPerPack) || 20,
      yearsSmoked: Number(d.yearsSmoked) || 0,
      why: d.why || '',
      hardestTime: d.hardestTime || '',
      quitAt: new Date(d.quitAt || Date.now()).toISOString(),
      goal: 100
    };
    S.meta.onboarded = true;
    saveNow();
    $('#onboard').classList.remove('open');
    toast('رحلتك بدأت. يوم 1', 'sparkles');
    go('home');
    setTimeout(() => celebrate('بداية الرحلة', 'النهارده يوم 1 من 100. أهم خطوة خلصت: إنك قررت.', 'sparkles'), 500);
  }
};

/* ---------- الرئيسية ---------- */
function patchCheckin() {
  const el = document.getElementById('checkinCard');
  if (!el) { render(); return; }
  const tmp = document.createElement('div');
  tmp.innerHTML = checkinCard().trim();
  const node = tmp.firstElementChild;
  if (node) el.replaceWith(node);
}
function checkinCard() {
  const t = S.log[dayKey()];
    return t ? `
    <div class="card reveal mt2" id="checkinCard" style="border-color:color-mix(in srgb,var(--good) 32%,var(--line))">
      <h3>${icon(t.status === 'clean' ? 'check' : 'refresh')} سجلت النهارده</h3>
      <p class="body">${t.status === 'clean' ? 'يوم نضيف. جسمك شكرك.' : `تسجيل صريح: ${t.cigs} سيجارة. المهم إنك رجعت وسجلت.`} ${t.note ? '· ' + esc(t.note) : ''}</p>
      <div class="row mt">
        <button class="btn sm" data-act="openCheckin">${icon('pencil')} تعديل التسجيل</button>
        <button class="btn sm ghost" data-act="openUrge">${icon('wave')} عندي رغبة دلوقتي</button>
      </div>
    </div>` : `
    <div class="card checkin reveal mt2" id="checkinCard">
      <div class="row between">
        <h3 style="margin:0">${icon('check')} تسجيل اليوم</h3>
        <span class="pill">${C.streak()} يوم متصل</span>
      </div>
      <p class="q">دخنت النهارده؟</p>
      <div class="seg">
        <button data-act="quickClean">${icon('check')} لأ، يوم نضيف</button>
        <button data-act="quickSlip">${icon('x')} أيوه</button>
      </div>
      <p class="tiny muted mt">دقيقة واحدة في اليوم هي الفرق بين نظام وحلم.</p>
    </div>`;
  }

VIEWS.home = function () {
  const d = C.dayIndex();
  const t = C.today();
  const ph = C.phaseOf(d);
  const nm = C.nextMilestone();
  const hp = C.healthProgress();
  const pct = clamp((d - 1) / 99, 0, 1);
  const circ = 2 * Math.PI * 46;
  const tasks = C.tasksForToday();
  const doneTasks = (t && t.tasks) || [];
  const line = DATA.LINES[Math.floor(Date.now() / 864e5) % DATA.LINES.length];
  const level = C.level();
  const xpIn = C.xpInLevel();

  return `
  <section class="hero">
    <div class="greet">
      <p class="eyebrow">${prettyDate(new Date())}</p>
      <h1>${S.profile.name ? 'أهلاً ' + esc(S.profile.name) : 'أهلاً بيك'}${t ? '' : ' · لسه مسجلتش النهارده'}</h1>
      <p>${ph.name} · ${esc(ph.line)}</p>
    </div>
    <div class="day-ring">
      <svg viewBox="0 0 100 100">
        <defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="var(--accent)"/><stop offset="1" stop-color="var(--accent-2)"/>
        </linearGradient></defs>
        <circle class="trk" cx="50" cy="50" r="46"/>
        <circle class="val" id="dayArc" cx="50" cy="50" r="46"
          stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${circ.toFixed(1)}" data-off="${(circ * (1 - pct)).toFixed(1)}"/>
      </svg>
      <div class="center">
        <div class="day-num">${d}</div>
        <div class="day-cap">يوم من 100</div>
      </div>
    </div>
    <div class="chips mt">
      <span class="pill acc">${icon('flame')} سلسلة ${C.streak()} يوم</span>
      <span class="pill">${icon('star')} مستوى ${level}</span>
      <span class="pill warm">${icon('wallet')} ${num(C.money())} ج.م</span>
    </div>
    <p class="rot center small muted mt" id="rotLine">${esc(line)}</p>
  </section>

  ${checkinCard()}

  <div class="grid g4 mt2">
    <div class="stat hop reveal"><div class="ic">${icon('calendar')}</div><div class="v">${C.cleanCount()}</div><div class="k">يوم نضيف</div></div>
    <div class="stat hop reveal"><div class="ic">${icon('ban')}</div><div class="v">${num(C.cigsAvoided())}</div><div class="k">سيجارة تجنبتها</div></div>
    <div class="stat hop reveal"><div class="ic">${icon('wallet')}</div><div class="v">${num(C.money())}<small>ج.م</small></div><div class="k">فلوس موفرة</div></div>
    <div class="stat hop reveal"><div class="ic">${icon('clock')}</div><div class="v">${num(C.lifeMinutes() / 60)}<small>ساعة</small></div><div class="k">وقت استعدته</div></div>
  </div>

  <div class="sec-head"><h2>${icon('list')} مهام <span class="kw">النهارده</span></h2><span class="pill">${doneTasks.length}/3</span></div>
  <div class="card reveal">
    ${tasks.map(tk => `
      <label class="row between" style="padding:10px 0;border-bottom:1px dashed var(--line);cursor:pointer">
        <span class="row" style="gap:10px"><span class="ic" style="width:32px;height:32px;border-radius:10px;display:grid;place-items:center;background:var(--surface-2);color:var(--accent)">${icon(tk.icon)}</span> ${esc(tk.text)}</span>
        <input type="checkbox" data-task="${tk.id}" ${doneTasks.includes(tk.id) ? 'checked' : ''} style="width:22px;height:22px;accent-color:var(--accent)">
      </label>`).join('')}
    <p class="tiny muted mt">كل مهمة تكملها = +10 نقاط.</p>
  </div>

  ${nm ? `
  <div class="sec-head"><h2>${icon('gift')} المحطة الجاية</h2><span class="link" data-act="goRewards">كل الجوائز ${icon('arrow-left')}</span></div>
  <div class="card reveal">
    <div class="row between">
      <h3>${icon(nm.icon)} ${nm.name}</h3>
      <span class="pill warm">باقي ${nm.day - d} يوم</span>
    </div>
    <div class="bar-mini mt"><i data-w="${Math.round((d / nm.day) * 100)}"></i></div>
    <p class="body mt">جائزتك: ${esc((S.rewards[nm.day] && S.rewards[nm.day].text) || nm.reward)}</p>
  </div>` : ''}

  <div class="sec-head"><h2>${icon('heart')} جسمك <span class="kw">دلوقتي</span></h2><span class="link" data-act="goHealth">التفاصيل ${icon('arrow-left')}</span></div>
  <div class="card reveal">
    <h3>${icon(hp.next ? hp.next.icon : 'shield')} ${hp.next ? esc(hp.next.title) : 'كل المراحل'}</h3>
    <p class="body">${hp.next ? esc(hp.next.body) : 'وصلت لكل المراحل الصحية المسجلة. استمر.'}</p>
    <div class="row mt">
      <span class="pill acc">${hp.reached.length}/${DATA.HEALTH.length} مرحلة</span>
      <span class="pill">${num(C.breathMinutes())} دقيقة تنفس</span>
    </div>
  </div>

  <div class="card reveal mt2" style="background:linear-gradient(160deg,color-mix(in srgb,var(--accent) 14%,var(--surface)),var(--surface))">
    <p style="font-size:1.02rem;font-weight:600;line-height:1.7">"${esc(line)}"</p>
    <p class="tiny muted mt">${S.profile.why ? 'سببك: ' + esc(S.profile.why) : 'اكتب سببك من الإعدادات'}</p>
  </div>

  <div class="grid g2 mt2">
    <button class="card tap reveal" data-act="goBreath" style="text-align:start">
      <h3>${icon('wind')} اتنفس دلوقتي</h3>
      <p class="body">جلسة موجهة بمؤقت كبير. 4-7-8، صندوقي، متماسك.</p>
    </button>
    <button class="card tap reveal" data-act="openUrge" style="text-align:start">
      <h3>${icon('wave')} موجة رغبة</h3>
      <p class="body">3 دقايق تعدّي بيهم الموجة من غير سيجارة.</p>
    </button>
  </div>

  <div class="card reveal mt2" style="padding:14px 16px">
    <div class="row between">
      <span class="small muted">مستوى ${level} · ${xpIn}/400</span>
      <span class="small" style="color:var(--accent-2)">${C.xp()} نقطة</span>
    </div>
    <div class="bar-mini mt"><i data-w="${Math.round((xpIn / 400) * 100)}"></i></div>
  </div>`;
};

/* ---------- تسجيل اليوم (شيت) ---------- */
function openCheckin() {
  const k = dayKey();
  const cur = S.log[k] || { status: 'clean', cigs: 0, craving: 0, mood: 0, sleep: 0, note: '', tasks: [] };
  openSheet(`
    <h3>${icon('check')} تسجيل ${prettyDate(new Date())}</h3>
    <p class="small muted">سجّل بصراحة. الرقم اللي مش حقيقي مش هيساعدك.</p>
    <div class="divider"></div>
    <p class="small" style="font-weight:700;margin-bottom:8px">دخنت النهارده؟</p>
    <div class="seg" id="ckSeg">
      <button data-ck="clean" class="${cur.status === 'clean' ? 'on-good' : ''}">${icon('check')} يوم نضيف</button>
      <button data-ck="slip" class="${cur.status === 'slip' ? 'on-bad' : ''}">${icon('x')} أيوه</button>
    </div>
    <div id="ckCigs" class="${cur.status === 'slip' ? '' : 'hide'} field">
      <label>كام سيجارة؟</label>
      <input type="number" id="ckCigsIn" min="1" value="${cur.cigs || 1}" inputmode="numeric">
    </div>
    <div class="field"><label>شدة الرغبة النهارده (1 = خفيفة، 5 = شديدة)</label>
      <div class="scale" id="ckCraving">${[1, 2, 3, 4, 5].map(n => `<button data-v="${n}" class="${cur.craving === n ? 'on' : ''}">${n}</button>`).join('')}</div>
    </div>
    <div class="field"><label>مزاجك (1 = سيء، 5 = ممتاز)</label>
      <div class="scale" id="ckMood">${[1, 2, 3, 4, 5].map(n => `<button data-v="${n}" class="${cur.mood === n ? 'on' : ''}">${n}</button>`).join('')}</div>
    </div>
    <div class="field"><label>نومك (ساعات)</label><input type="number" id="ckSleep" min="0" max="14" step="0.5" value="${cur.sleep || ''}" inputmode="decimal"></div>
    <div class="field"><label>ملاحظة (اختياري)</label><textarea id="ckNote" placeholder="إيه اللي حصل النهارده؟ إيه اللي ساعدك؟">${esc(cur.note || '')}</textarea></div>
    <button class="btn primary block mt2" data-act="saveCheckin">${icon('check')} احفظ التسجيل</button>
  `, sh => {
    let status = cur.status;
    $$('[data-ck]', sh).forEach(b => b.onclick = () => {
      status = b.dataset.ck;
      $$('[data-ck]', sh).forEach(x => x.className = '');
      b.className = status === 'clean' ? 'on-good' : 'on-bad';
      $('#ckCigs', sh).classList.toggle('hide', status !== 'slip');
    });
    sh.dataset.status = status;
    sh.addEventListener('click', e => {
      const b = e.target.closest('.scale button');
      if (b) { $$('button', b.parentElement).forEach(x => x.classList.remove('on')); b.classList.add('on'); }
    });
    const seg = $('#ckSeg', sh);
    seg.addEventListener('click', () => { sh.dataset.status = status; });
  });
}

function saveCheckin() {
  const sh = $('#sheet');
  const status = sh.dataset.status || 'clean';
  const cigs = Number($('#ckCigsIn', sh)?.value || 0);
  const craving = Number($('.scale#ckCraving .on', sh)?.dataset.v || 0);
  const mood = Number($('.scale#ckMood .on', sh)?.dataset.v || 0);
  const sleep = Number($('#ckSleep', sh)?.value || 0);
  const note = $('#ckNote', sh)?.value.trim() || '';
  const k = dayKey();
  const prev = S.log[k];
  S.log[k] = { status, cigs: status === 'slip' ? Math.max(1, cigs) : 0, craving, mood, sleep, note, tasks: (prev && prev.tasks) || [], breath: (prev && prev.breath) || 0, ts: Date.now() };
  if (!prev) C.addXP(10, 'تسجيل يوم');
  saveNow();
  closeSheet();
  toast(status === 'clean' ? 'يوم نضيف اتسجل' : 'التسجيل اتحفظ. بكرة يوم جديد', status === 'clean' ? 'check' : 'refresh');
  checkBadges();
  maybeCelebrate();
  render();
}

/* ---------- الرحلة ---------- */
VIEWS.journey = function () {
  const d = C.dayIndex();
  const blocks = DATA.PHASES.map(p => {
    const days = [];
    for (let i = p.from; i <= p.to; i++) {
      const date = new Date(new Date(S.profile.quitAt || Date.now()).getTime() + (i - 1) * 86400000);
      const k = dayKey(date);
      const e = S.log[k];
      const isToday = k === dayKey();
      const future = date.getTime() > Date.now() && !isToday;
      const mile = DATA.MILESTONES.find(m => m.day === i);
      let cls = 'day';
      if (e && e.status === 'clean') cls += ' done';
      else if (e && e.status === 'slip') cls += ' slip';
      else if (future) cls += ' miss';
      if (isToday) cls += ' today';
      if (mile) cls += ' mile';
      days.push(`<button class="${cls}" data-act="dayInfo" data-day="${i}" title="يوم ${i}">${i}</button>`);
    }
    const reachedDays = Math.max(0, Math.min(d, p.to) - p.from + 1);
    return `
    <div class="phase-block reveal">
      <div class="phase-head">
        <div class="ic">${icon(p.icon)}</div>
        <div><h3>${p.name}</h3><div class="rng">يوم ${p.from} – ${p.to}</div></div>
        <div class="bar">${reachedDays}/${p.to - p.from + 1}</div>
      </div>
      <p class="phase-line">${p.line}</p>
      <div class="days">${days.join('')}</div>
    </div>`;
  }).join('');

  return `
  <div class="sec-head" style="margin-top:8px"><h2>${icon('route')} رحلتك · 100 يوم</h2><span class="pill acc">يوم ${d}</span></div>
  <div class="card reveal" style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
    <div><div class="small muted">أطول سلسلة</div><div style="font-size:1.4rem;font-weight:800;font-family:var(--f-num)">${C.bestStreak()} <small class="small muted">يوم</small></div></div>
    <div><div class="small muted">أيام نضيفة</div><div style="font-size:1.4rem;font-weight:800;font-family:var(--f-num)">${C.cleanCount()} <small class="small muted">من ${Object.keys(S.log).length}</small></div></div>
  </div>
  <div class="journey">${blocks}</div>
  <div class="card reveal">
    <h3>${icon('info')} إزاي بتُحسب الأيام</h3>
    <p class="body">كل يوم بتسجله بياخد لون. الأيام النضيفة خضرا، الانتكاسات حمرا، والأيام اللي جاية رمادية. لو فاتك يوم من غير تسجيل، مش بيتحسب نضيف ومش بيقطع سلسلتك — بس الأحسن تسجل كل يوم.</p>
  </div>`;
};

function dayInfo(day) {
  const date = new Date(new Date(S.profile.quitAt || Date.now()).getTime() + (day - 1) * 86400000);
  const e = S.log[dayKey(date)];
  const ph = C.phaseOf(day);
  const mile = DATA.MILESTONES.find(m => m.day === day);
  const note = DATA.DAY_NOTES[day];
  openSheet(`
    <div class="row" style="gap:12px">
      <div class="stat" style="flex:none;padding:10px 16px"><div class="v" style="font-size:1.5rem">${day}</div><div class="k">يوم</div></div>
      <div><h3 style="margin:0">${prettyDate(date)}</h3><p class="small muted">${ph.name} · يوم ${day} من 100</p></div>
    </div>
    ${mile ? `<div class="card mt" style="border-color:color-mix(in srgb,var(--warm) 40%,transparent)"><h3>${icon(mile.icon)} ${mile.name}</h3><p class="body">محطة جائزة. ${esc((S.rewards[day] && S.rewards[day].text) || mile.reward)}</p></div>` : ''}
    ${note ? `<p class="mt" style="line-height:1.8">${esc(note)}</p>` : ''}
    <div class="divider"></div>
    ${e ? `
      <div class="kv"><span>الحالة</span><b style="color:${e.status === 'clean' ? 'var(--good)' : 'var(--danger)'}">${e.status === 'clean' ? 'يوم نضيف' : e.cigs + ' سيجارة'}</b></div>
      ${e.craving ? `<div class="kv"><span>شدة الرغبة</span><b>${e.craving}/5</b></div>` : ''}
      ${e.mood ? `<div class="kv"><span>المزاج</span><b>${e.mood}/5</b></div>` : ''}
      ${e.sleep ? `<div class="kv"><span>النوم</span><b>${e.sleep} ساعة</b></div>` : ''}
      ${e.note ? `<p class="mt small" style="color:var(--muted)">"${esc(e.note)}"</p>` : ''}
    ` : `<p class="muted small">مفيش تسجيل لليوم ده.</p>`}
  `);
}

/* ---------- الصحة ---------- */
VIEWS.health = function () {
  const hp = C.healthProgress();
  const days = C.dayIndex();
  const gauges = [
    { k: 'الأهداب وتنظيف الرئة', w: clamp((days / 270) * 100, 0, 100) },
    { k: 'الدورة الدموية', w: clamp((days / 84) * 100, 0, 100) },
    { k: 'وظائف الرئة', w: clamp((days / 365) * 100, 0, 100) },
    { k: 'تراجع خطر القلب', w: clamp((days / 365) * 100, 0, 100) }
  ];
  const now = hp.mins;
  const items = DATA.HEALTH.map(h => {
    const reached = now >= h.min;
    const isNext = hp.next && hp.next.min === h.min;
    return `<div class="tl-item ${reached ? 'reached' : ''} ${isNext ? 'now' : ''}">
      <h4>${icon(h.icon)} ${h.title} ${reached ? `<span class="pill acc">تم</span>` : isNext ? `<span class="pill warm">الجاية</span>` : ''}</h4>
      <p>${h.body}</p>
    </div>`;
  }).join('');

  return `
  <div class="sec-head" style="margin-top:8px"><h2>${icon('heart')} جسمك من أول دقيقة</h2></div>
  <div class="card reveal health-hero">
    <div class="day-ring" style="width:132px">
      <svg viewBox="0 0 100 100">
        <circle class="trk" cx="50" cy="50" r="46"/>
        <circle class="val" cx="50" cy="50" r="46" stroke-dasharray="289" stroke-dashoffset="${(289 * (1 - hp.reached.length / DATA.HEALTH.length)).toFixed(0)}"/>
      </svg>
      <div class="center"><div class="day-num" style="font-size:2rem">${hp.reached.length}</div><div class="day-cap">مرحلة</div></div>
    </div>
    <div>
      <h3 style="margin-bottom:4px">${hp.next ? 'الجاية: ' + esc(hp.next.title) : 'وصلت لكل المراحل'}</h3>
      <p class="body">${hp.next ? esc(hp.next.body) : 'جسمك رجع لمستوى قريب من غير المدخن في المؤشرات الأساسية.'}</p>
      <p class="tiny muted mt">الجدول مبني على مراحل التعافي المنشورة من CDC وNHS.</p>
    </div>
  </div>

  <div class="grid g2 mt2">
    <div class="stat hop reveal"><div class="ic">${icon('ban')}</div><div class="v">${num(C.cigsAvoided())}</div><div class="k">سيجارة تجنبتها</div></div>
    <div class="stat hop reveal"><div class="ic">${icon('heart')}</div><div class="v">${num(C.cigsAvoided() * 120)}</div><div class="k">نبضة قلب اتراحت</div></div>
    <div class="stat hop reveal"><div class="ic">${icon('clock')}</div><div class="v">${num(C.lifeMinutes() / 60)}<small>ساعة</small></div><div class="k">وقت استعدته</div></div>
    <div class="stat hop reveal"><div class="ic">${icon('wallet')}</div><div class="v">${num(C.money())}<small>ج.م</small></div><div class="k">فلوس موفرة</div></div>
  </div>

  <div class="sec-head"><h2>${icon('activity')} مؤشرات تقديرية</h2></div>
  <div class="card reveal">
    <div class="gauges">
      ${gauges.map(g => `<div class="gauge"><span class="k">${g.k}</span><span class="v">${Math.round(g.w)}%</span><div class="track"><div class="fill" data-w="${g.w.toFixed(0)}"></div></div></div>`).join('')}
    </div>
    <p class="tiny muted mt">النسب دي تقدير تقريبي على خط الزمن المعروف للتعافي، مش قياس طبي.</p>
  </div>

  <div class="sec-head"><h2>${icon('clock')} خط الزمن</h2></div>
  <div class="tl">${items}</div>

  <div class="sec-head"><h2>${icon('info')} المصادر</h2></div>
  <div class="card reveal src">
    ${DATA.SOURCES.map(s => `<p class="small" style="margin-bottom:6px"><a href="${s.u}" target="_blank" rel="noopener">${esc(s.n)}</a></p>`).join('')}
    <p class="tiny muted mt">المعلومات دي تعليمية ومش بديل عن استشارة طبيب. لو عندك أعراض حادة، كلّم دكتور.</p>
  </div>`;
};

/* ---------- المكتبة ---------- */
let libTab = 'tips';
const LIB_TABS = [['tips', 'نصائح', 'bulb'], ['ex', 'تمارين', 'run'], ['wd', 'الانسحاب', 'brain'], ['myth', 'أخطاء شائعة', 'alert'], ['faq', 'أسئلة', 'info']];

VIEWS.library = function () {
  let body = '';
  if (libTab === 'tips') {
    body = DATA.TIPS.map(g => `
      <div class="sec-head" style="margin:18px 0 10px"><h2 style="font-size:1rem">${icon(g.icon)} ${g.cat}</h2></div>
      ${g.items.map(t => `<div class="tip"><h4>${esc(t.t)}</h4><p>${esc(t.b)}</p></div>`).join('')}
    `).join('');
  } else if (libTab === 'ex') {
    body = DATA.EXERCISES.map(x => `
      <details class="acc">
        <summary>${icon(x.icon)} ${x.name} <span class="pill" style="margin-inline-start:auto">${x.minutes} د</span></summary>
        <div class="in"><p style="margin-bottom:8px">${x.desc}</p><ol style="padding-inline-start:18px">${x.steps.map(s => `<li style="margin-bottom:4px">${esc(s)}</li>`).join('')}</ol></div>
      </details>`).join('');
  } else if (libTab === 'wd') {
    body = `<p class="small muted mb">أعراض الانسحاب مزعجة لكنها مؤقتة وعلامة إن جسمك بيتعافى.</p>` +
      DATA.WITHDRAWAL.map(w => `
      <details class="acc">
        <summary>${icon('alert')} ${w.name}</summary>
        <div class="in">
          <div class="kv"><span>أشد فترة</span><b>${w.peak}</b></div>
          <div class="kv"><span>بتخف خلال</span><b>${w.span}</b></div>
          <p class="mt"><strong>إيه اللي يساعد:</strong> ${w.tip}</p>
        </div>
      </details>`).join('');
  } else if (libTab === 'myth') {
    body = DATA.MYTHS.map(m => `
      <div class="card" style="margin-bottom:10px;padding:14px 16px">
        <h3 style="font-size:.9rem;color:var(--danger)">${icon('x')} ${esc(m.m)}</h3>
        <p class="body" style="margin-top:6px">${esc(m.f)}</p>
      </div>`).join('');
  } else {
    body = DATA.FAQ.map(f => `<details class="acc"><summary>${icon('info')} ${esc(f.q)}</summary><div class="in">${esc(f.a)}</div></details>`).join('');
  }
  return `
  <div class="sec-head" style="margin-top:8px"><h2>${icon('book')} المكتبة</h2></div>
  <div class="tabs">${LIB_TABS.map(([id, t, ic]) => `<button data-act="libTab" data-tab="${id}" class="${libTab === id ? 'on' : ''}">${t}</button>`).join('')}</div>
  ${body}
  <div class="card reveal mt2">
    <h3>${icon('alert')} تنبيه</h3>
    <p class="body">المحتوى تعليمي عام ومبني على مصادر صحية منشورة، ومش بديل عن تشخيص أو علاج. لو عندك حالة مزمنة أو أعراض شديدة، راجع طبيب.</p>
  </div>`;
};

/* ---------- الجوائز ---------- */
VIEWS.rewards = function () {
  const medals = DATA.BADGES.map(b => {
    const on = S.medals.includes(b.id);
    return `<div class="medal ${on ? 'on' : 'locked'}" data-act="medalInfo" data-id="${b.id}">
      <div class="mi">${icon(b.icon)}</div>
      <div class="mn">${b.name}</div>
      <div class="md">${b.desc}</div>
    </div>`;
  }).join('');
  const rows = DATA.MILESTONES.map(m => {
    const r = S.rewards[m.day] || { text: m.reward, claimed: false };
    const open = C.dayIndex() >= m.day;
    return `<div class="reward-row ${open ? 'open' : ''}">
      <div class="d">${m.day}</div>
      <div class="t"><b>${m.name}</b><span>${esc(r.text || m.reward)}</span></div>
      ${open
        ? (r.claimed ? `<span class="pill acc">${icon('check')} استلمتها</span>` : `<button class="btn sm primary" data-act="claimReward" data-day="${m.day}">استلم</button>`)
        : `<span class="pill">باقي ${m.day - C.dayIndex()}</span>`}
      <button class="icon-btn" style="width:34px;height:34px" data-act="editReward" data-day="${m.day}" aria-label="تعديل">${icon('pencil')}</button>
    </div>`;
  }).join('');
  return `
  <div class="sec-head" style="margin-top:8px"><h2>${icon('trophy')} إنجازاتي</h2><span class="pill acc">${S.medals.length}/${DATA.BADGES.length}</span></div>
  <div class="medals hop">${medals}</div>

  <div class="sec-head"><h2>${icon('gift')} جوائز الرحلة</h2></div>
  <p class="small muted mb">اكتب جائزتك بنفسك لكل محطة. الجوائز اللي بتختارها إنت أقوى من أي شارة.</p>
  ${rows}

  <div class="sec-head"><h2>${icon('list')} دفتر الرحلة</h2><span class="link" data-act="addNote">${icon('plus')} سطر جديد</span></div>
  ${S.notes.length ? S.notes.slice(0, 12).map(n => `<div class="card" style="margin-bottom:8px;padding:12px 14px"><p class="small">${esc(n.text)}</p><p class="tiny muted mt">${prettyDate(new Date(n.ts))}</p></div>`).join('') : `<div class="card empty">${icon('list')}<div>لسه مفيش سطور. اكتب أول حاجة كويسة حصلت.</div></div>`}
  `;
};

function medalInfo(id) {
  const b = DATA.BADGES.find(x => x.id === id);
  const on = S.medals.includes(id);
  openSheet(`
    <div class="center" style="display:grid;justify-items:center;gap:10px;padding:8px 0 4px">
      <div class="medal-big" style="width:84px;height:84px;${on ? '' : 'filter:grayscale(1);opacity:.6'}">${icon(b.icon)}</div>
      <h3 style="margin:0">${b.name}</h3>
      <p class="small muted">${b.desc}</p>
      <span class="pill ${on ? 'acc' : ''}">${on ? 'مفتوحة' : 'مقفولة'}</span>
      <p class="tiny muted mt">${b.type === 'days' ? `تفتح عند ${b.v} يوم متصل` : b.type === 'money' ? `تفتح عند ${b.v} ج.م موفرة` : b.type === 'sessions' ? `تفتح بعد ${b.v} جلسة تنفس` : b.type === 'urges' ? `تفتح بعد ${b.v} موجة مسجلة` : b.type === 'logs' ? `تفتح بعد ${b.v} يوم تسجيل` : `تفتح بعد شهر نضيف كامل`}</p>
    </div>`);
}

function editReward(day) {
  const m = DATA.MILESTONES.find(x => x.day === day);
  const cur = S.rewards[day] || { text: m.reward, claimed: false };
  openSheet(`
    <h3>${icon('gift')} جائزة يوم ${day}</h3>
    <p class="small muted">${m.name} — اكتب الحاجة اللي هتكافئ بيها نفسك.</p>
    <div class="field"><label>جائزتي</label><textarea id="rwText" placeholder="مثال: أشتري سماعة">${esc(cur.text)}</textarea></div>
    <button class="btn primary block mt2" data-act="saveReward" data-day="${day}">احفظ</button>`);
}
function saveReward(day) {
  const text = $('#rwText').value.trim();
  S.rewards[day] = { ...(S.rewards[day] || {}), text, claimed: (S.rewards[day] || {}).claimed || false };
  saveNow(); closeSheet(); toast('الجائزة اتحفظت', 'gift'); render();
}
function claimReward(day) {
  S.rewards[day] = { ...(S.rewards[day] || {}), claimed: true };
  saveNow();
  celebrate('جائزة يوم ' + day, S.rewards[day].text || 'استلمت جائزتك. تستاهل.', 'gift');
  render();
}
function addNote() {
  openSheet(`
    <h3>${icon('pencil')} سطر جديد</h3>
    <p class="small muted">اكتب لحظة، انتصار، أو حاجة اتعلمتها.</p>
    <div class="field"><textarea id="noteIn" placeholder="النهارده عدّيت أول رغبة من غير سيجارة..."></textarea></div>
    <button class="btn primary block mt2" data-act="saveNote">احفظ</button>`);
}
function saveNote() {
  const text = $('#noteIn').value.trim();
  if (!text) { toast('اكتب حاجة', 'alert'); return; }
  S.notes.unshift({ ts: Date.now(), text });
  saveNow(); closeSheet(); C.addXP(5, 'سطر في الدفتر'); render();
}

/* ---------- الإعدادات ---------- */
VIEWS.settings = function () {
  return `
  <div class="sec-head" style="margin-top:8px"><h2>${icon('settings')} الإعدادات</h2></div>

  <div class="card reveal">
    <h3>${icon('sparkles')} الثيم</h3>
    <div class="theme-grid mt">
      ${THEMES.map(t => `<button class="theme-opt ${S.settings.theme === t.id ? 'on' : ''}" data-act="setTheme" data-id="${t.id}">
        <div class="sw2" style="background:${t.bg}"><span style="position:absolute;inset:auto 6px 6px auto;width:18px;height:18px;border-radius:50%;background:${t.a}"></span><span style="position:absolute;inset:6px auto auto 6px;width:10px;height:10px;border-radius:50%;background:${t.b}"></span></div>
        <span>${t.name}</span>
      </button>`).join('')}
    </div>
    ${S.settings.theme === 'auto' ? `<p class="tiny muted mt">دلوقتي شغّال ثيم «${(THEMES.find(t => t.id === resolvedTheme()) || {}).name}». بيتغيّر لوحده ٦ الصبح و٦ بالليل.</p>` : ''}
  </div>

  <div class="card reveal mt2">
    <h3>${icon('type')} الخط</h3>
    <div class="grid mt" style="gap:8px">
      ${FONTS.map(f => `<button class="font-opt ${S.settings.font === f.id ? 'on' : ''}" data-act="setFont" data-id="${f.id}">
        <span style="font-family:'${f.name}',sans-serif">${f.name}</span>${S.settings.font === f.id ? icon('check') : ''}
      </button>`).join('')}
    </div>
    <p class="tiny muted mt">الخطوط بتتحمل عند الاختيار بس، عشان الموقع يفضل خفيف.</p>
  </div>

  <div class="card reveal mt2">
    <h3>${icon('activity')} الحركة والصوت</h3>
    <div class="set-row">
      <div class="lbl"><b>الأنميشن</b><span>كامل = كل الحركة. خفيف = أقل حركة وأسرع.</span></div>
      <div class="chips">
        <button class="chip ${S.settings.motion === 'full' ? 'on' : ''}" data-act="setMotion" data-id="full">كامل</button>
        <button class="chip ${S.settings.motion === 'low' ? 'on' : ''}" data-act="setMotion" data-id="low">خفيف</button>
      </div>
    </div>
    <div class="set-row">
      <div class="lbl"><b>نغمة التنفس</b><span>صوت خفيف مع كل مرحلة في المؤقت.</span></div>
      <div class="sw ${S.settings.sound ? 'on' : ''}" data-act="toggleSound"></div>
    </div>
    <div class="set-row">
      <div class="lbl"><b>اهتزاز</b><span>هزة قصيرة عند تغيير المرحلة (على الموبايل).</span></div>
      <div class="sw ${S.settings.ring ? 'on' : ''}" data-act="toggleRing"></div>
    </div>
  </div>

  <div class="card reveal mt2">
    <h3>${icon('bell')} التذكير اليومي</h3>
    <div class="set-row">
      <div class="lbl"><b>تذكير</b><span>نذكّرك تسجل يومك. بيشتغل والتطبيق مفتوح.</span></div>
      <div class="sw ${S.settings.remind ? 'on' : ''}" data-act="toggleRemind"></div>
    </div>
    <div class="field"><label>وقت التذكير</label><input type="time" id="remindAt" value="${S.settings.remindAt}" data-act="setRemindAt"></div>
  </div>

  <div class="card reveal mt2">
    <h3>${icon('user')} بياناتك</h3>
    <div class="field"><label>الاسم</label><input type="text" id="pfName" value="${esc(S.profile.name)}"></div>
    <div class="grid g2 mt">
      <div class="field" style="margin:0"><label>سجائر/يوم</label><input type="number" id="pfCigs" value="${S.profile.cigsPerDay}"></div>
      <div class="field" style="margin:0"><label>سعر العلبة</label><input type="number" id="pfPrice" value="${S.profile.packPrice}"></div>
      <div class="field" style="margin:0"><label>سيجارة/علبة</label><input type="number" id="pfPer" value="${S.profile.cigsPerPack}"></div>
      <div class="field" style="margin:0"><label>سنوات التدخين</label><input type="number" id="pfYears" value="${S.profile.yearsSmoked}"></div>
    </div>
    <div class="field"><label>سببك</label><textarea id="pfWhy">${esc(S.profile.why)}</textarea></div>
    <div class="field"><label>لحظة البداية</label><input type="datetime-local" id="pfQuit" value="${new Date(S.profile.quitAt || Date.now()).toISOString().slice(0, 16)}"></div>
    <button class="btn primary block mt" data-act="saveProfile">${icon('check')} احفظ البيانات</button>
  </div>

  <div class="card reveal mt2">
    <h3>${icon('download')} نسخة احتياطية</h3>
    <p class="body">بياناتك على جهازك بس. صدّرها لو عايز تنقلها لجهاز تاني.</p>
    <div class="row wrap mt">
      <button class="btn sm" data-act="exportData">${icon('download')} تصدير</button>
      <button class="btn sm" data-act="importData">${icon('upload')} استيراد</button>
      <button class="btn sm" data-act="printReport">${icon('file')} تقرير</button>
      <button class="btn sm" data-act="copySummary">${icon('file')} انسخ ملخصي</button>
    </div>
  </div>

  <div class="card reveal mt2">
    <h3>${icon('trash')} تصفير</h3>
    <p class="body">يمسح كل التسجيلات والجوائز ويرجعك للأونبوردينج. مش بيتم التراجع.</p>
    <button class="btn danger mt" data-act="resetAll">${icon('trash')} امسح كل البيانات</button>
  </div>

  <div class="card reveal mt2">
    <h3>${icon('info')} عن التطبيق</h3>
    <p class="body">نَفَس — نظام 100 يوم للإقلاع عن التدخين. يعمل بدون إنترنت بعد أول زيارة، وكل بياناتك محفوظة على جهازك.</p>
    <p class="tiny muted mt">صُنع بواسطة ALAMBRATOR · أيمن أبوزيد</p>
  </div>`;
};

function saveProfile() {
  S.profile.name = $('#pfName').value.trim();
  S.profile.cigsPerDay = Number($('#pfCigs').value) || 20;
  S.profile.packPrice = Number($('#pfPrice').value) || 45;
  S.profile.cigsPerPack = Number($('#pfPer').value) || 20;
  S.profile.yearsSmoked = Number($('#pfYears').value) || 0;
  S.profile.why = $('#pfWhy').value.trim();
  const q = $('#pfQuit').value;
  if (q) S.profile.quitAt = new Date(q).toISOString();
  saveNow(); toast('البيانات اتحفظت', 'check'); render();
}
function exportData() {
  const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `nafas-backup-${dayKey()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('تم تصدير النسخة', 'download');
}
function importData() {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'application/json';
  inp.onchange = () => {
    const f = inp.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const j = JSON.parse(r.result);
        if (!j || !j.profile) throw new Error('bad');
        S = { ...defaultState(), ...j };
        saveNow(); applyLook(); render(); toast('تم الاستيراد', 'check');
      } catch (e) { toast('الملف مش صحيح', 'alert'); }
    };
    r.readAsText(f);
  };
  inp.click();
}
function resetAll() {
  openSheet(`
    <h3>${icon('trash')} متأكد؟</h3>
    <p class="small muted">هيتم مسح كل حاجة: التسجيلات، الجوائز، النقاط. مفيش رجوع.</p>
    <div class="row mt2">
      <button class="btn danger" data-act="resetYes">امسح كل حاجة</button>
      <button class="btn ghost" data-act="closeSheet">إلغاء</button>
    </div>`);
}

/* ==========================================================================
   المؤقت — النواة الحيّة
   ========================================================================== */
const Timer = {
  mode: 'breath',          // breath | focus | urge
  techId: '478',
  focusMin: 25,
  running: false,
  phase: 0,
  cycle: 0,
  acc: 0,                  // ثواني مكتملة قبل التشغيل الحالي
  t0: 0,
  raf: 0,
  refs: null,
  finished: false,

  get tech() { return DATA.TECHNIQUES.find(t => t.id === this.techId) || DATA.TECHNIQUES[0]; },
  get phases() {
    if (this.mode === 'focus') return [{ label: 'تركيز', sec: this.focusMin * 60, kind: 'focus' }];
    if (this.mode === 'urge') return [{ label: 'الموجة', sec: 180, kind: 'urge' }];
    return this.tech.phases;
  },
  get totalSec() {
    if (this.mode === 'breath') return this.phases.reduce((n, p) => n + p.sec, 0) * this.tech.cycles;
    return this.phases[0].sec;
  },
  get cycleSec() { return this.phases.reduce((n, p) => n + p.sec, 0); },
  get maxCycles() { return this.mode === 'breath' ? this.tech.cycles : 1; },

  elapsed() {
    const running = this.running ? (performance.now() - this.t0) / 1000 : 0;
    return Math.min(this.acc + running, this.totalSec);
  },
  locate(sec) {
    if (this.mode !== 'breath') return { phase: 0, inPhase: sec, cycle: 0 };
    let s = sec, cycle = 0, phase = 0;
    while (s >= this.cycleSec && cycle < this.tech.cycles - 1) { s -= this.cycleSec; cycle++; }
    let acc = 0;
    for (let i = 0; i < this.phases.length; i++) {
      if (s < acc + this.phases[i].sec) { phase = i; break; }
      acc += this.phases[i].sec;
    }
    return { phase, inPhase: s - acc, cycle };
  },

  mount() {
    this.refs = {
      core: $('#core'), phase: $('#tPhase'), time: $('#tTime'), sub: $('#tSub'),
      cycles: $('#tCycles'), play: $('#tPlay')
    };
    this.finished = false;
    this.paintStatic();
    this.tick(true);
  },
  paintStatic() {
    const r = this.refs; if (!r) return;
    const dots = this.mode === 'breath'
      ? `<div class="cycles">${Array.from({ length: this.maxCycles }, (_, i) => `<b class="${i < this.cycle ? 'on' : ''}"></b>`).join('')}</div>` : '';
    if (r.cycles) r.cycles.innerHTML = dots;
    if (r.core) {
      r.core.classList.toggle('mode-urge', this.mode === 'urge');
      r.core.classList.toggle('mode-focus', this.mode === 'focus');
    }
    if (r.play) r.play.innerHTML = icon(this.running ? 'pause' : 'play');
    if (r.sub) r.sub.textContent = this.mode === 'breath' ? `${this.tech.name} · ${this.tech.cycles} دورات`
      : this.mode === 'focus' ? `${this.focusMin} دقيقة تركيز` : 'عدّي الموجة · 3 دقايق';
  },
  start() {
    if (this.running) return;
    if (this.elapsed() >= this.totalSec) this.reset();
    this.running = true; this.t0 = performance.now();
    this.paintStatic(); this.loop();
    if (this.refs && this.refs.play) this.refs.play.innerHTML = icon('pause');
  },
  pause() {
    if (!this.running) return;
    this.acc = this.elapsed(); this.running = false; cancelAnimationFrame(this.raf);
    if (this.refs && this.refs.play) this.refs.play.innerHTML = icon('play');
  },
  reset() {
    this.pause(); this.acc = 0; this.phase = 0; this.cycle = 0; this.finished = false;
    this.paintStatic(); this.tick(true);
  },
  skip() {
    const loc = this.locate(this.elapsed());
    const nextPhaseEnd = this.phaseEnd(loc);
    this.acc = Math.min(nextPhaseEnd, this.totalSec - 0.01);
    if (this.running) this.t0 = performance.now();
    this.tick(true);
  },
  phaseEnd(loc) {
    if (this.mode !== 'breath') return this.totalSec;
    let base = loc.cycle * this.cycleSec;
    for (let i = 0; i <= loc.phase; i++) base += this.phases[i].sec;
    return base;
  },
  loop() {
    cancelAnimationFrame(this.raf);
    const step = () => {
      if (!this.running) return;
      this.tick();
      if (this.running) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  },
  tick(force) {
    const r = this.refs; if (!r || !r.core) return;
    const el = this.elapsed();
    const loc = this.locate(el);
    const ph = this.phases[loc.phase];
    const p = clamp(el / this.totalSec, 0, 1);
    let b = 0.5;
    if (ph.kind === 'in') b = clamp(loc.inPhase / ph.sec, 0, 1);
    else if (ph.kind === 'out') b = 1 - clamp(loc.inPhase / ph.sec, 0, 1);
    else if (ph.kind === 'hold') b = 1;
    else b = 0.5 + Math.sin(el / 3) * 0.12;

    r.core.style.setProperty('--p', p.toFixed(4));
    r.core.style.setProperty('--b', b.toFixed(3));

    const remain = this.mode === 'breath' ? Math.ceil(ph.sec - loc.inPhase) : Math.ceil(this.totalSec - el);
    r.time.textContent = this.mode === 'breath' ? String(remain) : hhmm(remain);
    const label = this.mode === 'breath' ? ph.label : this.mode === 'focus' ? (this.running ? 'ركّز' : 'جاهز') : (el < 60 ? 'الموجة بتطلع' : el < 120 ? 'الموجة في قمتها' : 'الموجة بتنزل');
    if (r.phase.textContent !== label) {
      r.phase.textContent = label;
      this.onPhaseChange(ph, label);
    }
    if (this.mode === 'breath' && r.cycles) {
      const dots = r.cycles.children;
      for (let i = 0; i < dots.length; i++) dots[i].classList.toggle('on', i < loc.cycle);
    }
    this.phase = loc.phase; this.cycle = loc.cycle;
    if (el >= this.totalSec - 0.02 && !this.finished) this.complete();
  },
  onPhaseChange(ph, label) {
    const r = this.refs;
    if (r && r.core) { r.core.classList.remove('pulse'); void r.core.offsetWidth; r.core.classList.add('pulse'); }
    if (S.settings.sound) beep(ph.kind === 'in' ? 440 : ph.kind === 'out' ? 330 : 392);
    if (S.settings.ring && navigator.vibrate) navigator.vibrate(18);
  },
  complete() {
    this.finished = true; this.pause();
    const sec = Math.round(this.totalSec);
    S.sessions.push({ ts: Date.now(), mode: this.mode, sec, cycles: this.maxCycles });
    const today = S.log[dayKey()] || { status: 'clean', cigs: 0, tasks: [], craving: 0, mood: 0, sleep: 0, note: '' };
    today.breath = (today.breath || 0) + sec / 60;
    S.log[dayKey()] = today;
    C.addXP(this.mode === 'urge' ? 25 : 15, this.mode === 'urge' ? 'عدّيت موجة' : 'جلسة تنفس');
    saveNow();
    if (this.refs && this.refs.play) this.refs.play.innerHTML = icon('play');
    if (this.mode === 'urge') { urgeDone(sec); }
    else {
      toast('خلصت الجلسة. جسمك اهدى', 'check');
      if (sec >= 90) celebrate('جلسة كاملة', 'خلصت ' + Math.round(sec / 60) + ' دقيقة تنفس موجّه. ده مش تمرين جانبي، ده التدريب الأساسي.', 'wind');
      else render();
    }
  }
};

/* ---------- الصوت ---------- */
let actx = null;
function beep(freq) {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = freq; o.type = 'sine';
    g.gain.setValueAtTime(0.0001, actx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.08, actx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.35);
    o.connect(g); g.connect(actx.destination);
    o.start(); o.stop(actx.currentTime + 0.36);
  } catch (e) {}
}

/* ---------- واجهة المؤقت ---------- */
VIEWS.breath = function () {
  const t = Timer.tech;
  const modes = [['breath', 'تنفس', 'wind'], ['focus', 'تركيز', 'target'], ['urge', 'موجة رغبة', 'wave']];
  const minsToday = (C.today() && C.today().breath) || 0;
  return `
  <div class="sec-head" style="margin-top:4px;margin-bottom:2px">
    <h2>${icon('wind')} محرّك <span class="kw">النَفَس</span></h2>
    <span class="pill acc">${Math.round(minsToday)} دقيقة النهارده</span>
  </div>
  <div class="chips" style="justify-content:center">
    ${modes.map(([id, n, ic]) => `<button class="chip ${Timer.mode === id ? 'on' : ''}" data-act="tMode" data-id="${id}">${icon(ic)} ${n}</button>`).join('')}
  </div>

  <div class="core-wrap">
    <div class="core ${Timer.mode === 'urge' ? 'mode-urge' : Timer.mode === 'focus' ? 'mode-focus' : ''}" id="core" style="--p:0;--b:.5">
      <div class="halo"></div><div class="halo2"></div>
      <div class="ticks"></div>
      <div class="orb"></div>
      <div class="sat"><i></i></div>
      <div class="sat s2"><i></i></div>
      <div class="sat s3"><i></i></div>
      <div class="energy"></div>
      <div class="ripple"></div>
      <div class="hud">
        <div class="phase" id="tPhase">${Timer.mode === 'breath' ? t.phases[0].label : 'جاهز'}</div>
        <div class="time" id="tTime">${Timer.mode === 'breath' ? Math.ceil(t.phases[0].sec) : hhmm(Timer.mode === 'focus' ? Timer.focusMin * 60 : 180)}</div>
        <div class="sub" id="tSub">${Timer.mode === 'breath' ? t.name + ' · ' + t.cycles + ' دورات' : Timer.mode === 'focus' ? Timer.focusMin + ' دقيقة تركيز' : 'عدّي الموجة · 3 دقايق'}</div>
        <div id="tCycles">${Timer.mode === 'breath' ? `<div class="cycles">${Array.from({ length: t.cycles }, () => '<b></b>').join('')}</div>` : ''}</div>
        <div class="ctrls">
          <button class="round" data-act="tReset" aria-label="إعادة">${icon('refresh')}</button>
          <button class="round main" id="tPlay" data-act="tToggle" aria-label="تشغيل">${icon('play')}</button>
          <button class="round" data-act="tSkip" aria-label="تخطي">${icon('skip')}</button>
        </div>
      </div>
    </div>
  </div>


  ${Timer.mode === 'breath' ? `
  <div class="sec-head"><h2>${icon('list')} اختار التقنية</h2></div>
  <div class="grid" style="gap:8px">
    ${DATA.TECHNIQUES.map(x => `
      <button class="card tap ${Timer.techId === x.id ? '' : ''}" data-act="tTech" data-id="${x.id}" style="text-align:start;padding:13px 15px;${Timer.techId === x.id ? 'border-color:var(--accent);background:color-mix(in srgb,var(--accent) 12%,var(--surface))' : ''}">
        <div class="row between">
          <h3 style="margin:0;font-size:.92rem">${icon(x.icon)} ${x.name}</h3>
          <span class="pill">${x.tag}</span>
        </div>
        <p class="body" style="margin-top:5px">${x.desc}</p>
      </button>`).join('')}
  </div>` : ''}

  ${Timer.mode === 'focus' ? `
  <div class="sec-head"><h2>${icon('clock')} مدة التركيز</h2></div>
  <div class="chips">${[10, 25, 45, 60].map(m => `<button class="chip ${Timer.focusMin === m ? 'on' : ''}" data-act="tFocus" data-id="${m}">${m} دقيقة</button>`).join('')}</div>
  <div class="card mt2"><h3>${icon('target')} ليه تركيز؟</h3><p class="body">التركيز العميق بيملأ الفراغ اللي كانت السيجارة بتاخده. 25 دقيقة شغل متواصل + 5 دقايق راحة = دورة واحدة.</p></div>` : ''}

  ${Timer.mode === 'urge' ? `
  <div class="card mt2"><h3>${icon('wave')} إيه اللي بيحصل دلوقتي</h3>
    <p class="body">الموجة بتبلغ قمتها في أول دقيقة، وبعدها تنزل لوحدها. إنت مش محتاج تعمل حاجة غير إنك تتنفس وتسيبها تعدي. 3 دقايق كفاية في أغلب الموجات.</p>
    <div class="row wrap mt">
      <span class="pill acc">${icon('check')} اقعد أو اتمدد</span>
      <span class="pill acc">${icon('check')} مية باردة</span>
      <span class="pill acc">${icon('check')} متحاولش تقاوم بالعافية</span>
    </div>
  </div>` : ''}

  <div class="card mt2">
    <h3>${icon('chart')} حصيلتك</h3>
    <div class="grid g3 mt">
      <div><div class="small muted">جلسات</div><div style="font-weight:800;font-family:var(--f-num)">${S.sessions.length}</div></div>
      <div><div class="small muted">دقايق</div><div style="font-weight:800;font-family:var(--f-num)">${Math.round(C.breathMinutes())}</div></div>
      <div><div class="small muted">موجات</div><div style="font-weight:800;font-family:var(--f-num)">${S.urges.length}</div></div>
    </div>
  </div>`;
};

/* ---------- بعد الموجة ---------- */
function urgeDone(sec) {
  openSheet(`
    <h3>${icon('wave')} عدّيت الموجة</h3>
    <p class="small muted">3 دقايق خلصوا. سجّل عشان تعرف نمطك بعدين.</p>
    <div class="field"><label>شدة الرغبة (1 – 5)</label>
      <div class="scale" id="uInt">${[1, 2, 3, 4, 5].map(n => `<button data-v="${n}">${n}</button>`).join('')}</div>
    </div>
    <div class="field"><label>إيه اللي جاب الرغبة؟</label>
      <select id="uTrigger"><option value="coffee">قهوة</option><option value="stress">ضغط</option><option value="aftermeal">بعد الأكل</option><option value="friends">أصحاب</option><option value="bored">زهق</option><option value="habit">روتين</option><option value="other">حاجة تانية</option></select>
    </div>
    <div class="row mt2">
      <button class="btn primary" data-act="urgeLog" data-out="survived">عدّيتها</button>
      <button class="btn danger" data-act="urgeLog" data-out="smoked">دخنت</button>
    </div>`);
}
function urgeLog(out) {
  const sh = $('#sheet');
  const intensity = Number($('#uInt .on', sh)?.dataset.v || 3);
  const trigger = $('#uTrigger', sh)?.value || 'other';
  S.urges.push({ ts: Date.now(), intensity, trigger, outcome: out });
  if (out === 'smoked') {
    const k = dayKey();
    const e = S.log[k] || { status: 'slip', cigs: 1, tasks: [], craving: 0, mood: 0, sleep: 0, note: '' };
    e.status = 'slip'; e.cigs = (e.cigs || 0) + 1;
    S.log[k] = e;
  }
  saveNow(); closeSheet();
  toast(out === 'smoked' ? 'اتسجل. بكرة فرصة جديدة' : 'اتسجل. عدّيتها', out === 'smoked' ? 'refresh' : 'check');
  checkBadges(); render();
}

/* ---------- الاحتفال ---------- */
function celebrate(title, body, ic = 'award') {
  const box = $('#celebrate');
  box.innerHTML = `
    <canvas id="conf"></canvas>
    <div class="inner">
      <div class="medal-big">${icon(ic)}</div>
      <div class="big">${esc(title)}</div>
      <p>${esc(body)}</p>
      <button class="btn primary lg mt" data-act="closeCelebrate">${icon('check')} تمام</button>
    </div>`;
  box.classList.add('open');
  document.body.style.overflow = 'hidden';
  confetti();
}
function closeCelebrate() {
  $('#celebrate').classList.remove('open');
  document.body.style.overflow = '';
  render();
}
function confetti() {
  const cv = $('#conf'); if (!cv) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = cv.clientWidth * dpr; cv.height = cv.clientHeight * dpr;
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  const W = cv.clientWidth, H = cv.clientHeight;
  const cols = ['#8B7BFF', '#37E5C9', '#FFC46B', '#FF6B7A', '#FFFFFF'];
  const parts = Array.from({ length: S.settings.motion === 'low' ? 26 : 90 }, () => ({
    x: W / 2 + (Math.random() - .5) * W * .5, y: H * .38 + (Math.random() - .5) * 60,
    vx: (Math.random() - .5) * 9, vy: Math.random() * -9 - 3,
    s: 3 + Math.random() * 5, c: cols[Math.floor(Math.random() * cols.length)],
    r: Math.random() * Math.PI, vr: (Math.random() - .5) * .3
  }));
  let t = 0;
  (function draw() {
    t++;
    ctx.clearRect(0, 0, W, H);
    parts.forEach(p => {
      p.vy += .22; p.x += p.vx; p.y += p.vy; p.vx *= .995; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.globalAlpha = Math.max(0, 1 - t / 150);
      ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * .6);
      ctx.restore();
    });
    if (t < 150) requestAnimationFrame(draw);
  })();
}
function maybeCelebrate() {
  const d = C.dayIndex();
  const hit = DATA.MILESTONES.find(m => m.day === d && !S.meta.seen.includes('d' + d));
  if (!hit) return;
  S.meta.seen.push('d' + d); saveNow();
  const big = d === 30 || d === 100;
  setTimeout(() => celebrate(
    d === 100 ? 'مية يوم' : d === 30 ? 'شهر كامل' : hit.name,
    d === 100 ? 'خلصت البرنامج. اللي بدأ كتجربة بقى جزء منك. خد لحظة تشوف الفرق.' :
    d === 30 ? '30 يوم من غير سيجارة. دي أول محطة كبيرة، ومستحقة احتفال حقيقي.' :
    'محطة ' + hit.name + '. جائزتك: ' + ((S.rewards[d] && S.rewards[d].text) || hit.reward),
    hit.icon), big ? 400 : 900);
}

/* ---------- تقرير للطباعة ---------- */
VIEWS.report = function () {
  const e = C.entries();
  const rows = e.slice(-60).map(([k, v]) => `<tr><td>${k}</td><td>${v.status === 'clean' ? 'نضيف' : (v.cigs + ' سيجارة')}</td><td>${v.craving || '-'}</td><td>${v.mood || '-'}</td><td>${esc(v.note || '')}</td></tr>`).join('');
  return `
  <div class="card">
    <h2>تقرير نَفَس</h2>
    <p class="small muted">${esc(S.profile.name)} · ${prettyDate(new Date())}</p>
    <div class="divider"></div>
    <div class="kv"><span>اليوم</span><b>${C.dayIndex()} من 100</b></div>
    <div class="kv"><span>أطول سلسلة</span><b>${C.bestStreak()} يوم</b></div>
    <div class="kv"><span>أيام نضيفة</span><b>${C.cleanCount()}</b></div>
    <div class="kv"><span>سيجارة تجنبتها</span><b>${num(C.cigsAvoided())}</b></div>
    <div class="kv"><span>فلوس موفرة</span><b>${num(C.money())} ج.م</b></div>
    <div class="kv"><span>جلسات تنفس</span><b>${S.sessions.length}</b></div>
    <div class="kv"><span>موجات عدّيتها</span><b>${S.urges.filter(u => u.outcome === 'survived').length}</b></div>
    <table style="width:100%;margin-top:16px;font-size:.78rem;border-collapse:collapse">
      <thead><tr><th style="text-align:start;padding:6px;border-bottom:1px solid var(--line)">التاريخ</th><th style="text-align:start;padding:6px;border-bottom:1px solid var(--line)">الحالة</th><th style="text-align:start;padding:6px;border-bottom:1px solid var(--line)">رغبة</th><th style="text-align:start;padding:6px;border-bottom:1px solid var(--line)">مزاج</th><th style="text-align:start;padding:6px;border-bottom:1px solid var(--line)">ملاحظة</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <button class="btn primary mt2" data-act="doPrint">${icon('file')} اطبع / احفظ PDF</button>
  </div>`;
};

/* ---------- قائمة "المزيد" ---------- */
function openMore() {
  openSheet(`
    <h3>${icon('grid')} كل الأدوات</h3>
    <div class="grid g2 mt">
      <button class="card tap" data-act="nav" data-to="library" style="text-align:start"><h3>${icon('book')} المكتبة</h3><p class="body">نصائح، تمارين، انسحاب</p></button>
      <button class="card tap" data-act="nav" data-to="rewards" style="text-align:start"><h3>${icon('trophy')} الجوائز</h3><p class="body">شارات ومكافآت</p></button>
      <button class="card tap" data-act="nav" data-to="health" style="text-align:start"><h3>${icon('heart')} الصحة</h3><p class="body">خط زمني للتعافي</p></button>
      <button class="card tap" data-act="nav" data-to="settings" style="text-align:start"><h3>${icon('settings')} الإعدادات</h3><p class="body">ثيمات وخطوط</p></button>
      <button class="card tap" data-act="openUrge" style="text-align:start"><h3>${icon('wave')} موجة رغبة</h3><p class="body">3 دقايق SOS</p></button>
      <button class="card tap" data-act="nav" data-to="report" style="text-align:start"><h3>${icon('file')} تقرير</h3><p class="body">ملخص للطباعة</p></button>
    </div>
    <div class="divider"></div>
    <p class="tiny muted">نَفَس · ALAMBRATOR — بياناتك على جهازك، بدون سيرفر.</p>`);
}

/* ---------- الأحداث ---------- */
const ACTIONS = {
  closeSheet, closeCelebrate, openCheckin, saveCheckin, openUrge: () => urgeFlow(),
  quickClean() {
    const k = dayKey();
    if (S.log[k] && S.log[k].status === 'clean') { toast('مسجل خلاص', 'check'); return; }
    S.log[k] = { ...(S.log[k] || {}), status: 'clean', cigs: 0, tasks: (S.log[k] || {}).tasks || [], ts: Date.now() };
    C.addXP(10, 'يوم نضيف'); saveNow(); checkBadges(); maybeCelebrate(); patchCheckin();
    toast('يوم نضيف اتسجل. كمّل', 'check');
  },
  quickSlip: () => openCheckin(),
  goRewards: () => go('rewards'), goHealth: () => go('health'), goBreath: () => go('breath'),
  nav: (el) => { closeSheet(); go(el.dataset.to); },
  dayInfo: (el) => dayInfo(Number(el.dataset.day)),
  libTab: (el) => { libTab = el.dataset.tab; render(); },
  medalInfo: (el) => medalInfo(el.dataset.id),
  editReward: (el) => editReward(Number(el.dataset.day)),
  saveReward: (el) => saveReward(Number(el.dataset.day)),
  claimReward: (el) => claimReward(Number(el.dataset.day)),
  addNote: () => addNote(), saveNote: () => saveNote(),
  setTheme: (el) => { S.settings.theme = el.dataset.id; S.meta.themePicked = true; saveNow(); applyLook(); render(); },
  setFont: (el) => { S.settings.font = el.dataset.id; saveNow(); applyLook(); render(); },
  setMotion: (el) => { S.settings.motion = el.dataset.id; saveNow(); applyLook(); render(); },
  toggleSound: () => { S.settings.sound = !S.settings.sound; saveNow(); render(); },
  toggleRing: () => { S.settings.ring = !S.settings.ring; saveNow(); render(); },
  toggleRemind: () => {
    S.settings.remind = !S.settings.remind; saveNow();
    if (S.settings.remind && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    render();
  },
  saveProfile, exportData, importData, resetAll,
  resetYes: () => { localStorage.removeItem(KEY); S = defaultState(); saveNow(); closeSheet(); applyLook(); OB.start(); },
  printReport: () => { closeSheet(); go('report'); },
  doPrint: () => window.print(),
  copySummary(el) {
    const txt = `نَفَس — ملخصي\nاليوم ${C.dayIndex()} من 100\nأطول سلسلة ${C.bestStreak()} يوم\nأيام نضيفة ${C.cleanCount()}\nفلوس موفرة ${Math.round(C.money())} ج.م\nجلسات تنفس ${S.sessions.length}`;
    const done = () => {
      const old = el.innerHTML;
      el.classList.add('copied'); el.innerHTML = icon('check') + ' تم النسخ';
      setTimeout(() => { el.classList.remove('copied'); el.innerHTML = old; }, 1500);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(txt).then(done).catch(() => toast('المتصفح منع النسخ', 'alert'));
    else toast('النسخ مش مدعوم', 'alert');
  },
  tMode: (el) => { Timer.pause(); Timer.mode = el.dataset.id; Timer.reset(); render(); },
  tTech: (el) => { Timer.pause(); Timer.techId = el.dataset.id; Timer.reset(); render(); },
  tFocus: (el) => { Timer.pause(); Timer.focusMin = Number(el.dataset.id); Timer.reset(); render(); },
  tToggle: () => { Timer.running ? Timer.pause() : Timer.start(); },
  tReset: () => Timer.reset(),
  tSkip: () => Timer.skip(),
  urgeLog: (el) => urgeLog(el.dataset.out),
  openMore
};

function urgeFlow() {
  Timer.pause();
  Timer.mode = 'urge';
  if (currentView !== 'breath') { go('breath'); }
  else render();
  setTimeout(() => { Timer.reset(); Timer.start(); }, 260);
}

/* ---------- تذكير ---------- */
let lastRemind = '';
function reminderLoop() {
  setInterval(() => {
    if (!S.settings.remind || !S.meta.onboarded) return;
    const now = new Date();
    const [h, m] = (S.settings.remindAt || '21:00').split(':').map(Number);
    const stamp = dayKey() + h + ':' + m;
    if (now.getHours() === h && now.getMinutes() === m && lastRemind !== stamp) {
      lastRemind = stamp;
      const t = C.today();
      const msg = t ? 'سجلت النهارده. خد دقيقة تنفس قبل النوم.' : 'لسه مسجلتش يومك في نَفَس. دقيقة واحدة.';
      toast(msg, 'bell');
      try { if ('Notification' in window && Notification.permission === 'granted') new Notification('نَفَس', { body: msg, icon: 'icon-192.png' }); } catch (e) {}
    }
  }, 30000);
}

/* ---------- ربط الأحداث ---------- */
function bindGlobal() {
  document.addEventListener('click', (e) => {
    const ob = e.target.closest('[data-ob]');
    if (ob) { ob.dataset.ob === 'next' ? OB.next() : (OB.step--, OB.paint()); return; }
    const pick = e.target.closest('[data-obpick]');
    if (pick) { OB.data.hardestTime = pick.dataset.obpick; OB.paint(); return; }
    const nav = e.target.closest('[data-nav]');
    if (nav) { go(nav.dataset.nav); return; }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const fn = ACTIONS[el.dataset.act];
    if (fn) { e.preventDefault(); fn(el); }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-task]')) {
      const k = dayKey();
      const entry = S.log[k] || { status: 'clean', cigs: 0, tasks: [], craving: 0, mood: 0, sleep: 0, note: '' };
      entry.tasks = entry.tasks || [];
      if (t.checked) { if (!entry.tasks.includes(t.dataset.task)) { entry.tasks.push(t.dataset.task); C.addXP(10, 'مهمة'); } }
      else entry.tasks = entry.tasks.filter(x => x !== t.dataset.task);
      S.log[k] = entry; saveNow(); checkBadges();
      return;
    }
    if (t.id === 'remindAt') { S.settings.remindAt = t.value; saveNow(); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeSheet(); const c = $('#celebrate'); if (c.classList.contains('open')) closeCelebrate(); } });
  document.addEventListener('visibilitychange', () => {
    document.documentElement.classList.toggle('paused', document.hidden);
    if (document.hidden && Timer.running) Timer.pause();
  });
  window.addEventListener('hashchange', () => {
    const v = (location.hash.replace('#/', '') || 'home').split('?')[0];
    if (VIEWS[v] && v !== currentView) { currentView = v; render(); }
  });
}

/* ---------- التشغيل ---------- */
function init() {
  applyLook();
  watchAutoTheme();
  bindGlobal();
  checkBadges();
  if (!S.meta.onboarded) {
    OB.start();
  } else {
    const migrated = S.meta.migrated && !S.meta.migrateToast;
    if (migrated) { S.meta.migrateToast = true; saveNow(); setTimeout(() => toast('تم نقل بياناتك القديمة بالكامل', 'check'), 700); }
    maybeCelebrate();
  }
  render();
  Motion.progress();
  Motion.zoom();
  reminderLoop();
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
}
document.addEventListener('DOMContentLoaded', init);
