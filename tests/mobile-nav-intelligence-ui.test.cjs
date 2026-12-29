const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// mobile-nav.js and moneytrace-intelligence.js were the last two modules with
// zero test references. Both are UI glue over localStorage + the DOM, so they
// are exercised here in a vm sandbox with a small element stub — no browser,
// no new dependencies.

// The intelligence budget-month regression only shows in a timezone ahead of
// UTC (Israel), so pin the process timezone for this file.
process.env.TZ = 'Asia/Jerusalem';

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

// --- minimal DOM stub -------------------------------------------------------

class El {
  constructor(tag, doc) {
    this.tagName = String(tag).toUpperCase();
    this.ownerDocument = doc || null;
    this.children = [];
    this.parentElement = null;
    this.dataset = {};
    this.attributes = new Map();
    this.listeners = new Map();
    this.hidden = false;
    this.clicks = 0;
    this._text = '';
    this._html = '';
    this._value = undefined;
    this._selectedIndex = 0;
    const classes = new Set();
    this._classes = classes;
    this.classList = {
      add: (...c) => c.forEach(x => classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      contains: c => classes.has(c),
      toggle: (c, force) => {
        const on = force === undefined ? !classes.has(c) : !!force;
        if (on) classes.add(c); else classes.delete(c);
        return on;
      },
    };
  }
  get className() { return [...this._classes].join(' '); }
  set className(v) {
    this._classes.clear();
    String(v).split(/\s+/).filter(Boolean).forEach(c => this._classes.add(c));
  }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set textContent(v) { this._text = String(v); this.children = []; }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); if (!v) this.children = []; }
  get options() { return this.children.filter(c => c.tagName === 'OPTION'); }
  get value() {
    if (this.tagName === 'SELECT') {
      if (this._value !== undefined) return this._value;
      return this.options[this._selectedIndex]?.value ?? '';
    }
    return this._value ?? '';
  }
  set value(v) {
    if (this.tagName === 'SELECT') {
      this._value = this.options.some(o => o.value === v) ? v : '';
    } else this._value = v;
  }
  get selectedIndex() { return this._selectedIndex; }
  set selectedIndex(i) {
    this._selectedIndex = i;
    this._value = this.options[i]?.value ?? '';
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  removeAttribute(name) { this.attributes.delete(name); }
  append(...nodes) {
    for (const node of nodes) {
      if (node.parentElement) {
        node.parentElement.children = node.parentElement.children.filter(c => c !== node);
      }
      node.parentElement = this;
      this.children.push(node);
    }
  }
  appendChild(node) { this.append(node); return node; }
  replaceChildren(...nodes) {
    this.children.forEach(c => { c.parentElement = null; });
    this.children = [];
    this.append(...nodes);
  }
  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter(c => c !== this);
      this.parentElement = null;
    }
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  dispatch(type, event = {}) {
    (this.listeners.get(type) || []).forEach(fn => fn({ target: this, ...event }));
  }
  click() { this.clicks += 1; this.dispatch('click'); }
  focus() { if (this.ownerDocument) this.ownerDocument.activeElement = this; }
  matches(sel) {
    if (sel.startsWith('#')) return this.id === sel.slice(1);
    if (sel.startsWith('.')) return this._classes.has(sel.slice(1));
    if (sel === '[data-view]') return this.dataset.view !== undefined;
    if (sel === '[data-nav-slot]') return this.dataset.navSlot !== undefined;
    return this.tagName === sel.toUpperCase();
  }
  closest(sel) {
    let node = this;
    while (node) { if (node.matches && node.matches(sel)) return node; node = node.parentElement; }
    return null;
  }
  descendants() {
    return this.children.flatMap(c => [c, ...c.descendants()]);
  }
  querySelector(sel) { return this.descendants().find(c => c.matches(sel)) || null; }
  querySelectorAll(sel) { return this.descendants().filter(c => c.matches(sel)); }
}

