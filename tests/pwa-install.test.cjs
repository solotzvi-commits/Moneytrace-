const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

const source=fs.readFileSync(path.join(__dirname,'..','pwa-install.js'),'utf8');
function harness({ua='Desktop',installed=false}={}){
 const windowEvents={},documentEvents={},elements={};
 for(const id of ['gateInstallApp','profileInstallApp','gateInstallStatus','profileInstallStatus'])elements[id]={hidden:false,textContent:''};
 elements.installHelpDialog={open:false,showModal(){this.open=true},close(){this.open=false},addEventListener(){}};
 const document={getElementById:id=>elements[id]||null,addEventListener:(name,fn)=>(documentEvents[name]??=[]).push(fn)};
 const window={addEventListener:(name,fn)=>windowEvents[name]=fn,matchMedia:()=>({matches:installed,addEventListener(){}}),MoneytraceLanguage:{translate:text=>text}};
 const navigator={userAgent:ua,platform:'',maxTouchPoints:0,standalone:false};
 vm.runInNewContext(source,{window,document,navigator});
 const click=async id=>{const event={target:{closest:selector=>selector.includes(`#${id}`)?elements[id]:null}};for(const handler of documentEvents.click||[])await handler(event)};
 return{window,windowEvents,documentEvents,elements,click};
}

test('install action is hidden until the browser provides its native install prompt',async()=>{
 const h=harness();assert.equal(h.elements.gateInstallApp.hidden,true);
 let prompted=0;const event={preventDefault(){},prompt:async()=>{prompted++},userChoice:Promise.resolve({outcome:'accepted'})};
 h.windowEvents.beforeinstallprompt(event);assert.equal(h.elements.gateInstallApp.hidden,false);
 await h.click('gateInstallApp');assert.equal(prompted,1);assert.equal(h.elements.gateInstallApp.hidden,true);
});

test('iPhone and iPad users receive Safari Add to Home Screen instructions',async()=>{
 const h=harness({ua:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'});
 assert.equal(h.elements.gateInstallApp.hidden,false);await h.click('gateInstallApp');
 assert.equal(h.elements.installHelpDialog.open,true);
});

test('installed standalone apps do not offer another install action',()=>{
 const h=harness({installed:true});assert.equal(h.elements.gateInstallApp.hidden,true);
 assert.equal(h.elements.profileInstallStatus.hidden,false);
 assert.equal(h.elements.profileInstallStatus.textContent,'MONEYTRACE הותקן במכשיר הזה.');
});

test('browser installation event updates the installed state',()=>{
 const h=harness();
 h.windowEvents.appinstalled();
 assert.equal(h.elements.gateInstallStatus.hidden,false);
 assert.equal(h.elements.gateInstallStatus.textContent,'MONEYTRACE הותקן במכשיר הזה.');
});

test('manifest provides Chromium icon sizes and an iOS touch icon',()=>{
 const root=path.join(__dirname,'..');
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.webmanifest'),'utf8'));
 for(const size of [192,512]){
  const icon=manifest.icons.find(entry=>entry.sizes===`${size}x${size}`&&entry.type==='image/png');
  assert.ok(icon,`missing ${size}px PNG manifest icon`);
  const bytes=fs.readFileSync(path.join(root,icon.src));
  assert.equal(bytes.toString('ascii',1,4),'PNG');assert.equal(bytes.readUInt32BE(16),size);assert.equal(bytes.readUInt32BE(20),size);
 }
 assert.match(fs.readFileSync(path.join(root,'index.html'),'utf8'),/rel="apple-touch-icon" sizes="180x180" href="assets\/icon-180\.png"/);
 assert.match(fs.readFileSync(path.join(root,'sw.js'),'utf8'),/\.\/assets\/icon-512\.png/);
});
