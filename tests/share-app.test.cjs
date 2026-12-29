const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const share=fs.readFileSync(path.join(root,'share-app.js'),'utf8');
const worker=fs.readFileSync(path.join(root,'sw.js'),'utf8');
const language=fs.readFileSync(path.join(root,'language.js'),'utf8');

test('share actions are available before and after sign-in',()=>{
 assert.match(html,/id="gateShareApp"/);
 assert.match(html,/id="profileShareApp"/);
 assert.match(html,/<script src="share-app\.js"><\/script>/);
});

test('sharing uses the canonical public app URL without forwarding session or invite query data',()=>{
 assert.match(share,/const APP_URL='https:\/\/solotzvi-commits\.github\.io\/Moneytrace-\/'/);
 assert.doesNotMatch(share,/location\.(search|href|hash)/);
 assert.match(share,/navigator\.share/);
 assert.match(share,/navigator\.clipboard\?\.writeText/);
});

test('share module is precached and the service worker cache is versioned',()=>{
 assert.ok(Number(worker.match(/moneytrace-release-v(\d+)/)[1])>=73,'cache at least v73');
 assert.match(worker,/\.\/share-app\.js/);
});

test('share labels have Hebrew and English translations',()=>{
 assert.match(language,/'שתף את MONEYTRACE':'Share MONEYTRACE'/);
 assert.match(language,/'קישור MONEYTRACE הועתק\.':'MONEYTRACE link copied\.'/);
});
