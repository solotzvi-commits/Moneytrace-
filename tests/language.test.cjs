const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

const source=fs.readFileSync(path.join(__dirname,'..','language.js'),'utf8');

function createHarness(values=new Map()){
 const textNodes=[];
 const elements=[];
 const htmlAttrs=new Map();
 const html={nodeType:1,lang:'',dir:'rtl',children:[],querySelectorAll:()=>elements,getAttribute:name=>htmlAttrs.has(name)?htmlAttrs.get(name):null,setAttribute:(name,value)=>htmlAttrs.set(name,value)};
 const gate={dir:'rtl'};
 const body={nodeType:1,children:[],querySelectorAll:()=>[]};
 const document={
  documentElement:html,body,title:'',
  getElementById:id=>id==='loginGate'?gate:null,
  addEventListener(){},
  createTreeWalker(root){let index=0;return{nextNode(){return root===html?textNodes[index++]:null}}}
 };
 const storage={getItem:key=>values.has(key)?values.get(key):null,setItem:(key,value)=>values.set(key,String(value))};
 const window={dispatchEvent(){}};
 const context={window,document,localStorage:storage,CustomEvent:function(type,init){this.type=type;this.detail=init?.detail},MutationObserver:undefined};
 vm.runInNewContext(source,context,{filename:'language.js'});
 return{api:window.MoneytraceLanguage,html,gate,storage,textNodes,elements};
}

test('existing devices default to Hebrew and set RTL document direction',()=>{
 const h=createHarness();
 assert.equal(h.api.getLanguage(),'he');
 assert.equal(h.html.lang,'he');
 assert.equal(h.html.dir,'rtl');
 assert.equal(h.gate.dir,'rtl');
});

test('saved English preference survives a page reload',()=>{
 const values=new Map();
 const first=createHarness(values);
 assert.equal(first.api.setLanguage('en'),true);
 const afterReload=createHarness(values);
 assert.equal(afterReload.api.getLanguage(),'en');
 assert.equal(afterReload.html.lang,'en');
 assert.equal(afterReload.html.dir,'ltr');
 assert.equal(afterReload.gate.dir,'ltr');
});

test('English translates interface labels while leaving marked user content unchanged',()=>{
 const h=createHarness();
 const uiElement={closest:()=>null};
 const dataElement={closest:selector=>selector.includes('[data-mt-user-content]')?dataElement:null};
 const uiText={nodeType:3,nodeValue:'הגדרות האפליקציה',parentElement:uiElement};
 const userText={nodeType:3,nodeValue:'הוצאות של דני',parentElement:dataElement};
 h.textNodes.push(uiText,userText);
 h.api.setLanguage('en');
 assert.equal(uiText.nodeValue,'App settings');
 assert.equal(userText.nodeValue,'הוצאות של דני');
 h.api.setLanguage('he');
 assert.equal(uiText.nodeValue,'הגדרות האפליקציה');
 assert.equal(userText.nodeValue,'הוצאות של דני');
 h.api.setLanguage('en');
 assert.equal(h.api.translate('הפרטיות שלך חשובה'),'Your privacy matters');
 assert.match(h.api.translate('נשמר במכשיר; הסנכרון ממתין לחיבור'),/Saved on this device/);
});

test('form placeholders change with the selected language',()=>{
 const h=createHarness();
 const attrs=new Map([['placeholder','לפחות 8 תווים']]);
 const input={nodeType:1,getAttribute:name=>attrs.has(name)?attrs.get(name):null,setAttribute:(name,value)=>attrs.set(name,value)};
 h.elements.push(input);
 h.api.setLanguage('en');
 assert.equal(attrs.get('placeholder'),'At least 8 characters');
 h.api.setLanguage('he');
 assert.equal(attrs.get('placeholder'),'לפחות 8 תווים');
});

test('language changes reject unsupported values and preserve the existing choice',()=>{
 const h=createHarness();
 assert.equal(h.api.setLanguage('en'),true);
 assert.equal(h.api.setLanguage('fr'),false);
 assert.equal(h.api.getLanguage(),'en');
 assert.equal(h.storage.getItem(h.api.key),'en');
});

test('passkey security UI translates and keeps the selected document direction',()=>{
 const h=createHarness();
 h.api.setLanguage('en');
 assert.equal(h.api.translate('דרישת אימות מחדש לפתיחת MONEYTRACE במכשיר הזה'),'Require sign-in again to open MONEYTRACE on this device');
 assert.equal(h.api.translate('התחברות עם מפתח גישה / ביומטריה'),'Sign in with passkey / biometrics');
 assert.equal(h.html.dir,'ltr');
 h.api.setLanguage('he');
 assert.equal(h.html.dir,'rtl');
});

test('PWA and password visibility controls translate in English and Hebrew',()=>{
 const h=createHarness();
 h.api.setLanguage('en');
 assert.equal(h.api.translate('התקנת MONEYTRACE'),'Install MONEYTRACE');
 assert.equal(h.api.translate('הצגת סיסמה'),'Show password');
 assert.equal(h.api.translate('הסתרת סיסמה'),'Hide password');
 assert.equal(h.api.translate('התקנת MONEYTRACE ב-iPhone או iPad'),'Install MONEYTRACE on iPhone or iPad');
 h.api.setLanguage('he');
 assert.equal(h.api.translate('הצגת סיסמה'),'הצגת סיסמה');
 assert.equal(h.html.dir,'rtl');
});

test('section menu labels translate in both languages while language changes keep RTL and LTR',()=>{
 const h=createHarness();
 assert.equal(h.api.translate('Section menu'),'תפריט מקטע');
 h.api.setLanguage('en');
 assert.equal(h.api.translate('פתיחת תפריט מקטע'),'Open section menu');
 assert.equal(h.api.translate('מודולים עסקיים'),'Business modules');
 assert.equal(h.api.translate('מקטעים בעמוד'),'Sections on this page');
 assert.equal(h.html.dir,'ltr');
 h.api.setLanguage('he');
 assert.equal(h.api.translate('Section menu'),'תפריט מקטע');
 assert.equal(h.html.dir,'rtl');
});

test('additional dynamic assistant and security text has English translations',()=>{
 const h=createHarness();h.api.setLanguage('en');
 assert.equal(h.api.translate('שאל אותי משהו על הכסף שלך…'),'Ask me something about your money…');
 assert.equal(h.api.translate('היעד הושג!'),'Goal reached!');
 assert.equal(h.api.translate('הדף אינו נטען בהקשר מאובטח'),'This page is not loaded in a secure context');
 assert.equal(h.api.translate('הסיסמה עודכנה בהצלחה.'),'Password updated successfully.');
});

test('business sync statuses are localized when generated dynamically in either language',()=>{
 const h=createHarness();
 assert.equal(h.api.translate('Synced to cloud'),'סונכרן לענן');
 assert.equal(h.api.translate('Cloud sync unavailable'),'סנכרון ענן אינו זמין');
 h.api.setLanguage('en');
 assert.equal(h.api.translate('סונכרן לענן'),'Synced to cloud');
 assert.equal(h.api.translate('מוכן לסנכרון'),'Ready to sync');
});
