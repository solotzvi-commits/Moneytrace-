/* MONEYTRACE — השביל (The Trail).
   Integrated home module, not a separate app: it reads the existing
   personal `transactions` the app already loaded/synced, and renders the
   current month as a footprint trail inside the overview. It never writes
   transactions; the only thing it saves is an optional leak limit the user
   explicitly sets. */
(() => {
'use strict';

const DAY = 86400000;
const norm = s => String(s ?? '').trim().toLocaleLowerCase('he-IL');
const amountOf = t => Math.abs(Number(t?.amount) || 0);
const isIncome = t => t?.type === 'income';
const dayOf = t => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(t?.date || ''));
  return m ? Number(m[3]) : null;
};
const monthKeyOf = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');

/* Pure analysis of one month's transactions. Kept DOM-free so it is unit
   tested with synthetic fixtures (tests/money-trail.test.cjs). */
function analyze(transactions, now = new Date()) {
  const key = monthKeyOf(now);
  const month = (Array.isArray(transactions) ? transactions : [])
    .filter(t => String(t?.date || '').slice(0, 7) === key && dayOf(t) !== null)
    .slice()
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const income = month.filter(isIncome).reduce((s, t) => s + amountOf(t), 0);
  const expenses = month.filter(t => !isIncome(t)).reduce((s, t) => s + amountOf(t), 0);

  // One stop per day on the trail, with the running balance up to that day.
  const byDay = new Map();
  for (const t of month) {
    const d = dayOf(t);
    if (!byDay.has(d)) byDay.set(d, { day: d, income: 0, expenses: 0, count: 0, items: [] });
    const stop = byDay.get(d);
    if (isIncome(t)) stop.income += amountOf(t); else stop.expenses += amountOf(t);
    stop.count += 1;
    stop.items.push(t);
  }
  let running = 0;
  const stops = [...byDay.values()].sort((a, b) => a.day - b.day).map(stop => {
    running += stop.income - stop.expenses;
    return { ...stop, balanceAfter: running };
  });

  // A leak is a merchant that keeps coming back: 3+ charges this month.
  // Fall back to a dominant category so the panel still says something true.
  const merchants = new Map();
  for (const t of month.filter(t => !isIncome(t))) {
    const name = String(t.description || '').trim();
    if (!name) continue;
    const k = norm(name);
    if (!merchants.has(k)) merchants.set(k, { name, category: String(t.category || 'אחר'), count: 0, total: 0, days: [] });
    const g = merchants.get(k);
    g.count += 1; g.total += amountOf(t); g.days.push(dayOf(t));
  }
  const repeated = [...merchants.values()].filter(g => g.count >= 3)
    .sort((a, b) => b.total - a.total)[0] || null;
  let leak = null;
  if (repeated) {
    const suggestedLimit = Math.max(50, Math.round(repeated.total * 0.45 / 10) * 10);
    leak = {
      kind: 'merchant', name: repeated.name, category: repeated.category,
      count: repeated.count, total: repeated.total,
      average: repeated.total / repeated.count,
      suggestedLimit, saving: Math.max(0, repeated.total - suggestedLimit),
      firstDay: Math.min(...repeated.days), lastDay: Math.max(...repeated.days)
    };
  }
  const categories = new Map();
  for (const t of month.filter(t => !isIncome(t))) {
    const c = String(t.category || 'אחר');
    categories.set(c, (categories.get(c) || 0) + amountOf(t));
  }
  const topCategories = [...categories.entries()]
    .map(([name, total]) => ({ name, total }))
    .sort((a, b) => b.total - a.total);

  const firstIncome = month.find(isIncome) || null;
  return {
    monthKey: key, transactions: month, income, expenses,
    balance: income - expenses, stops, leak, topCategories,
    firstIncome: firstIncome
      ? { name: String(firstIncome.description || 'הכנסה'), amount: amountOf(firstIncome), day: dayOf(firstIncome) }
      : null,
    daysInMonth: new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(),
    today: now.getDate()
  };
}

