const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

test('README documents current sync, team and import capabilities', () => {
  const readme = read('README.md');
  assert.match(readme, /Windows-1255/);
  assert.match(readme, /הזמנת חברי צוות/);
  assert.match(readme, /מחיקת הנתונים מהמכשיר/);
  assert.match(readme, /Capacitor 8/);
  assert.match(readme, /node --test tests\/\*\.test\.cjs/);
  assert.match(readme, /supabase test db --local/);
});

test('README architecture link resolves to a real module map', () => {
  const readme = read('README.md');
  assert.match(readme, /docs\/ARCHITECTURE\.md/);
  const arch = read(path.join('docs', 'ARCHITECTURE.md'));
  for (const name of [
    'app.js', 'business-mode.js', 'business-ui-helpers.js',
    'business-forms.js', 'business-render-sections.js', 'statement-import.js',
    'personal-transaction-sync.js', 'supabase/migrations/'
  ]) {
    assert.ok(arch.includes(name), `ARCHITECTURE.md should mention ${name}`);
  }
});

test('Hebrew guides no longer claim business data is local-only', () => {
  for (const name of ['BUSINESS_MODE_GUIDE_HE.md', 'SECURITY_HARDENING_HE.md']) {
    const guide = read(name);
    assert.doesNotMatch(guide, /אינם מסתנכרנים/, name);
    assert.doesNotMatch(guide, /\\n/, `${name} should not contain literal \\n escapes`);
  }
  assert.doesNotMatch(read('SECURITY_HARDENING_HE.md'), /גרסה v22/);
});
