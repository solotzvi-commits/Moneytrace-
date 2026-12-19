const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// coach-2.2.js and smart-subscriptions.js were the two largest modules with
// no test coverage at all. Both are deterministic local analytics over the
// global `transactions` array, so they can be exercised in a vm sandbox with
// a minimal DOM/localStorage stub — no browser needed.

const root = path.resolve(__dirname, '..');

function loadModule(file, { transactions = [], storage = {}, host = null } = {}) {
  const store = new Map(Object.entries(storage));
  const sandbox = {
    console,
    transactions,
    localStorage: {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
    },
    document: {
      readyState: 'complete',
      hidden: false,
      head: { appendChild() {} },
      querySelector: sel => (sel === '#smartSubscriptions' ? host : null),
      createElement: () => ({ style: {}, dataset: {}, appendChild() {} }),
      addEventListener() {},
    },
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout,
    alert() {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), sandbox, { filename: file });
  return sandbox;
}

const now = new Date();
const ym = offset => {
  const d = new Date(now.getFullYear(), now.getMonth() + offset, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const thisMonth = day => `${ym(0)}-${String(day).padStart(2, '0')}`;
const tx = (description, amount, date, extra = {}) =>
  ({ description, amount, date, type: 'expense', category: 'אחר', ...extra });

// --- AI coach (coach-2.2.js) ---

function coach(transactions, storage) {
  return loadModule('coach-2.2.js', { transactions, storage }).moneytraceCoach22Reply;
}

test('coach summarizes income vs expenses for the current month only', () => {
  const reply = coach([
    tx('משכורת', 10000, thisMonth(1), { type: 'income' }),
    tx('סופר', 300, thisMonth(2)),
    tx('סופר', 200, thisMonth(3)),
    tx('ישן', 9999, `${ym(-1)}-15`), // previous month must not leak in
  ]);
  const out = reply('מה המאזן החודש? הכנסות מול הוצאות');
  assert.match(out, /הכנסות: ₪10,000/);
  assert.match(out, /הוצאות: ₪500/);
  assert.match(out, /הפרש: ₪9,500/);
});

test('coach ignores malformed transactions instead of crashing or counting them', () => {
  const reply = coach([
    tx('תקין', 100, thisMonth(2)),
    tx('שלילי', -50, thisMonth(2)),
    tx('לא מספר', 'abc', thisMonth(2)),
    tx('תאריך שבור', 700, 'not-a-date'),
    null,
  ]);
  assert.match(reply('הכנסות מול הוצאות'), /הוצאות: ₪100/);
});

test('coach answers category and merchant questions from recorded data', () => {
  const reply = coach([
    tx('שופרסל', 120, thisMonth(2), { category: 'מזון' }),
    tx('שופרסל', 80, thisMonth(4), { category: 'מזון' }),
    tx('אוטובוס', 30, thisMonth(4), { category: 'תחבורה' }),
  ]);
  assert.match(reply('כמה הוצאתי במזון?'), /₪200 בקטגוריית מזון/);
  assert.match(reply('כמה שילמתי לשופרסל?'), /₪200 ב־2 תנועות/);
});

test('coach flags a projected budget overrun and stays silent on unknown questions', () => {
  const reply = coach(
    [tx('סופר', 200, thisMonth(2), { category: 'מזון' })],
    { moneytrace_budgets_v1: JSON.stringify({ [ym(0)]: { 'מזון': 100 } }) },
  );
  assert.match(reply('האם צפויה לי חריגה מהתקציב?'), /צפויה חריגה/);
  assert.equal(reply('מה מזג האוויר מחר?'), null);
});

test('every built-in coach prompt button gets a reply (regression: two prompts matched no pattern)', () => {
  // Exact prompt strings from installPrompts() in coach-2.2.js. The budget
  // and income-source prompts used to fall through every reply pattern, so
  // tapping those buttons silently did nothing.
  const reply = coach([
    tx('משכורת', 10000, thisMonth(1), { type: 'income' }),
    tx('סופר', 300, thisMonth(2), { category: 'מזון' }),
  ], { moneytrace_budgets_v1: JSON.stringify({ [ym(0)]: { 'מזון': 1000 } }) });
  for (const prompt of [
    'הראה לי מגמת הוצאות בחצי שנה',
    'מה חמש העסקאות הגדולות שלי?',
    'האם צפויה לי חריגה מהתקציב?',
    'כמה אני מוציא בממוצע ליום?',
    'מה מקורות ההכנסה שלי?',
  ]) {
    assert.equal(typeof reply(prompt), 'string', `no coach reply for prompt: ${prompt}`);
  }
});

test('coach lists the largest expenses first', () => {
  const reply = coach([
    tx('קטן', 10, thisMonth(2)),
    tx('גדול', 900, thisMonth(2)),
    tx('בינוני', 100, thisMonth(2)),
  ]);
  const out = reply('מה חמש ההוצאות הגדולות שלי?');
  assert.ok(out.indexOf('גדול') < out.indexOf('בינוני'));
  assert.ok(out.indexOf('בינוני') < out.indexOf('קטן'));
});

// --- Smart subscriptions (smart-subscriptions.js) ---

function smartHtml(transactions, storage = {}) {
  const host = { innerHTML: '' };
  loadModule('smart-subscriptions.js', { transactions, storage, host });
  return host.innerHTML;
}

const monthly = (name, amount, months = [-2, -1, 0]) =>
  months.map(m => tx(name, amount, `${ym(m)}-10`));

test('smart subscriptions detects a monthly charge and estimates its annual cost', () => {
  const html = smartHtml(monthly('Netflix', 50));
  assert.match(html, /Netflix/);
  assert.match(html, /3 חיובים · חודשי/);
  assert.match(html, /עלות שנתית משוערת: <b>₪600<\/b>/);
  assert.match(html, /עוד לא דירגת שימוש/);
});

test('smart subscriptions converts weekly charges to a monthly estimate', () => {
  const base = new Date(now.getFullYear(), now.getMonth(), 1);
  const weekly = [0, 7, 14].map(days => {
    const d = new Date(base.getTime() + days * 86400000);
    return tx('חדר כושר', 10, d.toISOString().slice(0, 10));
  });
  const html = smartHtml(weekly);
  assert.match(html, /שבועי/);
  assert.match(html, /₪43\.3<small> לחודש בקירוב/);
});

test('smart subscriptions rejects one-offs, irregular gaps, price jumps and income', () => {
  const html = smartHtml([
    tx('חד פעמי', 50, thisMonth(2)),
    tx('לא סדיר', 50, `${ym(-3)}-10`),
    tx('לא סדיר', 50, thisMonth(10)), // ~3-month gap, no monthly/weekly cadence
    ...monthly('קפיצת מחיר', 50, [-2, -1]),
    tx('קפיצת מחיר', 150, thisMonth(10)), // spread > 20% of average
    ...monthly('משכורת', 5000).map(t => ({ ...t, type: 'income' })),
  ]);
  assert.match(html, /smart-empty/);
});

test('smart subscriptions surfaces annual savings for unused subscriptions', () => {
  const html = smartHtml(monthly('Spotify', 25), {
    moneytrace_smart_subscriptions_v1_local: JSON.stringify({ spotify: { usage: 'never' } }),
  });
  assert.match(html, /אפשרות לחיסכון שנתי: ₪300/);
  assert.match(html, /כדאי לשקול ביטול/);
});

test('smart subscriptions escapes transaction descriptions in rendered HTML', () => {
  const html = smartHtml(monthly('<img src=x onerror=alert(1)> Netflix', 50));
  assert.ok(!html.includes('<img'), 'raw description must not reach innerHTML');
  assert.match(html, /&lt;img/);
});
