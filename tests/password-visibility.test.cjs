const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

const source=fs.readFileSync(path.join(__dirname,'..','password-visibility.js'),'utf8');

test('password visibility changes only the input type and accessible toggle state',()=>{
 const window={addEventListener(){},MoneytraceLanguage:{translate:text=>text==='הצגת סיסמה'?'Show password':text==='הסתרת סיסמה'?'Hide password':text}};
 vm.runInNewContext(source,{window,document:{querySelectorAll:()=>[],querySelector(){},documentElement:{},},MutationObserver:undefined});
 const input={type:'password'},attrs=new Map(),button={dataset:{},setAttribute:(key,value)=>attrs.set(key,value),querySelector:()=>null};
 window.MoneytracePasswordVisibility.setVisible(input,button,true);
 assert.equal(input.type,'text');assert.equal(attrs.get('aria-label'),'Hide password');assert.equal(attrs.get('aria-pressed'),'true');
 window.MoneytracePasswordVisibility.setVisible(input,button,false);
 assert.equal(input.type,'password');assert.equal(attrs.get('aria-label'),'Show password');assert.equal(attrs.get('aria-pressed'),'false');
});

test('static sign-in and dynamically added password fields are enhanced',()=>{
 const inputs=[],listeners={},observerHolder={};
 const document={documentElement:{},querySelectorAll:()=>inputs,createElement:tag=>({tag,dataset:{},attrs:{},children:[],classList:{},setAttribute(k,v){this.attrs[k]=v},addEventListener(k,v){this.listeners??={};this.listeners[k]=v},appendChild(node){this.children.push(node);node.parentNode=this},querySelector(selector){return selector==='svg'?this.children.find(child=>child.tag==='svg'):null}}),createElementNS:(ns,tag)=>({tag,setAttribute(){}})};
 const window={addEventListener:(name,fn)=>listeners[name]=fn};
 class Observer{constructor(callback){observerHolder.callback=callback}observe(){}}
 function makeInput(id){
  const input={id,type:'password',dataset:{},parentNode:{insertBefore(wrapper){input.parentNode=wrapper},},};
  input.parentNode.appendChild=()=>{};
  const query=document.querySelectorAll;document.querySelectorAll=()=>[...inputs];inputs.push(input);return input;
 }
 window.MutationObserver=Observer;vm.runInNewContext(source,{window,document,MutationObserver:Observer});
 const dynamic=makeInput('mtNewPassword');observerHolder.callback([{addedNodes:[{nodeType:1,querySelectorAll:()=>[dynamic]}]}]);
 assert.equal(dynamic.dataset.passwordVisibility,'ready');assert.equal(dynamic.parentNode.className,'password-field');
 const button=dynamic.parentNode.children[1];assert.equal(button.type,'button');assert.equal(button.attrs['aria-pressed'],'false');
 button.listeners.click();assert.equal(dynamic.type,'text');assert.equal(button.attrs['aria-pressed'],'true');
 button.listeners.click();assert.equal(dynamic.type,'password');assert.equal(button.attrs['aria-pressed'],'false');
 assert.match(fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8'),/id="gatePassword" type="password"/);
 assert.match(fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8'),/id="authPassword" type="password"/);
 assert.match(fs.readFileSync(path.join(__dirname,'..','moneytrace-4.0-security.js'),'utf8'),/id="mtNewPasswordAgain" type="password"/);
});
