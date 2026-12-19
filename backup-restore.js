/* Versioned local backup format and validation. This module never contacts a server. */
(()=>{'use strict';
const FORMAT='MONEYTRACE_BACKUP',VERSION=1,MAX_TRANSACTIONS=20000,MAX_KEYS=40;
// A backup only ever mirrors localStorage (a few MB per origin), so anything
// far above that is not a backup this app produced. Caps below bound the
// work a crafted file can make restore/render do, without rejecting data
// the app itself can store.
const MAX_BACKUP_CHARS=10*1024*1024,MAX_STORAGE_CHARS=8*1024*1024;
const MAX_DEPTH=16,MAX_NODES=250000,MAX_STRING=20000,MAX_ARRAY=20000,MAX_OBJECT_KEYS=500;
const FIXED_KEYS=[
 'moneytrace_transactions_v1','moneytrace_budgets_v1','moneytrace_goals_v1',
 'moneytrace_savings_pool_v1','moneytrace_savings_ledger_v1','moneytrace_savings_destination_v1',
 'moneytrace_last_processed_week_v1','moneytrace_ui_language_v1','mt_bank_balance','mt_month_limit','mt_challenge_goal'
];
const SCOPED_NAMES=['transactions','business_data','business_profile','business_pending_sync','preferences','workspace'];
const scopedKey=(name,id)=>`moneytrace_${name}_v1_user_${id||'local'}`;
const preferenceKey=(name,id)=>`moneytrace_${name}_v1_${id||'local'}`;
const allowedScoped=key=>SCOPED_NAMES.some(name=>new RegExp(`^moneytrace_${name}_v1_user_[^\\s]+$`).test(key))||['preferences','workspace'].some(name=>new RegExp(`^moneytrace_${name}_v1_(?!user_)[^\\s]+$`).test(key));
const fail=(he,en)=>new Error(typeof window==='undefined'||window.MoneytraceLanguage?.getLanguage()==='en'?en:he);
function knownKey(key){return FIXED_KEYS.includes(key)||allowedScoped(key)}
function parseStored(value){if(typeof value==='string'){try{return JSON.parse(value)}catch{return value}}return value}
function validDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const [y,m,d]=value.split('-').map(Number),date=new Date(Date.UTC(y,m-1,d));
 return date.getUTCFullYear()===y&&date.getUTCMonth()===m-1&&date.getUTCDate()===d;
}
function validCategoryName(value){
 // Category names are rendered in the UI; reject HTML metacharacters and
 // control characters so a crafted backup cannot plant markup. Hebrew and
 // other plain-text names (including spaces and punctuation) stay valid.
 return typeof value==='string'&&value.trim().length>=1&&value.trim().length<=50&&!/[<>&"'\u0000-\u001f\u007f]/.test(value);
}
const hasControl=value=>/[\u0000-\u001f\u007f]/.test(value);
// Amounts are stored as numbers; numeric strings from older backups stay
// valid, but booleans/arrays/hex/exponent strings must not coerce through.
function strictNumber(value){
 if(typeof value==='number')return Number.isFinite(value)?value:null;
 if(typeof value==='string'&&/^-?\d+(\.\d+)?$/.test(value)){const n=Number(value);return Number.isFinite(n)?n:null}
 return null;
}
function amountIn(value,min,max){const n=strictNumber(value);return n!==null&&n>=min&&n<=max}
// Generic structural safety for nested backup data (business records,
// preferences, transaction extra fields): bounded depth/size, no prototype
// keys, no non-JSON values or cycles that would explode later merges.
function assertSafeDeep(value,state={nodes:0},depth=0){
 if(++state.nodes>MAX_NODES||depth>MAX_DEPTH)throw fail('הגיבוי מכיל נתונים מקוננים או גדולים מדי. הנתונים לא שונו.','Backup contains data that is nested or large beyond supported limits. No data was changed.');
 if(value===null||typeof value==='boolean')return;
 if(typeof value==='number'){if(!Number.isFinite(value))throw fail('הגיבוי מכיל מספר לא תקין. הנתונים לא שונו.','Backup contains an invalid number. No data was changed.');return}
 if(typeof value==='string'){if(value.length>MAX_STRING)throw fail('הגיבוי מכיל טקסט ארוך מדי. הנתונים לא שונו.','Backup contains text beyond supported limits. No data was changed.');return}
 if(Array.isArray(value)){
  if(value.length>MAX_ARRAY)throw fail('הגיבוי מכיל רשימה גדולה מדי. הנתונים לא שונו.','Backup contains a list beyond supported limits. No data was changed.');
  for(const item of value)assertSafeDeep(item,state,depth+1);
  return;
 }
 if(typeof value==='object'){
  const keys=Object.keys(value);
  if(keys.length>MAX_OBJECT_KEYS)throw fail('הגיבוי מכיל אובייקט גדול מדי. הנתונים לא שונו.','Backup contains an object beyond supported limits. No data was changed.');
  for(const key of keys){
   if(key==='__proto__'||key==='constructor'||key==='prototype'||key.length>200||hasControl(key))throw fail('הגיבוי מכיל שם שדה לא תקין. הנתונים לא שונו.','Backup contains an invalid field name. No data was changed.');
   assertSafeDeep(value[key],state,depth+1);
  }
  return;
 }
 throw fail('הגיבוי מכיל ערך שאינו נתמך. הנתונים לא שונו.','Backup contains an unsupported value. No data was changed.');
}
function validateTransactions(value){
 const rows=parseStored(value);
 if(!Array.isArray(rows)||rows.length>MAX_TRANSACTIONS)throw fail('רשימת התנועות בגיבוי פגומה או חורגת מהמגבלה הנתמכת.','Backup transactions are malformed or exceed the supported limit.');
 const seenIds=new Set();
 for(const row of rows){
  if(!row||typeof row!=='object'||Array.isArray(row)||(typeof row.id!=='string'&&typeof row.id!=='number')||!String(row.id).trim()||String(row.id).length>200||hasControl(String(row.id))||typeof row.description!=='string'||!row.description.trim()||row.description.length>120||hasControl(row.description)||!validDate(row.date)||!['income','expense'].includes(row.type)||(row.category!==undefined&&row.category!==null&&!validCategoryName(row.category))||!amountIn(row.amount,Number.MIN_VALUE,100000000)||strictNumber(row.amount)<=0)throw fail('הגיבוי מכיל תנועה לא תקינה. הנתונים לא שונו.','Backup contains an invalid transaction. No data was changed.');
  // Duplicate ids would corrupt sync/dedupe, which key rows by id.
  const id=String(row.id);if(seenIds.has(id))throw fail('הגיבוי מכיל תנועות כפולות. הנתונים לא שונו.','Backup contains duplicate transactions. No data was changed.');seenIds.add(id);
  assertSafeDeep(row);
 }
 return rows;
}
function validatePreference(key,value){
 const parsed=parseStored(value);
 if(key==='moneytrace_ui_language_v1'&&!['he','en'].includes(parsed))throw fail('הגיבוי מכיל הגדרת שפה שאינה נתמכת. הנתונים לא שונו.','Backup contains an unsupported language setting. No data was changed.');
 // Both key spellings (direct and _user_-scoped) carry the same shapes;
 // validate both, and validate fields that are present even when falsy.
 if(/^moneytrace_preferences_v1_/.test(key)){
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||('theme'in parsed&&!['dark','light'].includes(parsed.theme))||('currency'in parsed&&!['ILS','USD','EUR','GBP'].includes(parsed.currency))||('font'in parsed&&!['normal','large'].includes(parsed.font)))throw fail('העדפות האפליקציה בגיבוי אינן תקינות. הנתונים לא שונו.','Backup contains invalid app preferences. No data was changed.');
  assertSafeDeep(parsed);
 }
 if(/^moneytrace_workspace_v1_/.test(key)&&!['personal','business','both'].includes(parsed))throw fail('מצב סביבת העבודה בגיבוי אינו תקין. הנתונים לא שונו.','Backup contains an invalid workspace setting. No data was changed.');
 if(['moneytrace_budgets_v1'].includes(key)){
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||Object.keys(parsed).length>240)throw fail('הגדרות התקציב בגיבוי פגומות. הנתונים לא שונו.','Backup contains malformed budget settings. No data was changed.');
  for(const [month,categories] of Object.entries(parsed)){
   if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!categories||typeof categories!=='object'||Array.isArray(categories))throw fail('הגדרות התקציב בגיבוי פגומות. הנתונים לא שונו.','Backup contains malformed budget settings. No data was changed.');
   if(Object.keys(categories).length>100)throw fail('הגדרות התקציב בגיבוי פגומות. הנתונים לא שונו.','Backup contains malformed budget settings. No data was changed.');
   for(const [category,amount] of Object.entries(categories))if(!validCategoryName(category)||!amountIn(amount,0,100000000)||strictNumber(amount)<=0)throw fail('הגיבוי מכיל ערך תקציב לא תקין. הנתונים לא שונו.','Backup contains an invalid budget value. No data was changed.');
  }
 }
 if(key==='moneytrace_goals_v1'){
  if(!Array.isArray(parsed)||parsed.length>100)throw fail('יעדי החיסכון בגיבוי פגומים. הנתונים לא שונו.','Backup contains malformed savings goals. No data was changed.');
  const goalIds=new Set();
  for(const goal of parsed){
   if(!goal||typeof goal!=='object'||Array.isArray(goal)||typeof goal.name!=='string'||!goal.name.trim()||goal.name.length>50||hasControl(goal.name)||!amountIn(goal.target,0,100000000)||strictNumber(goal.target)<=0||(goal.saved!==undefined&&!amountIn(goal.saved,0,100000000)))throw fail('הגיבוי מכיל יעד חיסכון לא תקין. הנתונים לא שונו.','Backup contains an invalid savings goal. No data was changed.');
   if(goal.id!==undefined){if((typeof goal.id!=='string'&&typeof goal.id!=='number')||String(goal.id).length>200||goalIds.has(String(goal.id)))throw fail('הגיבוי מכיל יעד חיסכון לא תקין. הנתונים לא שונו.','Backup contains an invalid savings goal. No data was changed.');goalIds.add(String(goal.id))}
   assertSafeDeep(goal);
  }
 }
 if(['moneytrace_savings_pool_v1','mt_bank_balance','mt_month_limit','mt_challenge_goal'].includes(key)){
  if(!amountIn(parsed,0,1000000000))throw fail('הגיבוי מכיל הגדרה פיננסית לא תקינה. הנתונים לא שונו.','Backup contains an invalid financial setting. No data was changed.');
 }
 if(key==='moneytrace_savings_ledger_v1'){
  if(!Array.isArray(parsed)||parsed.length>500)throw fail('יומן החיסכון בגיבוי פגום. הנתונים לא שונו.','Backup contains a malformed savings ledger. No data was changed.');
  for(const record of parsed){
   if(!record||typeof record!=='object'||Array.isArray(record)||(record.week!==undefined&&!validDate(record.week))||(record.total!==undefined&&!amountIn(record.total,0,1000000000))||(record.changes!==undefined&&(!Array.isArray(record.changes)||record.changes.length>100)))throw fail('יומן החיסכון בגיבוי פגום. הנתונים לא שונו.','Backup contains a malformed savings ledger. No data was changed.');
   for(const change of record.changes||[])if(!change||typeof change!=='object'||Array.isArray(change)||(change.name!==undefined&&!validCategoryName(change.name))||(change.amount!==undefined&&!amountIn(change.amount,0,1000000000)))throw fail('יומן החיסכון בגיבוי פגום. הנתונים לא שונו.','Backup contains a malformed savings ledger. No data was changed.');
   assertSafeDeep(record);
  }
 }
 if(key==='moneytrace_savings_destination_v1'&&(typeof parsed!=='string'||parsed.length>100||hasControl(parsed)))throw fail('יעד החיסכון בגיבוי אינו תקין. הנתונים לא שונו.','Backup contains an invalid savings destination. No data was changed.');
 if(key==='moneytrace_last_processed_week_v1'&&(typeof parsed!=='string'||(parsed!==''&&!validDate(parsed))))throw fail('תאריך החיסכון בגיבוי אינו תקין. הנתונים לא שונו.','Backup contains an invalid savings date. No data was changed.');
}
// Business records were previously accepted as any top-level object, so a
// crafted backup could plant unbounded/wrongly-typed collections that the
// renderers and cloud sync then choke on. Known collections must be arrays
// of records; unknown fields stay allowed (forward compatibility) but pass
// the generic structural caps.
const BUSINESS_COLLECTIONS=['customers','suppliers','supplierBills','products','invoices','entries','accountingOutbox','accountingManualOutbox','accountingReversalOutbox','accountingJournal','staff','special'];
function validateBusinessData(parsed){
 const state={nodes:0};assertSafeDeep(parsed,state);
 for(const name of BUSINESS_COLLECTIONS){
  const rows=parsed[name];if(rows===undefined)continue;
  if(!Array.isArray(rows)||rows.length>MAX_ARRAY||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw fail('נתוני Business Mode בגיבוי פגומים. הנתונים לא שונו.','Backup contains malformed Business Mode data. No data was changed.');
 }
 if(parsed.revision!==undefined&&(!Number.isInteger(strictNumber(parsed.revision))||strictNumber(parsed.revision)<0))throw fail('נתוני Business Mode בגיבוי פגומים. הנתונים לא שונו.','Backup contains malformed Business Mode data. No data was changed.');
 if(parsed.accountingLegacyImport!==undefined&&parsed.accountingLegacyImport!==null&&(typeof parsed.accountingLegacyImport!=='object'||Array.isArray(parsed.accountingLegacyImport)))throw fail('נתוני Business Mode בגיבוי פגומים. הנתונים לא שונו.','Backup contains malformed Business Mode data. No data was changed.');
}
function validateBusinessProfile(parsed){
 assertSafeDeep(parsed);
 if((parsed.name!==undefined&&(typeof parsed.name!=='string'||parsed.name.length>200||hasControl(parsed.name)))||(parsed.type!==undefined&&(typeof parsed.type!=='string'||parsed.type.length>50||hasControl(parsed.type)))||(parsed.vat!==undefined&&!amountIn(parsed.vat,0,100))||(parsed.modules!==undefined&&(!Array.isArray(parsed.modules)||parsed.modules.length>50||parsed.modules.some(m=>typeof m!=='string'||m.length>50))))throw fail('פרופיל Business Mode בגיבוי פגום. הנתונים לא שונו.','Backup contains a malformed Business Mode profile. No data was changed.');
}
function validatePendingSync(parsed){
 assertSafeDeep(parsed);
 if((parsed.version!==undefined&&(!Number.isInteger(strictNumber(parsed.version))||strictNumber(parsed.version)<0||strictNumber(parsed.version)>100))||(parsed.baseRevision!==undefined&&parsed.baseRevision!==null&&(!Number.isInteger(strictNumber(parsed.baseRevision))||strictNumber(parsed.baseRevision)<0))||(parsed.snapshot!==undefined&&parsed.snapshot!==null&&(typeof parsed.snapshot!=='object'||Array.isArray(parsed.snapshot))))throw fail('נתוני הסנכרון בגיבוי פגומים. הנתונים לא שונו.','Backup contains malformed pending-sync data. No data was changed.');
 const snapshot=parsed.snapshot;
 if(snapshot&&typeof snapshot==='object'){
  if(snapshot.data&&typeof snapshot.data==='object'&&!Array.isArray(snapshot.data))validateBusinessData(snapshot.data);
  if(snapshot.profile&&typeof snapshot.profile==='object'&&!Array.isArray(snapshot.profile))validateBusinessProfile(snapshot.profile);
 }
}
function normalizeStorage(input){
 if(!input||typeof input!=='object'||Array.isArray(input))throw fail('מבנה נתוני הגיבוי פגום.','Backup data is malformed.');
 const entries=Object.entries(input);
 if(entries.length>MAX_KEYS)throw fail('הגיבוי מכיל יותר מדי שדות נתונים.','Backup contains too many data fields.');
 const out={};let totalChars=0;
 for(const [key,value] of entries){
  if(!knownKey(key))continue;
  if(value===undefined)continue;
  if(typeof value!=='string'&&value!==null&&typeof value!=='number'&&typeof value!=='boolean'&&typeof value!=='object')throw fail('הגיבוי מכיל ערך שאינו נתמך.','Backup contains an unsupported value.');
  // Bound what restore would write to localStorage, before writing any of it.
  let serialized;try{serialized=typeof value==='string'?value:JSON.stringify(value)}catch{throw fail('הגיבוי מכיל ערך שאינו נתמך. הנתונים לא שונו.','Backup contains an unsupported value. No data was changed.')}
  totalChars+=key.length+(serialized?serialized.length:0);
  if(totalChars>MAX_STORAGE_CHARS)throw fail('הגיבוי גדול מהנתמך לשחזור. הנתונים לא שונו.','Backup is larger than supported for restore. No data was changed.');
  if(key.includes('_transactions_v1'))validateTransactions(value);
  if((FIXED_KEYS.includes(key)&&!key.includes('transactions_v1')||/^moneytrace_(?:preferences|workspace)_v1_/.test(key)))validatePreference(key,value);
  const business=key.match(/_business_(data|profile|pending_sync)_v1_user_/);
  if(business){
   const parsed=parseStored(value);
   if(parsed!==null){
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw fail('נתוני Business Mode בגיבוי פגומים. הנתונים לא שונו.','Backup contains malformed Business Mode data. No data was changed.');
    if(business[1]==='data')validateBusinessData(parsed);
    else if(business[1]==='profile')validateBusinessProfile(parsed);
    else validatePendingSync(parsed);
   }
  }
  out[key]=value;
 }
 return out;
}
function capture(storage,userId='local'){
 const keys=[...FIXED_KEYS,...SCOPED_NAMES.map(name=>scopedKey(name,userId)),preferenceKey('preferences',userId),preferenceKey('workspace',userId)];
 if((userId||'local')!=='local')keys.splice(keys.indexOf('moneytrace_transactions_v1'),1);
 const data={};for(const key of keys){const value=storage.getItem(key);if(value!==null)data[key]=parseStored(value)}
 return data;
}
function create(storage,userId='local'){
 return {format:FORMAT,version:VERSION,createdAt:new Date().toISOString(),userId:userId||'local',data:{storage:capture(storage,userId)}};
}
function remapUserKeys(storage,userId){
 const out={};for(const [key,value] of Object.entries(storage)){
  const userScoped=key.match(/^(moneytrace_(?:transactions|business_data|business_profile|business_pending_sync|preferences|workspace)_v1_user_)[^\s]+$/);
  const directScoped=key.match(/^(moneytrace_(?:preferences|workspace)_v1_)(?!user_)[^\s]+$/);
  const match=userScoped||directScoped,target=match?match[1]+(userId||'local'):key;
  if(Object.prototype.hasOwnProperty.call(out,target))throw fail('הגיבוי מכיל שדות כפולים לחשבון. הנתונים לא שונו.','Backup contains duplicate account-scoped data fields. No data was changed.');
  out[target]=value;
 }
 return out;
}
function validateOwnerKeys(storage,sourceUserId){
 if(!sourceUserId)return;
 for(const key of Object.keys(storage)){
  const match=key.match(/^moneytrace_(?:transactions|business_data|business_profile|business_pending_sync|preferences|workspace)_v1_user_([^\s]+)$/)||key.match(/^moneytrace_(?:preferences|workspace)_v1_(?!user_)([^\s]+)$/);
  if(match&&match[1]!==sourceUserId)throw fail('פרטי החשבון בגיבוי אינם תואמים למפתחות הנתונים. הנתונים לא שונו.','Backup account metadata does not match its data keys. No data was changed.');
 }
}
function legacyPersonal(input,userId){
 const storage={};storage[scopedKey('transactions',userId)]=input.transactions;
 const preferences=input.preferences||{};
 if(!preferences||typeof preferences!=='object'||Array.isArray(preferences))throw fail('הגדרות הגיבוי הישן פגומות.','Legacy backup preferences are malformed.');
 for(const [key,value] of Object.entries(preferences))if(knownKey(key)&&value!==null&&value!==undefined)storage[key]=value;
 return storage;
}
function parse(input,activeUserId='local'){
 if(typeof input==='string'&&input.length>MAX_BACKUP_CHARS)throw fail('קובץ הגיבוי גדול מהנתמך. הנתונים לא שונו.','Backup file is larger than supported. No data was changed.');
 let backup;try{backup=typeof input==='string'?JSON.parse(input):input}catch{throw fail('קובץ הגיבוי אינו JSON תקין. הנתונים לא שונו.','Backup file is not valid JSON. No data was changed.')}
 if(!backup||typeof backup!=='object'||Array.isArray(backup))throw fail('זה אינו קובץ גיבוי תקין של MONEYTRACE.','This is not a valid MONEYTRACE backup.');
 // Metadata is compared against account ids and shown back to the user;
 // keep it to the plain shapes create() writes.
 if(backup.userId!==undefined&&backup.userId!==null&&(typeof backup.userId!=='string'||!backup.userId||backup.userId.length>200||/\s/.test(backup.userId)||hasControl(backup.userId)))throw fail('פרטי החשבון בגיבוי אינם תקינים. הנתונים לא שונו.','Backup account metadata is invalid. No data was changed.');
 if(backup.createdAt!==undefined&&backup.createdAt!==null&&(typeof backup.createdAt!=='string'||backup.createdAt.length>40||Number.isNaN(Date.parse(backup.createdAt))))throw fail('תאריך הגיבוי אינו תקין. הנתונים לא שונו.','Backup creation date is invalid. No data was changed.');
 let data,sourceUserId=backup.userId||null;
 if(backup.format===FORMAT){
  if(backup.version!==VERSION)throw fail(`גרסת הגיבוי ${backup.version} אינה נתמכת.`,`Backup version ${backup.version} is not supported.`);
  if(!backup.data||typeof backup.data!=='object'||Array.isArray(backup.data)||!backup.data.storage)throw fail('נתוני הגיבוי חסרים.','Backup data is incomplete.');
  if(sourceUserId&&activeUserId&&sourceUserId!=='local'&&activeUserId!=='local'&&sourceUserId!==activeUserId)throw fail('הגיבוי שייך לחשבון אחר. התחבר לחשבון המקורי לפני השחזור.','This backup belongs to a different signed-in account. Sign in to its original account before restoring.');
  validateOwnerKeys(backup.data.storage,sourceUserId);data=normalizeStorage(backup.data.storage);
 }else if(backup.format==='MONEYTRACE_FULL_BACKUP'){
  if(backup.version!==1)throw fail(`גרסת הגיבוי המלא ${backup.version} אינה נתמכת.`,`Older full backup version ${backup.version} is not supported.`);
  if(!backup.data||typeof backup.data!=='object'||Array.isArray(backup.data))throw fail('נתוני הגיבוי המלא פגומים.','Full backup data is malformed.');
  if(backup.userId&&activeUserId&&backup.userId!=='local'&&activeUserId!=='local'&&backup.userId!==activeUserId)throw fail('הגיבוי שייך לחשבון אחר. התחבר לחשבון המקורי לפני השחזור.','This backup belongs to a different signed-in account. Sign in to its original account before restoring.');
  validateOwnerKeys(backup.data,sourceUserId);data=normalizeStorage(backup.data);
 }else if(backup.app==='MONEYTRACE'){
  if(!Number.isInteger(backup.version)||backup.version<1||backup.version>3)throw fail(`גרסת הגיבוי הישן ${backup.version} אינה נתמכת.`,`Legacy backup version ${backup.version} is not supported.`);
  data=normalizeStorage(legacyPersonal(backup,activeUserId));
 }else throw fail('הקובץ אינו גיבוי MONEYTRACE נתמך.','This file is not a supported MONEYTRACE backup.');
 if(!Object.keys(data).length)throw fail('הגיבוי אינו מכיל נתוני MONEYTRACE נתמכים.','The backup contains no supported MONEYTRACE data.');
 if(sourceUserId&&sourceUserId!==(activeUserId||'local'))for(const key of Object.keys(data))if(key.includes('business_pending_sync_v1_user_'))delete data[key];
 return {format:FORMAT,version:VERSION,sourceVersion:backup.version||null,createdAt:backup.createdAt||null,userId:backup.userId||null,storage:remapUserKeys(data,activeUserId),sourceFormat:backup.format||backup.app};
}
// preview/apply re-validate instead of trusting that parse() ran first, so
// no caller can write unvalidated or unknown keys by handing apply() a
// hand-built object.
function validatedStorage(parsed){
 if(!parsed||typeof parsed!=='object'||!parsed.storage||typeof parsed.storage!=='object'||Array.isArray(parsed.storage))throw fail('נתוני הגיבוי חסרים. הנתונים לא שונו.','Backup data is incomplete. No data was changed.');
 for(const key of Object.keys(parsed.storage))if(!knownKey(key))throw fail('הגיבוי מכיל שדה נתונים לא נתמך. הנתונים לא שונו.','Backup contains an unsupported data field. No data was changed.');
 return normalizeStorage(parsed.storage);
}
function preview(parsed,storage){
 const data=validatedStorage(parsed),counts={personalTransactions:0,businessRecords:0,settings:0,other:0},overwrites=[];
 for(const [key,value] of Object.entries(data)){
  const current=storage.getItem(key);if(current!==null)overwrites.push(key);
  if(key.includes('transactions_v1'))counts.personalTransactions=validateTransactions(value).length;
  else if(key.includes('business_data')||key.includes('business_profile')||key.includes('business_pending_sync'))counts.businessRecords++;
  else if(/(?:budget|goal|savings|month_limit|bank_balance|challenge_goal|preferences|workspace)/.test(key))counts.settings++;
  else counts.other++;
 }
 return {counts,overwrites,keys:Object.keys(data)};
}
function apply(parsed,storage){
 const data=validatedStorage(parsed);
 const before=new Map(),written=[];
 try{
  for(const [key,value] of Object.entries(data)){
   before.set(key,storage.getItem(key));
   // Record before writing so a write that partially lands and then
   // throws (quota) is still rolled back.
   written.push(key);
   storage.setItem(key,typeof value==='string'?value:JSON.stringify(value));
  }
 }catch(error){
  for(const key of written.reverse()){const old=before.get(key);try{if(old===null)storage.removeItem(key);else storage.setItem(key,old)}catch{}}
  throw fail(`השחזור לא הושלם; הנתונים המקומיים הקודמים שוחזרו ככל האפשר. ${error.message}`,`Restore could not be completed; previous local values were restored where possible. ${error.message}`);
 }
 return written;
}
const api={FORMAT,VERSION,capture,create,parse,preview,apply,validateTransactions};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
if(typeof window!=='undefined')window.MoneytraceBackup=api;
})();