function storageStub(seed = {}) {
  const store = new Map(Object.entries(seed));
  return {
    store,
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  };
}

// --- mobile navigation ------------------------------------------------------

const SIDEBAR = [
  ['overview', '⛺', 'בית'], ['trail', '⛰', 'השביל'],
  ['transactions', '↕', 'יומן המשלחת'], ['subscriptions', '⟳', 'מחנות קבועים'],
  ['insights', '✧', 'תובנות'], ['savings', '◎', 'הפסגה · חיסכון'],
  ['connect', '⌁', 'חיבור חשבון'], ['business', '▣', 'מחנה בסיס · עסק'],
  ['admin', '▥', 'נתוני שימוש'],
];

function loadMobileNav({ storage = {}, user = null, activeView = 'transactions' } = {}) {
  const doc = {
    activeElement: null,
    listeners: new Map(),
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    },
    dispatch(type, event) { (this.listeners.get(type) || []).forEach(fn => fn(event)); },
    createElement: tag => new El(tag, doc),
    createTextNode: text => { const el = new El('#text', doc); el._text = text; return el; },
  };
  doc.body = new El('body', doc);
  const byId = {};
  const mk = (tag, id) => { const el = new El(tag, doc); el.id = id; byId[id] = el; return el; };
  const nav = mk('nav', 'mainMobileNav');
  const trigger = mk('button', 'mobileMoreButton');
  nav.append(trigger);
  const backdrop = mk('div', 'mobileMoreBackdrop'); backdrop.hidden = true;
  const list = mk('div', 'mobileMoreLinks');
  const closeButton = mk('button', 'mobileMoreClose');
  backdrop.append(list, closeButton);
  const customizer = mk('div', 'mobileNavCustomizer');
  const sidebarNav = new El('nav', doc);
  const sources = SIDEBAR.map(([view, icon, label]) => {
    const b = new El('button', doc);
    b.dataset.view = view;
    const span = new El('span', doc); span._text = icon;
    b.append(span); b._text = ` ${label}`;
    if (view === 'admin') { b.hidden = true; b.classList.add('hidden'); }
    sidebarNav.append(b);
    return b;
  });
  doc.getElementById = id => byId[id] || null;
  doc.querySelector = sel => {
    if (sel === '.view.active') return { id: `view-${activeView}` };
    if (sel === '.sidebar nav') return sidebarNav;
    return null;
  };
  doc.querySelectorAll = sel => {
    if (sel === '.sidebar [data-view]') return sources;
    if (sel === '[data-nav-slot]') return customizer.descendants().filter(c => c.matches(sel));
    return [];
  };
  const localStorage = storageStub(storage);
  const toasts = [];
  const sandbox = {
    console, document: doc, localStorage, setTimeout,
    MutationObserver: class { observe() {} disconnect() {} },
    mtUser: user, showToast: msg => toasts.push(msg),
    addEventListener() {},
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('mobile-nav.js'), sandbox, { filename: 'mobile-nav.js' });
  const tabs = () => nav.children.filter(c => c.dataset.view);
  return { doc, nav, trigger, backdrop, list, closeButton, customizer, sources, localStorage, toasts, tabs };
}