/* Deterministic "ask the trail": totals from the user's own transactions,
   no invented numbers and no AI claim. */
function answerQuestion(transactions, question, now = new Date()) {
  const q = norm(question);
  const monthly = /חודש|מנוי/.test(q);
  const since = monthly
    ? monthKeyOf(now) + '-01'
    : new Date(now.getTime() - 6 * DAY).toISOString().slice(0, 10);
  const rows = (Array.isArray(transactions) ? transactions : [])
    .filter(t => !isIncome(t) && String(t?.date || '') >= since && String(t?.date || '') <= now.toISOString().slice(0, 10));
  const wanted = /אוכל|מסעד|סופר/.test(q) ? 'אוכל'
    : /מנוי/.test(q) ? 'מנויים'
    : /תחבורה|דלק|רכב/.test(q) ? 'תחבורה'
    : /קניות/.test(q) ? 'קניות' : null;
  const scoped = wanted ? rows.filter(t => String(t.category || '') === wanted) : rows;
  const byCategory = new Map();
  for (const t of scoped) {
    const c = String(t.category || 'אחר');
    byCategory.set(c, (byCategory.get(c) || 0) + amountOf(t));
  }
  const parts = [...byCategory.entries()].map(([name, total]) => ({ name, total }))
    .sort((a, b) => b.total - a.total).slice(0, 3);
  return {
    period: monthly ? 'month' : 'week', wanted,
    total: scoped.reduce((s, t) => s + amountOf(t), 0),
    count: scoped.length, parts
  };
}

/* Business entries use kind/title; map them onto the same trail analysis
   instead of forking the logic. */
function businessEntriesToTransactions(entries) {
  return (Array.isArray(entries) ? entries : []).map(e => ({
    id: e?.id, date: e?.date, amount: e?.amount,
    type: e?.kind === 'income' ? 'income' : 'expense',
    description: String(e?.title || e?.description || ''),
    category: String(e?.category || 'אחר')
  }));
}

const api = { analyze, answerQuestion, businessEntriesToTransactions };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof document === 'undefined') return;

/* ---- Browser UI (existing overview + existing business dashboard) ---- */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cash = n => (window.moneyTraceFormatCurrency
  ? window.moneyTraceFormatCurrency(n)
  : '₪' + Number(n || 0).toLocaleString('he-IL', { maximumFractionDigits: 0 }));
const userContent = s => '<span data-mt-user-content>' + esc(s) + '</span>';
function getTransactions() {
  try { return typeof transactions !== 'undefined' && Array.isArray(transactions) ? transactions : []; }
  catch { return []; }
}
/* Business data lives in the existing business workspace storage (or the
   shared-workspace snapshot cache when a shared business is selected). */
function getBusinessTransactions() {
  try {
    const userId = window.mtUser?.id || 'local';
    const selected = localStorage.getItem('moneytrace_business_selected_v1_user_' + userId);
    if (selected) {
      const snap = JSON.parse(localStorage.getItem('moneytrace_business_snapshot_v2_business_' + selected) || 'null');
      if (snap?.data?.entries) return businessEntriesToTransactions(snap.data.entries);
    }
    const data = JSON.parse(localStorage.getItem('moneytrace_business_data_v1_user_' + userId) || '{}');
    return businessEntriesToTransactions(data.entries);
  } catch { return []; }
}
const limitKey = (scope, leak) =>
  'moneytrace_trail_limit_v1_' + scope + '_' + (window.mtUser?.id || 'local') + '_' + norm(leak.name);
function savedLimit(scope, leak) {
  try { const v = Number(localStorage.getItem(limitKey(scope, leak))); return v > 0 ? v : null; }
  catch { return null; }
}

