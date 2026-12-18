/* Versioned local backup format and validation. This module never contacts a server. */
(()=>{'use strict';
const FORMAT='MONEYTRACE_BACKUP',VERSION=1,MAX_TRANSACTIONS=20000,MAX_KEYS=40;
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
function validateTransactions(value){
 const rows=parseStored(value);
 if(!Array.isArray(rows)||rows.length>MAX_TRANSACTIONS)throw fail('רשימת התנועות בגיבוי פגומה או חורגת מהמגבלה הנתמכת.','Backup transactions are malformed or exceed the supported limit.');
 for(const row of rows){
  if(!row||typeof row!=='object'||Array.isArray(row)||row.id===undefined||!String(row.id).trim()||String(row.id).length>200||typeof row.description!=='string'||!row.description.trim()||row.description.length>120||!validDate(row.date)||!['income','expense'].includes(row.type)||(row.category!==undefined&&row.category!==null&&!validCategoryName(row.category))||!Number.isFinite(Number(row.amount))||Number(row.amount)<=0||Number(row.amount)>100000000)throw fail('הגיבוי מכיל תנועה לא תקינה. הנתונים לא שונו.','Backup contains an invalid transaction. No data was changed.');
 }
 return rows;
}
function validatePreference(key,value){
 const parsed=parseStored(value);
 if(key==='moneytrace_ui_language_v1'&&!['he','en'].includes(parsed))throw fail('הגיבוי מכיל הגדרת שפה שאינה נתמכת. הנתונים לא שונו.','Backup contains an unsupported language setting. No data was changed.');
 if(/^moneytrace_preferences_v1_(?!user_)/.test(key)&&(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||parsed.theme&&!['dark','light'].includes(parsed.theme)||parsed.currency&&!['ILS','USD','EUR','GBP'].includes(parsed.currency)||parsed.font&&!['normal','large'].includes(parsed.font)))throw fail('העדפות האפליקציה בגיבוי אינן תקינות. הנתונים לא שונו.','Backup contains invalid app preferences. No data was changed.');
 if(/^moneytrace_workspace_v1_(?!user_)/.test(key)&&!['personal','business','both'].includes(parsed))throw fail('מצב סביבת העבודה בגיבוי אינו תקין. הנתונים לא שונו.','Backup contains an invalid workspace setting. No data was changed.');
 if(['moneytrace_budgets_v1'].includes(key)){
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw fail('הגדרות התקציב בגיבוי פגומות. הנתונים לא שונו.','Backup contains malformed budget settings. No data was changed.');
  for(const [month,categories] of Object.entries(parsed)){
   if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!categories||typeof categories!=='object'||Array.isArray(categories))throw fail('הגדרות התקציב בגיבוי פגומות. הנתונים לא שונו.','Backup contains malformed budget settings. No data was changed.');
   if(Object.keys(categories).length>100)throw fail('הגדרות התקציב בגיבוי פגומות. הנתונים לא שונו.','Backup contains malformed budget settings. No data was changed.');
   for(const [category,amount] of Object.entries(categories))if(!validCategoryName(category)||!Number.isFinite(Number(amount))||Number(amount)<=0||Number(amount)>100000000)throw fail('הגיבוי מכיל ערך תקציב לא תקין. הנתונים לא שונו.','Backup contains an invalid budget value. No data was changed.');
  }
 }
 if(key==='moneytrace_goals_v1'){
  if(!Array.isArray(parsed)||parsed.length>100)throw fail('יעדי החיסכון בגיבוי פגומים. הנתונים לא שונו.','Backup contains malformed savings goals. No data was changed.');
  for(const goal of parsed)if(!goal||typeof goal.name!=='string'||!goal.name.trim()||goal.name.length>50||!Number.isFinite(Number(goal.target))||Number(goal.target)<=0||Number(goal.target)>100000000||!Number.isFinite(Number(goal.saved||0))||Number(goal.saved||0)<0||Number(goal.saved||0)>100000000)throw fail('הגיבוי מכיל יעד חיסכון לא תקין. הנתונים לא שונו.','Backup contains an invalid savings goal. No data was changed.');
 }
 if(['moneytrace_savings_pool_v1','mt_bank_balance','mt_month_limit','mt_challenge_goal'].includes(key)){
  if(!Number.isFinite(Number(parsed))||Number(parsed)<0||Number(parsed)>1000000000)throw fail('הגיבוי מכיל הגדרה פיננסית לא תקינה. הנתונים לא שונו.','Backup contains an invalid financial setting. No data was changed.');
 }
 if(key==='moneytrace_savings_ledger_v1'&&(!Array.isArray(parsed)||parsed.length>500))throw fail('יומן החיסכון בגיבוי פגום. הנתונים לא שונו.','Backup contains a malformed savings ledger. No data was changed.');
 if(key==='moneytrace_savings_destination_v1'&&(typeof parsed!=='string'||parsed.length>100))throw fail('יעד החיסכון בגיבוי אינו תקין. הנתונים לא שונו.','Backup contains an invalid savings destination. No data was changed.');
 if(key==='moneytrace_last_processed_week_v1'&&(typeof parsed!=='string'||(parsed!==''&&!validDate(parsed))))throw fail('תאריך החיסכון בגיבוי אינו תקין. הנתונים לא שונו.','Backup contains an invalid savings date. No data was changed.');
}
function normalizeStorage(input){
 if(!input||typeof input!=='object'||Array.isArray(input))throw fail('מבנה נתוני הגיבוי פגום.','Backup data is malformed.');
 const entries=Object.entries(input);
 if(entries.length>MAX_KEYS)throw fail('הגיבוי מכיל יותר מדי שדות נתונים.','Backup contains too many data fields.');
 const out={};
 for(const [key,value] of entries){
  if(!knownKey(key))continue;
  if(value===undefined)continue;
  if(key.includes('_transactions_v1'))validateTransactions(value);
  if((FIXED_KEYS.includes(key)&&!key.includes('transactions_v1')||/^moneytrace_(?:preferences|workspace)_v1_(?!user_)/.test(key)))validatePreference(key,value);
  if(/_business_(?:data|profile|pending_sync)_v1_user_/.test(key)){
   const parsed=parseStored(value);
   if(parsed!==null&&(!parsed||typeof parsed!=='object'||Array.isArray(parsed)))throw fail('נתוני Business Mode בגיבוי פגומים. הנתונים לא שונו.','Backup contains malformed Business Mode data. No data was changed.');
  }
  if(typeof value!=='string'&&value!==null&&typeof value!=='number'&&typeof value!=='boolean'&&typeof value!=='object')throw fail('הגיבוי מכיל ערך שאינו נתמך.','Backup contains an unsupported value.');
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
 let backup;try{backup=typeof input==='string'?JSON.parse(input):input}catch{throw fail('קובץ הגיבוי אינו JSON תקין. הנתונים לא שונו.','Backup file is not valid JSON. No data was changed.')}
 if(!backup||typeof backup!=='object'||Array.isArray(backup))throw fail('זה אינו קובץ גיבוי תקין של MONEYTRACE.','This is not a valid MONEYTRACE backup.');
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
function preview(parsed,storage){
 const data=parsed.storage,counts={personalTransactions:0,businessRecords:0,settings:0,other:0},overwrites=[];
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
 const before=new Map(),written=[];
 try{
  for(const [key,value] of Object.entries(parsed.storage)){
   before.set(key,storage.getItem(key));
   storage.setItem(key,typeof value==='string'?value:JSON.stringify(value));written.push(key);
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