test('mobile nav renders the default four tabs plus More, marking the active view', () => {
  const { tabs, trigger, sources } = loadMobileNav();
  assert.deepEqual(tabs().map(b => b.dataset.view),
    ['overview', 'trail', 'transactions', 'insights']);
  assert.equal(trigger.parentElement.dataset, tabs()[0].parentElement.dataset);
  const active = tabs().filter(b => b.classList.contains('active'));
  assert.deepEqual(active.map(b => b.dataset.view), ['transactions']);
  assert.equal(active[0].getAttribute('aria-current'), 'page');
  assert.equal(tabs()[0].getAttribute('aria-current'), null);
  assert.equal(trigger.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(trigger.getAttribute('aria-controls'), 'mobileMoreBackdrop');
  // Tapping a tab delegates to the sidebar button for that view.
  tabs().find(b => b.dataset.view === 'trail').click();
  assert.equal(sources.find(b => b.dataset.view === 'trail').clicks, 1);
});

test('mobile nav restores a stored selection and migrates goals to savings', () => {
  const key = 'moneytrace_mobile_tabs_v1_local';
  const stored = loadMobileNav({ storage: { [key]: JSON.stringify(['business', 'connect', 'subscriptions', 'overview']) } });
  assert.deepEqual(stored.tabs().map(b => b.dataset.view),
    ['business', 'connect', 'subscriptions', 'overview']);
  const migrated = loadMobileNav({ storage: { [key]: JSON.stringify(['overview', 'goals', 'insights', 'transactions']) } });
  assert.deepEqual(migrated.tabs().map(b => b.dataset.view),
    ['overview', 'savings', 'insights', 'transactions']);
});

test('mobile nav upgrades the legacy stored default to the Everest default', () => {
  const key = 'moneytrace_mobile_tabs_v1_local';
  const legacy = loadMobileNav({
    storage: { [key]: JSON.stringify(['overview', 'transactions', 'insights', 'savings']) },
  });
  assert.deepEqual(legacy.tabs().map(b => b.dataset.view),
    ['overview', 'trail', 'transactions', 'insights']);
  // A deliberate custom selection is left alone.
  const custom = loadMobileNav({
    storage: { [key]: JSON.stringify(['savings', 'transactions', 'insights', 'overview']) },
  });
  assert.deepEqual(custom.tabs().map(b => b.dataset.view),
    ['savings', 'transactions', 'insights', 'overview']);
});

test('mobile nav falls back to defaults for corrupt, duplicate or unknown stored tabs', () => {
  const key = 'moneytrace_mobile_tabs_v1_local';
  for (const raw of ['not json', '["overview","overview","insights","savings"]',
    '["overview","nope","insights","savings"]', '["overview","insights"]', '"overview"']) {
    const { tabs } = loadMobileNav({ storage: { [key]: raw } });
    assert.deepEqual(tabs().map(b => b.dataset.view),
      ['overview', 'trail', 'transactions', 'insights'], raw);
  }
});

test('mobile nav never renders a dead tab for a view that is no longer available', () => {
  // 'admin' is hidden for non-admins and 'budgets' has no sidebar source at
  // all; a stored selection naming either used to render a button whose
  // click silently did nothing.
  const key = 'moneytrace_mobile_tabs_v1_local';
  const { tabs, localStorage } = loadMobileNav({
    storage: { [key]: JSON.stringify(['overview', 'admin', 'budgets', 'savings']) },
  });
  const views = tabs().map(b => b.dataset.view);
  assert.equal(views.length, 4);
  assert.equal(new Set(views).size, 4);
  assert.ok(!views.includes('admin') && !views.includes('budgets'));
  assert.equal(views[0], 'overview');
  assert.equal(views[3], 'savings');
  // Substitution is display-only: the stored preference is left untouched.
  assert.equal(localStorage.store.get(key), JSON.stringify(['overview', 'admin', 'budgets', 'savings']));
});

test('mobile More sheet lists unselected views, moves focus in and restores it on close', () => {
  const { doc, trigger, backdrop, list, closeButton, sources } = loadMobileNav();
  trigger.click();
  assert.equal(backdrop.hidden, false);
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  assert.equal(doc.activeElement, closeButton);
  assert.deepEqual(list.children.map(b => b.children[1].textContent),
    ['מחנות קבועים', 'הפסגה · חיסכון', 'חיבור חשבון', 'מחנה בסיס · עסק']);
  // Choosing an item closes the sheet and navigates via the sidebar source.
  list.children[0].click();
  assert.equal(backdrop.hidden, true);
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(sources.find(b => b.dataset.view === 'subscriptions').clicks, 1);
  // Escape closes and returns focus to the trigger; inner clicks do not close.
  trigger.click();
  backdrop.dispatch('click', { target: list });
  assert.equal(backdrop.hidden, false);
  doc.dispatch('keydown', { key: 'Escape' });
  assert.equal(backdrop.hidden, true);
  assert.equal(doc.activeElement, trigger);
});

test('mobile nav customizer rejects duplicates and saves a valid selection per user', () => {
  const env = loadMobileNav({ user: { id: 'u1' } });
  const selects = () => env.doc.querySelectorAll('[data-nav-slot]');
  assert.deepEqual(selects().map(s => s.value),
    ['overview', 'trail', 'transactions', 'insights']);
  assert.ok(selects().every(s => !s.options.some(o => o.value === 'admin')));
  const clickSave = () => env.doc.dispatch('click', {
    target: { closest: sel => (sel === '#mobileNavSave' ? {} : null) },
  });
  selects()[1].value = 'overview'; // duplicate of slot 1
  clickSave();
  assert.match(env.toasts.at(-1), /ארבעה מסכים שונים/);
  assert.equal(env.localStorage.store.has('moneytrace_mobile_tabs_v1_u1'), false);
  selects()[1].value = 'business';
  clickSave();
  assert.equal(env.localStorage.store.get('moneytrace_mobile_tabs_v1_u1'),
    JSON.stringify(['overview', 'business', 'transactions', 'insights']));
  assert.deepEqual(env.tabs().map(b => b.dataset.view),
    ['overview', 'business', 'transactions', 'insights']);
});

// --- intelligence UI --------------------------------------------------------

function cannedAnalysis(overrides = {}) {
  return {
    month: '2026-01', income: 10000, expenses: 4000, balance: 6000,
    projectedBalance: 5000, savingRate: 0.6, score: 80, label: 'מצב טוב',
    recurringMonthly: 200, daysRemaining: 10, anomalies: [], recurring: [],
    actions: [], ...overrides,
  };
}

function loadIntelligence({ storage = {}, analysis = cannedAnalysis(), business = null, now = null } = {}) {
  const calls = { analyzePersonal: [], forecast: [], analyzeBusiness: [] };
  const core = {
    analyzePersonal(input) { calls.analyzePersonal.push(input); return analysis; },
    forecastPersonal(input, when, horizon, start) {
      calls.forecast.push({ input, when, horizon, start });
      return {
        historyMonths: 2, hasStartingBalance: false, confidence: 'medium',
        averageMonthlyIncome: 9000, averageMonthlyExpenses: 5000,
        schedule: [{ month: '2026-02', income: 9000, expenses: 5000, cumulativeChange: 4000, projectedBalance: 4000 }],
      };
    },
    analyzeBusiness(data, profile) {
      calls.analyzeBusiness.push({ data, profile });
      return business || {
        name: 'עסק', income: 1, expenses: 2, net: -1, margin: null,
        openInvoices: 0, outstanding: 0, lowStock: 0, lowStockNames: [],
      };
    },
  };
  const inserted = [];
  const host = { parentElement: {}, insertAdjacentHTML: (pos, html) => inserted.push(html) };
  const head = { children: [], appendChild(el) { this.children.push(el); } };
  const doc = {
    readyState: 'complete', head, body: { appendChild() {} },
    createElement: tag => ({ tagName: tag.toUpperCase(), style: {}, click() { this.clicked = true; }, remove() {} }),
    addEventListener() {},
    querySelector(sel) {
      if (sel === '#view-overview .personal-analysis-grid') return host;
      if (sel === '#mtIntelligenceStyles') return head.children.find(c => c.id === 'mtIntelligenceStyles') || null;
      return null;
    },
  };
  const localStorage = storageStub(storage);
  const sandbox = {
    console, document: doc, localStorage,
    MoneytraceIntelligenceCore: core,
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout: () => 0,
    addEventListener() {},
    transactions: [],
  };
  if (now) {
    const fixed = now.getTime();
    sandbox.Date = class extends Date {
      constructor(...args) { super(...(args.length ? args : [fixed])); }
      static now() { return fixed; }
    };
  }
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('moneytrace-intelligence.js'), sandbox, { filename: 'moneytrace-intelligence.js' });
  return { sandbox, calls, inserted, localStorage, head };
}