/* Point on the trail: starts at the summit (top-right), walks down-left. */
function point(t) {
  const x = 302 - 224 * t + Math.sin(t * Math.PI * 2.1) * 34;
  const y = 34 + 352 * t;
  return { x, y };
}
/* Everest-style backdrop: topographic contour rings around the summit and
   a jagged ridge silhouette, drawn behind the footprints. */
function everestBackdrop() {
  let contours = '';
  for (let i = 1; i <= 9; i++) {
    contours += '<ellipse class="mt-trail-contour" cx="292" cy="30" rx="' + (26 + i * 34) +
      '" ry="' + (14 + i * 21) + '"/>';
  }
  const ridge = '0,86 38,58 66,78 104,40 138,66 172,30 206,58 238,24 272,50 302,18 330,44 360,26 360,0 0,0';
  return '<polygon class="mt-trail-ridge" points="' + ridge + '"/>' + contours +
    '<g class="mt-trail-summit"><line x1="302" y1="34" x2="302" y2="14"/>' +
    '<polygon points="302,14 318,19 302,24"/></g>';
}
function trailSvg(a, shownDay) {
  const pts = [];
  for (let i = 0; i <= 60; i++) pts.push(point(i / 60));
  const path = 'M' + pts.map(p => p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(' L');
  const prints = pts.filter((_, i) => i % 2 === 0).map((p, i) => {
    const t = (i * 2) / 60;
    const day = 1 + t * (a.daysInMonth - 1);
    const on = day <= shownDay;
    const side = i % 2 ? 7 : -7;
    return '<ellipse class="mt-trail-print' + (on ? ' on' : '') + '" cx="' + (p.x + side).toFixed(1) +
      '" cy="' + p.y.toFixed(1) + '" rx="4.6" ry="7" transform="rotate(' + (i % 2 ? 18 : -18) + ' ' +
      (p.x + side).toFixed(1) + ' ' + p.y.toFixed(1) + ')"/>';
  }).join('');
  const leakDay = a.leak ? a.leak.lastDay : null;
  const stops = a.stops.map(stop => {
    const t = a.daysInMonth > 1 ? (stop.day - 1) / (a.daysInMonth - 1) : 0;
    const p = point(t);
    const isLeak = leakDay === stop.day && stop.expenses > 0;
    const r = Math.min(11, 5 + Math.sqrt(stop.income + stop.expenses) / 6);
    return '<g class="mt-trail-stop' + (stop.day <= shownDay ? ' on' : '') + (isLeak ? ' leak' : '') +
      '" data-day="' + stop.day + '"><title>' + stop.day + ' בחודש · ' + stop.count + ' תנועות</title>' +
      (isLeak ? '<circle class="mt-trail-pulse" cx="' + p.x + '" cy="' + p.y + '" r="' + (r + 7) + '"/>' : '') +
      '<circle cx="' + p.x + '" cy="' + p.y + '" r="' + r.toFixed(1) + '"/></g>';
  }).join('');
  return '<svg class="mt-trail-map" viewBox="0 0 360 420" role="img" aria-label="שביל הכסף של החודש על רקע קווי גובה של הר">' +
    everestBackdrop() + '<path class="mt-trail-path" d="' + path + '"/>' + prints + stops + '</svg>';
}
function balanceAt(a, day) {
  const stop = [...a.stops].reverse().find(s => s.day <= day);
  return stop ? stop.balanceAfter : 0;
}

function makeTrail(cfg) {
  const state = { scrubDay: null, askedQuestion: '' };
  function leakMarkup(a) {
    if (!a.leak) {
      const top = a.topCategories[0];
      return '<div class="mt-trail-case"><span class="mt-trail-kicker">תיק דליפה</span>' +
        '<h3>עוד לא נמצאה דליפה</h3><p>' + (top
          ? 'הקטגוריה הגדולה החודש היא ' + userContent(top.name) + ' עם ' + cash(top.total) + '. דליפה תסומן כשאותו שם יחזור שלוש פעמים ומעלה.'
          : 'כשאותו שם יחזור שלוש פעמים ומעלה בחודש, הוא יסומן כאן באדום על השביל.') +
        '</p></div>';
    }
    const leak = a.leak;
    const limit = savedLimit(cfg.scope, leak);
    const dots = Array.from({ length: Math.min(leak.count, 12) }, (_, i) =>
      '<i class="' + (i < 3 ? 'hot' : '') + '"></i>').join('');
    const action = limit
      ? '<p class="mt-trail-limit-on">הגבול שלך: ' + cash(limit) + ' · עד עכשיו ' + cash(leak.total) +
        (leak.total > limit ? ' — עברת אותו ב־' + cash(leak.total - limit) : ' — בתוך הגבול') + '</p>'
      : '<button type="button" class="mt-trail-cta" data-mt-trail-limit="' + cfg.scope + '">שים גבול של ' + cash(leak.suggestedLimit) + '</button>' +
        '<p class="mt-trail-save">אם תישאר בגבול, תחסוך בערך ' + cash(leak.saving) + ' כל חודש.</p>';
    return '<div class="mt-trail-case"><span class="mt-trail-stamp">דולף</span>' +
      '<span class="mt-trail-kicker">תיק דליפה</span><h3>' + userContent(leak.name) + '</h3>' +
      '<p>' + leak.count + ' פעמים החודש · בממוצע ' + cash(leak.average) + ' לפעם</p>' +
      '<strong class="mt-trail-leak-total">' + cash(leak.total) + '</strong>' +
      '<div class="mt-trail-dots" aria-hidden="true">' + dots + '</div>' + action + '</div>';
  }
  function askMarkup() {
    let answer = '';
    if (state.askedQuestion) {
      const r = answerQuestion(cfg.getTx(), state.askedQuestion);
      const max = Math.max(1, ...r.parts.map(p => p.total));
      answer = '<div class="mt-trail-answer"><b>' + (r.period === 'month' ? 'החודש' : 'השבוע') +
        ' הלך ' + cash(r.total) + '</b><small>' + r.count + ' תנועות' +
        (r.wanted ? ' בקטגוריית ' + esc(r.wanted) : '') + '</small>' +
        (r.parts.length ? r.parts.map(p =>
          '<div class="mt-trail-ask-row"><span>' + userContent(p.name) + '</span>' +
          '<span class="mt-trail-ask-bar"><i style="width:' + Math.round(p.total / max * 100) + '%"></i></span>' +
          '<b>' + cash(p.total) + '</b></div>').join('')
          : '<p>אין תנועות בתקופה הזאת.</p>') + '</div>';
    }
    return '<div class="mt-trail-ask"><span class="mt-trail-kicker">שאל את השביל</span>' +
      '<div class="mt-trail-chips">' + cfg.chips.map(q =>
        '<button type="button" class="mt-trail-chip" data-mt-trail-q="' + cfg.scope + '" data-q="' + esc(q) + '">' + esc(q) + '</button>').join('') +
      '</div><form data-mt-trail-ask="' + cfg.scope + '"><label class="mt-trail-sr" for="' + cfg.id + 'AskInput">שאלה על ההוצאות</label>' +
      '<input id="' + cfg.id + 'AskInput" type="text" maxlength="80" placeholder="שאל עוד משהו…" value="' + esc(state.askedQuestion) + '">' +
      '<button type="submit" aria-label="שאל">←</button></form>' + answer + '</div>';
  }
  function render(host) {
    if (!host) return;
    const a = analyze(cfg.getTx());
    const shownDay = Math.min(state.scrubDay ?? a.today, a.daysInMonth);
    const monthName = new Date().toLocaleDateString('he-IL', { month: 'long' });
    const empty = a.transactions.length === 0;
    host.innerHTML =
      '<div class="mt-trail-head"><div><span class="mt-trail-kicker">' + cfg.kicker + '</span>' +
      '<h2>' + esc(monthName) + '</h2><p>' + cfg.sub + '</p></div>' +
      '<div class="mt-trail-balance"><small data-mt-trail-daylabel>עד ' + shownDay + ' בחודש</small>' +
      '<strong data-mt-trail-balance>' + cash(balanceAt(a, shownDay)) + '</strong><small>' + cfg.balanceLabel + '</small></div></div>' +
      '<div class="mt-trail-grid"><div class="mt-trail-map-wrap">' + trailSvg(a, shownDay) +
      (a.firstIncome ? '<span class="mt-trail-tag start">' + userContent(a.firstIncome.name) + ' +' + cash(a.firstIncome.amount) + '</span>' : '') +
      (a.leak ? '<span class="mt-trail-tag leak-tag">כאן דולף · ' + userContent(a.leak.name) + ' ' + cash(a.leak.total) + '</span>' : '') +
      (empty ? '<div class="mt-trail-empty"><b>השביל עוד ריק</b><p>' + cfg.emptyText + '</p>' +
        '<button type="button" class="mt-trail-cta" data-mt-trail-add="' + cfg.scope + '">' + cfg.addLabel + '</button></div>' : '') +
      '</div><div class="mt-trail-side">' + leakMarkup(a) + askMarkup() + '</div></div>' +
      '<div class="mt-trail-scrub"><label for="' + cfg.id + 'Range">גרור בזמן</label>' +
      '<input id="' + cfg.id + 'Range" data-mt-trail-range="' + cfg.scope + '" type="range" min="1" max="' + a.daysInMonth + '" step="1" value="' + shownDay + '">' +
      '<output data-mt-trail-out>' + shownDay + '.' + String(new Date().getMonth() + 1).padStart(2, '0') + '</output></div>';
  }
  /* Scrubbing updates the existing map in place so the drag never breaks. */
  function scrub(host, day) {
    state.scrubDay = day;
    const a = analyze(cfg.getTx());
    host.querySelectorAll('.mt-trail-stop').forEach(el =>
      el.classList.toggle('on', Number(el.dataset.day) <= day));
    const bal = host.querySelector('[data-mt-trail-balance]');
    const label = host.querySelector('[data-mt-trail-daylabel]');
    const out = host.querySelector('[data-mt-trail-out]');
    if (bal) bal.textContent = cash(balanceAt(a, day));
    if (label) label.textContent = 'עד ' + day + ' בחודש';
    if (out) out.textContent = day + '.' + String(new Date().getMonth() + 1).padStart(2, '0');
  }
  return { cfg, state, render, scrub };
}

const personalTrail = makeTrail({
  scope: 'personal', id: 'mtTrail', getTx: getTransactions,
  kicker: 'השביל', sub: 'הכסף שלך השאיר שביל. הולכים עליו.',
  balanceLabel: 'נשאר מהחודש',
  emptyText: 'הוסף תנועה או ייבא דף חשבון, והחודש יתחיל להצטייר כאן.',
  addLabel: '＋ הוספת תנועה',
  chips: ['איפה הכסף נעלם השבוע?', 'כמה על אוכל?', 'כמה על מנויים החודש?']
});
const businessTrail = makeTrail({
  scope: 'business', id: 'mtBizTrail', getTx: getBusinessTransactions,
  kicker: 'השביל העסקי', sub: 'הכנסות והוצאות העסק על שביל אחד.',
  balanceLabel: 'רווח תפעולי עד כאן',
  emptyText: 'הוסף תנועה עסקית, והחודש של העסק יתחיל להצטייר כאן.',
  addLabel: '＋ תנועה עסקית',
  chips: ['איפה הכסף נעלם החודש?', 'כמה על קניות החודש?', 'כמה הלך השבוע?']
});
const trails = { personal: personalTrail, business: businessTrail };
const hostOf = scope => document.querySelector(scope === 'business' ? '#mtBizTrail' : '#mtTrail');

function renderPersonal() {
  const overview = $('#view-overview');
  if (!overview) return;
  let host = $('#mtTrail');
  if (!host) {
    host = document.createElement('section');
    host.id = 'mtTrail';
    host.className = 'mt-trail';
    host.setAttribute('aria-label', 'השביל — החודש שלך על מפה');
    const welcome = overview.querySelector('.personal-welcome');
    if (welcome) welcome.insertAdjacentElement('afterend', host);
    else overview.prepend(host);
  }
  personalTrail.render(host);
}
function renderBusiness() {
  const root = $('#businessRoot');
  const page = root?.querySelector('.business-page');
  const activeTab = root?.querySelector('.business-tab.active')?.dataset.bizView;
  if (!page || activeTab !== 'dashboard') return;
  const tx = getBusinessTransactions();
  const sig = tx.length + ':' + tx.reduce((s, t) => s + amountOf(t), 0);
  let host = $('#mtBizTrail');
  if (host && host.dataset.sig === sig) return; // avoid observer loop
  if (!host) {
    host = document.createElement('section');
    host.id = 'mtBizTrail';
    host.className = 'mt-trail mt-trail-business';
    host.setAttribute('aria-label', 'השביל העסקי — החודש של העסק על מפה');
    const head = page.querySelector('.business-dashboard-head');
    if (head) head.insertAdjacentElement('afterend', host);
    else page.prepend(host);
  }
  host.dataset.sig = sig;
  businessTrail.render(host);
}
function renderAll() { renderPersonal(); renderBusiness(); }

document.addEventListener('input', e => {
  const scope = e.target?.dataset?.mtTrailRange;
  if (scope && trails[scope]) trails[scope].scrub(hostOf(scope), Number(e.target.value));
});
document.addEventListener('submit', e => {
  const scope = e.target?.dataset?.mtTrailAsk;
  if (!scope || !trails[scope]) return;
  e.preventDefault();
  trails[scope].state.askedQuestion = e.target.querySelector('input')?.value.trim() || '';
  trails[scope].render(hostOf(scope));
});
document.addEventListener('click', e => {
  const chip = e.target.closest('[data-mt-trail-q]');
  if (chip) {
    const trail = trails[chip.dataset.mtTrailQ];
    if (trail) { trail.state.askedQuestion = chip.dataset.q; trail.render(hostOf(chip.dataset.mtTrailQ)); }
    return;
  }
  const add = e.target.closest('[data-mt-trail-add]');
  if (add) {
    if (add.dataset.mtTrailAdd === 'business') {
      document.querySelector('[data-biz-view="cashflow"]')?.click();
    } else $('#quickAdd')?.click();
    return;
  }
  const limitBtn = e.target.closest('[data-mt-trail-limit]');
  if (limitBtn) {
    const trail = trails[limitBtn.dataset.mtTrailLimit];
    if (!trail) return;
    const a = analyze(trail.cfg.getTx());
    if (!a.leak) return;
    try { localStorage.setItem(limitKey(trail.cfg.scope, a.leak), String(a.leak.suggestedLimit)); } catch {}
    if (typeof showToast === 'function') showToast('הגבול נשמר על השביל');
    const host = hostOf(trail.cfg.scope);
    if (host) delete host.dataset.sig;
    trail.render(host);
  }
});
window.addEventListener('mt:user-ready', renderAll);
window.addEventListener('mt:financial-settings-loaded', renderAll);
const recent = document.querySelector('#recentRows');
if (recent) new MutationObserver(() => renderPersonal()).observe(recent, { childList: true, subtree: true });
const businessRoot = document.querySelector('#businessRoot');
if (businessRoot) new MutationObserver(() => renderBusiness()).observe(businessRoot, { childList: true, subtree: true });
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', renderAll);
else renderAll();
window.MoneytraceTrail = { refresh: renderAll, analyze, answerQuestion, businessEntriesToTransactions };
})();
