const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const menu=fs.readFileSync(path.join(root,'contextual-section-menu.js'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const worker=fs.readFileSync(path.join(root,'sw.js'),'utf8');

test('contextual menu attaches to existing views and reuses business tabs',()=>{
 assert.match(menu,/view\.matches\('\.view'\)/);
 assert.match(menu,/\.business-tabs \[data-biz-view\]/);
 assert.match(menu,/item\.button\.click\(\)/);
 assert.match(menu,/new MutationObserver/);
 assert.match(html,/contextual-section-menu\.js/);
 assert.match(worker,/\.\/contextual-section-menu\.js/);
});

test('contextual menu does not replace or modify primary and bottom navigation',()=>{
 assert.doesNotMatch(menu,/mobile-nav|sidebar|nav-item/);
 assert.match(menu,/dialog\.showModal/);
 assert.match(menu,/aria-haspopup','dialog'/);
 assert.match(menu,/scrollIntoView/);
});

test('menu labels and user content are handled safely',()=>{
 assert.match(menu,/\.textContent=item\.label/);
 assert.match(menu,/data-mt-user-content/);
 assert.match(menu,/\.business-tabs,\[role="dialog"\]/);
 assert.match(menu,/aria-expanded/);
});

