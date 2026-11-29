const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const profile = fs.readFileSync(require.resolve('../profile-settings.js'), 'utf8');
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');

test('the chooser and profile menu offer only separate Personal and Business modes', () => {
  assert.match(html, /data-workspace="personal"/);
  assert.match(html, /data-workspace="business"/);
  assert.doesNotMatch(html, /data-workspace="both"|data-profile-action="both"|שניהם|הצגת שני המרחבים/);
  assert.match(profile, /\['personal','business'\]\.includes\(next\)/);
});

test('saved Both preference migrates to Personal without touching either workspace data store', () => {
  assert.match(profile, /saved==='both'\?'personal':saved/);
  assert.match(profile, /if\(saved==='both'\)localStorage\.setItem\(key\(\),mode\)/);
  assert.doesNotMatch(profile, /removeItem\([^)]*(transaction|business_data|business_profile)/);
});
