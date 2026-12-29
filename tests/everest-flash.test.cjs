const test=require('node:test'),assert=require('node:assert'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
test('everest flash layer wired + precached',()=>{
  assert.match(read('index.html'),/everest-fx\.js/);
  assert.match(read('sw.js'),/everest-fx\.js/);
  assert.ok(Number(read('sw.js').match(/moneytrace-release-v(\d+)/)[1])>=75);
});
test('flash css: aurora, shimmer, floating nav, reduced motion',()=>{
  const css=read('everest.css');
  for(const s of ['evAurora','evShimmer','.mobile-nav','prefers-reduced-motion','#evSnow'])assert.ok(css.includes(s),s);
});
test('fx is decoration only: no storage, no network',()=>{
  const js=read('everest-fx.js');
  assert.doesNotMatch(js,/localStorage|sessionStorage|fetch\(|XMLHttpRequest|supabase/i);
  assert.match(js,/prefers-reduced-motion/);
});
