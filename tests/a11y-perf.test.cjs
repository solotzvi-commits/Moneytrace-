const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const html = read('index.html');

test('every visible form control in index.html has an accessible name', () => {
  const labelFors = new Set([...html.matchAll(/<label[^>]*\bfor="([^"]+)"/g)].map(m => m[1]));
  const wrapped = new Set();
  for (const label of html.matchAll(/<label\b[^>]*>(.*?)<\/label>/gs)) {
    const control = label[1].match(/<(?:input|select|textarea)\b[^>]*(?:id="([^"]+)"|name="([^"]+)")/);
    if (control) wrapped.add(control[1] || `name:${control[2]}`);
  }
  for (const m of html.matchAll(/<(input|select|textarea)\b([^>]*)>/g)) {
    const attrs = m[2];
    if (/\bhidden\b/.test(attrs) || /type="hidden"/.test(attrs)) continue;
    const id = attrs.match(/id="([^"]+)"/)?.[1];
    const name = attrs.match(/name="([^"]+)"/)?.[1];
    const named = (id && labelFors.has(id)) || wrapped.has(id || `name:${name}`) ||
      /aria-label="[^"]+"/.test(attrs) || /aria-labelledby="[^"]+"/.test(attrs);
    assert.ok(named, `${m[1]} ${id || name || attrs} has no label or aria-label`);
  }
});

test('every button declares its type and icon-only buttons are labelled', () => {
  for (const m of html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/gs)) {
    assert.match(m[1], /type="(?:button|submit)"/, `button without type: ${m[0].slice(0, 80)}`);
    let text = '';
    for (let i = 0, inTag = false; i < m[2].length; i++) {
      if (m[2][i] === '<') inTag = true;
      else if (m[2][i] === '>') inTag = false;
      else if (!inTag) text += m[2][i];
    }
    text = text.trim();
    if (text.length <= 2) {
      assert.match(m[1], /aria-label="[^"]+"/, `icon-only button without aria-label: ${m[0].slice(0, 80)}`);
    }
  }
});

test('overlay surfaces declare dialog semantics with a labelled heading', () => {
  for (const titleId of ['transactionModalTitle', 'workspaceChooserTitle', 'settingsTitle']) {
    assert.ok(html.includes(`aria-labelledby="${titleId}"`), `dialog labelled by ${titleId}`);
    assert.ok(html.includes(`id="${titleId}"`), `heading ${titleId} exists`);
  }
  assert.equal((html.match(/role="dialog" aria-modal="true"/g) || []).length >= 3, true);
});

test('app-shell keeps aria-current and dialog keyboard behavior in sync', () => {
  const shell = read('app-shell.js');
  assert.match(shell, /setAttribute\('aria-current', 'page'\)/);
  assert.match(shell, /removeAttribute\('aria-current'\)/);
  for (const id of ['modal', 'settingsOverlay', 'workspaceChooser']) {
    assert.ok(shell.includes(`id: '${id}'`), `dialog handling for ${id}`);
  }
  assert.match(shell, /event\.key === 'Escape'/);
  assert.match(shell, /event\.key !== 'Tab'/);
  assert.match(shell, /returnFocusTo\.focus\(\)/);
});

test('first paint preconnects to the script CDN and the Supabase origin', () => {
  assert.ok(html.includes('<link rel="preconnect" href="https://cdn.jsdelivr.net">'));
  assert.match(html, /<link rel="preconnect" href="https:\/\/[a-z0-9]+\.supabase\.co" crossorigin>/);
});

test('icon-only touch targets reach 44px', () => {
  const css = read('app-polish.css');
  assert.match(css, /#mainApp \.avatar\{width:44px;height:44px\}/);
  assert.match(css, /\.modal-close\{min-width:44px;min-height:44px/);
});

test('no render-blocking font @import that the CSP would block anyway', () => {
  // CSP is style-src 'self' / font-src 'self' data:, so a Google Fonts
  // @import can never load; it only costs a blocked request on first paint.
  assert.ok(!read('styles.css').includes('@import'));
  assert.match(html, /style-src 'self' 'unsafe-inline'/);
  assert.match(html, /font-src 'self' data:/);
});
