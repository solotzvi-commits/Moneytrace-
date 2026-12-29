const test=require('node:test'),assert=require('node:assert'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');

// 2026-12-29: Tzvi — "all of these bubbles look so ai". The flash layer
// (aurora, snow, shimmer, glass tilt, floating pill) is gone. The design
// is a printed Everest survey sheet: paper, ink, hairline rules.
test('survey sheet wired + precached, flash fx unloaded',()=>{
  assert.match(read('index.html'),/everest\.css/);
  assert.match(read('sw.js'),/everest\.css/);
  assert.doesNotMatch(read('index.html'),/everest-fx\.js/);
  assert.doesNotMatch(read('sw.js'),/everest-fx\.js/);
  assert.ok(Number(read('sw.js').match(/moneytrace-release-v(\d+)/)[1])>=76);
});
test('no AI bubbles: no glass, glow, shimmer, aurora, snow, emoji art',()=>{
  const css=read('everest.css')+read('money-trail.css');
  for(const s of ['evAurora','evShimmer','#evSnow','🏔️','backdrop-filter:blur','background-clip:text'])
    assert.ok(!css.includes(s),s);
  assert.match(css,/--ev-paper:#f3eee2/);
  assert.match(css,/border-top:2px solid var\(--ev-ink\)/);
  assert.match(css,/\.mobile-nav\{left:0;right:0;bottom:0;border-radius:0/);
});
test('hero balance in normal flow, nothing overlays it; media pinned',()=>{
  const css=read('everest.css');
  assert.match(css,/\.personal-balance-panel::before,\.personal-balance-panel::after\{content:none!important\}/);
  assert.match(css,/\.personal-balance-top,\.personal-balance-value,\.personal-balance-foot\{position:static/);
  assert.match(css,/video\{display:block;position:static\}/);
  // No <video> exists in the app: the screenshot rectangle was an OS
  // picture-in-picture window from another app, not Moneytrace UI.
  assert.doesNotMatch(read('index.html'),/<video/);
});
test('stillness + reduced motion respected',()=>{
  assert.match(read('everest.css'),/prefers-reduced-motion/);
  assert.match(read('everest.css'),/\.view\.active>\*\{animation:none!important\}/);
});