test('intelligence reads budgets for the local month, not the UTC month', () => {
  // 2026-01-01 00:30 in Israel is still 2025-12-31 in UTC; the core analysis
  // uses the local month, so the UI must not hand it December's budgets.
  const now = new Date('2026-01-01T00:30:00+02:00');
  assert.equal(now.getMonth(), 0, 'precondition: local month is January');
  assert.equal(now.toISOString().slice(0, 7), '2025-12', 'precondition: UTC month is December');
  const { calls } = loadIntelligence({
    now,
    storage: { moneytrace_budgets_v1: JSON.stringify({ '2026-01': { food: 111 }, '2025-12': { food: 999 } }) },
  });
  // Budgets object was built inside the vm realm; compare structurally.
  assert.equal(JSON.stringify(calls.analyzePersonal[0].budgets), JSON.stringify({ food: 111 }));
});

test('intelligence sanitizes a corrupt forecast horizon to an offered option', () => {
  for (const [stored, expected] of [['6', 6], ['12', 12], ['5', 3], ['abc', 3], ['99', 3], [undefined, 3]]) {
    const storage = stored === undefined ? {} : { mtForecastHorizon: stored };
    const { calls, inserted } = loadIntelligence({ storage });
    assert.equal(calls.forecast[0].horizon, expected, `stored=${stored}`);
    assert.match(inserted[0], new RegExp(`<option value="${expected}" selected>`));
  }
});

