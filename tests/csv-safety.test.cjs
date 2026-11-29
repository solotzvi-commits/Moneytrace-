const test = require('node:test');
const assert = require('node:assert/strict');
const csv = require('../csv-safety.js');
const fs = require('node:fs');

test('CSV cells neutralize formula prefixes including whitespace and control characters', () => {
  for (const value of ['=1+1', '+SUM(A1:A2)', '-2+3', '@SUM(A1)', '  =1+1', '\t=1+1', '\r\n@SUM(A1)']) {
    assert.equal(csv.safeCell(value), "'" + value);
  }
  assert.equal(csv.safeCell(-12.5), '-12.5');
  assert.equal(csv.safeCell('normal text'), 'normal text');
});

test('CSV encoding keeps quoting and escapes quotes after formula protection', () => {
  assert.equal(csv.encode([['name', 'amount'], ['=cmd()', 10], ['A "quoted" shop', -3]]),
    '\uFEFF"name","amount"\n"\'=cmd()","10"\n"A ""quoted"" shop","-3"');
});

test('all personal and business CSV exports use the shared safe encoder', () => {
  const app = fs.readFileSync(require.resolve('../app.js'), 'utf8');
  const business = fs.readFileSync(require.resolve('../business-mode.js'), 'utf8');
  assert.match(app, /MoneytraceCsv\.encode\(rows\)/);
  assert.equal((business.match(/MoneytraceCsv\.encode\(rows\)/g) || []).length, 2);
  assert.doesNotMatch(app + business, /const csv='\\uFEFF'\+rows\.map/);
});
