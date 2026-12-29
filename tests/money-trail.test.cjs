'use strict';
// השביל (The Trail): integrated home + business module. Pure analysis is
// unit-tested with synthetic fixtures; static guards keep it wired into the
// existing app (overview + business dashboard, existing transaction data,
// precached) instead of becoming a separate app.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const { analyze, answerQuestion, businessEntriesToTransactions } = require('../money-trail.js');

const NOW = new Date(2026, 11, 29); // 29 Dec 2026, local
const tx = (date, description, amount, type = 'expense', category = 'אוכל') =>
  ({ id: date + description + amount, date, description, amount, type, category });

test('trail walks the month: stops, running balance, first income', () => {
  const rows = [
    tx('2026-12-01', 'משכורת', 3000, 'income', 'משכורת'),
    tx('2026-12-03', 'שופרסל', 184),
    tx('2026-12-03', 'אוטובוס', 16, 'expense', 'תחבורה'),
    tx('2026-12-10', 'שכר דירה', 1500, 'expense', 'דיור')
  ];
  const a = analyze(rows, NOW);
  assert.equal(a.income, 3000);
  assert.equal(a.expenses, 1700);
  assert.equal(a.balance, 1300);
  assert.deepEqual(a.stops.map(s => s.day), [1, 3, 10]);
  assert.deepEqual(a.stops.map(s => s.balanceAfter), [3000, 2800, 1300]);
  assert.equal(a.firstIncome.name, 'משכורת');
  assert.equal(a.leak, null);
});

test('a merchant returning 3+ times is the leak, with a suggested limit', () => {
  const rows = [tx('2026-12-01', 'משכורת', 3000, 'income', 'משכורת')];
  for (let i = 0; i < 9; i++) rows.push(tx('2026-12-' + String(2 + i * 3).padStart(2, '0'), 'וולט', 68));
  rows.push(tx('2026-12-05', 'שופרסל', 184));
  const a = analyze(rows, NOW);
  assert.equal(a.leak.name, 'וולט');
  assert.equal(a.leak.count, 9);
  assert.equal(a.leak.total, 612);
  assert.equal(a.leak.suggestedLimit, 280);
  assert.equal(a.leak.saving, 332);
});

test('empty month and other months produce an empty trail, not fake data', () => {
  const a = analyze([tx('2026-11-15', 'וולט', 68)], NOW);
  assert.equal(a.transactions.length, 0);
  assert.equal(a.balance, 0);
  assert.deepEqual(a.stops, []);
  assert.equal(a.leak, null);
});

test('ask the trail answers from the user transactions only', () => {
  const rows = [
    tx('2026-12-28', 'וולט', 68), tx('2026-12-27', 'שופרסל', 120),
    tx('2026-12-26', 'נטפליקס', 45, 'expense', 'מנויים'),
    tx('2026-12-01', 'ישן', 999)
  ];
  const week = answerQuestion(rows, 'איפה הכסף נעלם השבוע?', NOW);
  assert.equal(week.total, 233);
  assert.equal(week.parts[0].name, 'אוכל');
  const subs = answerQuestion(rows, 'כמה על מנויים החודש?', NOW);
  assert.equal(subs.total, 45);
  assert.equal(subs.wanted, 'מנויים');
});

test('business entries map onto the same trail analysis', () => {
  const entries = [
    { id: '1', date: '2026-12-02', kind: 'income', title: 'לקוח א', category: 'מכירות', amount: 5000 },
    { id: '2', date: '2026-12-04', kind: 'expense', title: 'ספק חומרים', category: 'ספקים', amount: 900 },
    { id: '3', date: '2026-12-11', kind: 'expense', title: 'ספק חומרים', category: 'ספקים', amount: 900 },
    { id: '4', date: '2026-12-18', kind: 'expense', title: 'ספק חומרים', category: 'ספקים', amount: 900 }
  ];
  const a = analyze(businessEntriesToTransactions(entries), NOW);
  assert.equal(a.balance, 2300);
  assert.equal(a.leak.name, 'ספק חומרים');
  assert.equal(a.leak.total, 2700);
});

test('trail is integrated into the existing app, Everest backdrop included', () => {
  const index = read('index.html');
  const sw = read('sw.js');
  const js = read('money-trail.js');
  const css = read('money-trail.css');
  assert.match(index, /href="money-trail\.css"/);
  assert.match(index, /src="money-trail\.js"/);
  assert.match(sw, /'\.\/money-trail\.css'/);
  assert.match(sw, /'\.\/money-trail\.js'/);
  assert.ok(Number(sw.match(/moneytrace-release-v(\d+)/)[1]) >= 73, 'cache bumped for trail');
  // Existing data sources, no parallel transaction store.
  assert.match(js, /typeof transactions !== 'undefined'/);
  assert.match(js, /moneytrace_business_data_v1_user_/);
  assert.match(js, /moneytrace_business_snapshot_v2_business_/);
  assert.doesNotMatch(js, /setItem\([^)]*transactions/);
  // Mounted in overview and on the business dashboard.
  assert.match(js, /#view-overview/);
  assert.match(js, /#businessRoot/);
  assert.match(js, /business-dashboard-head/);
  // Everest: contour rings + ridge + summit, scrubber, leak stamp, ask.
  assert.match(js, /mt-trail-contour/);
  assert.match(js, /mt-trail-ridge/);
  assert.match(css, /repeating-radial-gradient/);
  assert.match(js, /data-mt-trail-range/);
  assert.match(js, /data-mt-trail-limit/);
  assert.match(js, /data-mt-trail-q/);
  // User content is escaped / marked, never injected raw.
  assert.match(js, /data-mt-user-content/);
});