test('intelligence escapes transaction and business text in rendered markup', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const { inserted } = loadIntelligence({
    analysis: cannedAnalysis({
      anomalies: [{ description: evil, category: evil, date: '2026-01-02', amount: 500, ratio: 3.25 }],
      recurring: [{ name: evil, cadence: 'חודשי', nextIn: 5, monthlyEstimate: 100 }],
      actions: [evil],
    }),
  });
  assert.ok(!inserted[0].includes('<img'), 'raw markup must not survive');
  assert.ok(inserted[0].includes('&lt;img'));
});

test('intelligence export downloads a JSON report named for the analysis month', () => {
  const blobs = [];
  const { sandbox } = loadIntelligence();
  sandbox.Blob = class { constructor(parts, opts) { blobs.push({ parts, opts }); } };
  sandbox.URL = { createObjectURL: () => 'blob:x', revokeObjectURL() {} };
  sandbox.MoneytraceIntelligence.exportReport();
  assert.equal(blobs.length, 1);
  const report = JSON.parse(blobs[0].parts[0]);
  assert.equal(report.reportType, 'monthly-financial-intelligence');
  assert.equal(report.month, '2026-01');
  assert.equal(report.summary.healthScore, 80);
});

test('intelligence is a no-op without its core module', () => {
  const sandbox = { console, addEventListener() {} };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(read('moneytrace-intelligence.js'), sandbox, { filename: 'moneytrace-intelligence.js' });
  assert.equal(sandbox.MoneytraceIntelligence, undefined);
});

test('personal-side current-month keys are local, never UTC-derived', () => {
  // Static guard for the month-boundary bug above: app.js/features.js are
  // too UI-coupled to load here, but their month keys must not regress to
  // toISOString() (UTC) while the core/coach use the local month.
  for (const file of ['app.js', 'features.js', 'moneytrace-intelligence.js']) {
    assert.ok(!/toISOString\(\)\.slice\(0,\s*7\)/.test(read(file)), file);
  }
});
