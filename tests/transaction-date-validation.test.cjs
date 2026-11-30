const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const dates = require('../date-validation.js');
const {validateTransactions}=require('../backup-restore.js');

const app = fs.readFileSync(require.resolve('../app.js'), 'utf8');
const features = fs.readFileSync(require.resolve('../features.js'), 'utf8');

test('manual transaction creation and editing use strict calendar date validation', () => {
  assert.match(app, /MoneytraceDates\.isValidIsoDate\(date\)/);
  assert.match(features, /MoneytraceDates\.isValidIsoDate\(date\)/);
  assert.equal(dates.isValidIsoDate('2026-11-11'), true);
  assert.equal(dates.isValidIsoDate('2026-02-30'), false);
  assert.equal(dates.isValidIsoDate('2026-2-1'), false);
});

test('CSV and PDF date imports accept supported formats and reject impossible dates', () => {
  assert.match(app, /function parseDate\(s\)\{return window\.MoneytraceDates\.parseImportedDate\(s\)\}/);
  assert.match(app, /invalidDateCount/);
  assert.equal(dates.parseImportedDate('2024-02-29'), '2024-02-29');
  assert.equal(dates.parseImportedDate('29/02/2024'), '2024-02-29');
  assert.equal(dates.parseImportedDate('31.12.2026'), '2026-12-31');
  assert.equal(dates.parseImportedDate('2026/12/31'), '2026-12-31');
  assert.equal(dates.parseImportedDate('31/02/2026'), null);
  assert.equal(dates.parseImportedDate('2026-02-30'), null);
  assert.equal(dates.parseImportedDate('12/31/2026'), null);
});

test('backup restore validates calendar dates rather than normalized timestamps', () => {
  const valid={id:'row-1',description:'Test',category:'Other',date:'2026-11-30',type:'expense',amount:1};
  assert.equal(validateTransactions([valid]).length,1);
  assert.throws(()=>validateTransactions([{...valid,date:'2026-02-30'}]),/invalid transaction/i);
  assert.throws(()=>validateTransactions([{...valid,date:'2026-2-3'}]),/invalid transaction/i);
});
