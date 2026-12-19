'use strict';
// The service worker precache must cover every same-origin script/style the
// app can load — eager (index.html) and lazy (feature-loader groups) — or a
// first-ever offline open of that view fails. Before this guard, 12 files
// were missing, including eager passkey-auth.js and the whole business
// cloud/ledger/shared-workspace lazy group.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function precachedAssets() {
  const sw = read('sw.js');
  const block = sw.match(/const ASSETS=\[([\s\S]*?)\];/);
  assert.ok(block, 'sw.js defines an ASSETS array');
  return [...block[1].matchAll(/'(\.\/[^']*)'/g)].map(m => m[1].slice(2));
}

test('every eager script/style in index.html is precached', () => {
  const assets = new Set(precachedAssets());
  const eager = [...read('index.html').matchAll(/(?:src|href)="([^"#]+)"/g)]
    .map(m => m[1])
    .filter(ref => !ref.startsWith('http') && /\.(js|css)$/.test(ref));
  assert.ok(eager.length >= 20, 'index.html eager refs found');
  assert.deepEqual(eager.filter(ref => !assets.has(ref)), []);
});

test('every lazy feature-loader script is precached', () => {
  const assets = new Set(precachedAssets());
  const loader = read('js/runtime/feature-loader.js');
  const lazy = [...new Set(
    [...loader.matchAll(/'([a-z0-9_.-]+\.js)'/g)].map(m => m[1])
  )];
  assert.ok(lazy.length >= 15, 'feature-loader lazy refs found');
  assert.deepEqual(lazy.filter(ref => !assets.has(ref)), []);
});

test('precached scripts/styles exist on disk and are not duplicated', () => {
  const assets = precachedAssets();
  assert.equal(new Set(assets).size, assets.length, 'no duplicate ASSETS entries');
  const missing = assets
    .filter(ref => /\.(js|css)$/.test(ref))
    .filter(ref => !fs.existsSync(path.join(root, ref)));
  assert.deepEqual(missing, []);
});

test('cache version is bumped past the pre-precache release', () => {
  const match = read('sw.js').match(/moneytrace-release-v(\d+)/);
  assert.ok(match, 'cache name carries a version');
  assert.ok(Number(match[1]) >= 72, 'cache version at least v72');
});
