const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

test('accounting journal storage notice reflects Business Mode workspace cloud sync', () => {
  const source = fs.readFileSync(require.resolve('../business-mode.js'), 'utf8');
  assert.match(source, /יומן הנהלת החשבונות הוא חלק מנתוני סביבת העסק/);
  assert.match(source, /כשהסנכרון פעיל הוא מסונכרן לענן/);
  assert.match(source, /עד לקבלת אישור מהענן השינויים נשמרים בעותק המקומי ובהמתנה לסנכרון/);
  assert.doesNotMatch(source, /הנתונים נשמרים כרגע מקומית במכשיר זה/);
});
