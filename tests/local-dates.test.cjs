'use strict';
// Pin the timezone before any Date is constructed: the bug under test only
// exists east of UTC, where UTC "today" lags the local calendar date.
process.env.TZ = 'Asia/Jerusalem';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dates = require('../date-validation.js');
const helpers = require('../business-ui-helpers.js');
const accounting = require('../business-accounting-core.js');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('localDateKey/localMonthKey use the local calendar, not UTC', () => {
  // 2026-01-01 00:30 in Israel is still 2025-12-31 in UTC.
  const now = new Date('2026-01-01T00:30:00+02:00');
  assert.equal(now.toISOString().slice(0, 10), '2025-12-31', 'precondition: UTC date lags');
  assert.equal(dates.localDateKey(now), '2026-01-01');
  assert.equal(dates.localMonthKey(now), '2026-01');
  assert.equal(dates.localDateKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(dates.localDateKey(new Date('not a date')), null);
  assert.equal(dates.localDateKey('2026-01-01'), null);
  assert.equal(dates.localMonthKey(new Date('not a date')), null);
});

test('localDateKeyAfterDays moves by calendar days across DST and year ends', () => {
  // Israel springs forward on 2026-03-27; +7 calendar days from Mar 26 is
  // Apr 2 regardless of the missing hour.
  assert.equal(dates.localDateKeyAfterDays(7, new Date(2026, 2, 26, 0, 30)), '2026-04-02');
  // Falls back on 2026-10-25.
  assert.equal(dates.localDateKeyAfterDays(7, new Date(2026, 9, 24, 0, 30)), '2026-10-31');
  assert.equal(dates.localDateKeyAfterDays(1, new Date(2026, 11, 31, 23, 30)), '2027-01-01');
  assert.equal(dates.localDateKeyAfterDays(-1, new Date(2026, 0, 1, 0, 30)), '2025-12-31');
  assert.equal(dates.localDateKeyAfterDays('x', new Date()), null);
  assert.equal(dates.localDateKeyAfterDays(7, new Date('not a date')), null);
});

test('business helpers today/month/dateAfterDays are local', () => {
  assert.equal(helpers.today(), dates.localDateKey());
  assert.equal(helpers.month(), dates.localMonthKey());
  assert.equal(helpers.dateAfterDays(7, new Date(2026, 2, 26, 0, 30)), '2026-04-02');
});

test('journal reversal defaults to the local date', () => {
  const entry = {
    id: 'J1',
    date: '2026-01-01',
    memo: 'Sale',
    lines: [
      { account: '1000', debit: 100, credit: 0 },
      { account: '4000', debit: 0, credit: 100 },
    ],
  };
  const reversal = accounting.reverseJournal(entry, 'Correction');
  assert.equal(reversal.date, dates.localDateKey());
  // An explicit date still wins.
  assert.equal(accounting.reverseJournal(entry, 'Correction', '2026-02-02').date, '2026-02-02');
});

test('no "today" is derived from UTC anywhere in the app', () => {
  // The remaining toISOString().slice(0,10) uses are date-only validation
  // (parsing YYYY-MM-DDT00:00:00Z and comparing) and the savings legacy-id
  // recognition in features.js; both are correct as UTC. Everything that
  // means "today" must go through the local helper.
  const todayFiles = [
    'app.js',
    'business-ui-helpers.js',
    'business-render-sections.js',
    'moneytrace-4.0-security.js',
  ];
  for (const file of todayFiles) {
    assert.ok(!/toISOString\(\)\.slice\(0,\s*10\)/.test(read(file)), file);
  }
  assert.match(read('app.js'), /MoneytraceDates\.localDateKey\(\)/);
  assert.match(read('business-accounting-legacy-import.js'), /options\.today\|\|localToday\(\)/);
  assert.match(read('business-accounting-core.js'), /date:date\|\|localToday\(\)/);
  assert.match(read('business-render-sections.js'), /dateAfterDays\(7\)/);
});

test('savings week processing recognises the pre-fix UTC week id', () => {
  // Before the fix the processed-week id was the UTC key of local Monday
  // midnight (the preceding Sunday in Israel). If that id is not recognised
  // after deploy, the same week is credited to the savings pool twice.
  const features = read('features.js');
  assert.match(features, /const dayKey=d=>window\.MoneytraceDates\.localDateKey\(d\)/);
  assert.match(features, /stored===start\.toISOString\(\)\.slice\(0,10\)/);
  assert.match(features, /setItem\('moneytrace_last_processed_week_v1',id\);return;/);
});
