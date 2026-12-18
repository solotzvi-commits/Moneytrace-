/* "Sign out and clear this device" (H3).
   Erases the local copy of Moneytrace data on this device only.
   Cloud/account data is never touched: signing in again (here or on
   another device) downloads everything from the account. */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.MoneytraceDeviceWipe=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
 'use strict';

 /* Kept so the sign-in screen stays in the user's language after reload.
    Everything else Moneytrace stored locally is financial or account data. */
 const KEEP_KEYS=Object.freeze(['moneytrace_ui_language_v1']);

 const PENDING_KEY_PATTERNS=Object.freeze([
  /^moneytrace_transaction_sync_pending_v1_user_/,
  /^moneytrace_business_pending_sync_v1_user_/,
  /^moneytrace_business_pending_v2_business_/,
 ]);

 function isWipeKey(key){
  if(typeof key!=='string'||!key)return false;
  if(KEEP_KEYS.includes(key))return false;
  if(key.startsWith('moneytrace_'))return true;
  /* Legacy/global financial preference keys (budgets/goals companions). */
  if(key==='mt_month_limit'||key==='mt_bank_balance'||key==='mt_challenge_goal'||key==='mtForecastHorizon')return true;
  /* Supabase auth session + PKCE verifier, and the legacy auth key. */
  if(/^sb-.+-auth-token/.test(key))return true;
  if(key==='supabase.auth.token')return true;
  return false;
 }

 function selectWipeKeys(keys){
  return (Array.isArray(keys)?keys:[]).filter(isWipeKey);
 }

 function storageKeys(storage){
  const keys=[];
  if(!storage)return keys;
  if(typeof storage.key==='function'&&typeof storage.length==='number'){
   for(let i=0;i<storage.length;i++){
    const key=storage.key(i);
    if(typeof key==='string')keys.push(key);
   }
   return keys;
  }
  return Object.keys(storage);
 }

 function hasMeaningfulPendingValue(raw){
  if(raw===null||raw===undefined)return false;
  const text=String(raw).trim();
  if(!text||text==='null'||text==='{}'||text==='[]'||text==='false')return false;
  try{
   const parsed=JSON.parse(text);
   if(!parsed||typeof parsed!=='object')return Boolean(parsed);
   if(Array.isArray(parsed))return parsed.length>0;
   return Object.keys(parsed).length>0;
  }catch{
   /* Unparseable pending payload: treat as unsynced rather than lose it silently. */
   return true;
  }
 }

 /* Keys holding changes that may not have reached the cloud yet. */
 function detectPendingKeys(storage){
  return storageKeys(storage).filter(key=>
   PENDING_KEY_PATTERNS.some(pattern=>pattern.test(key))&&
   hasMeaningfulPendingValue(storage.getItem(key)));
 }

 function confirmationText(hasPending){
  const base='להתנתק ולמחוק את הנתונים מהמכשיר הזה?\n\nהעותק המקומי של התנועות, התקציבים ונתוני העסק יימחק מהמכשיר. הנתונים בחשבון ובענן לא יימחקו — אפשר להתחבר שוב כאן או במכשיר אחר וכל הנתונים יחזרו.';
  if(!hasPending)return base;
  return 'אזהרה: נמצאו שינויים שעדיין לא סונכרנו לענן.\n\n'+base+'\n\nשינויים שלא סונכרנו יאבדו אם תמשיך עכשיו.';
 }

 async function wipeDeviceData(env){
  const {localStorage,sessionStorage,caches,indexedDB}=env||{};
  const summary={localKeys:0,sessionKeys:0,caches:0,indexedDb:0};

  if(localStorage){
   for(const key of selectWipeKeys(storageKeys(localStorage))){
    localStorage.removeItem(key);
    summary.localKeys++;
   }
  }
  if(sessionStorage){
   for(const key of storageKeys(sessionStorage).filter(k=>k.startsWith('moneytrace_'))){
    sessionStorage.removeItem(key);
    summary.sessionKeys++;
   }
  }
  if(caches&&typeof caches.keys==='function'&&typeof caches.delete==='function'){
   /* All Cache Storage, incl. any cached ?mt_invite= URLs (S8).
      The service worker re-precaches the app shell on next load. */
   for(const name of await caches.keys()){
    if(await caches.delete(name))summary.caches++;
   }
  }
  if(indexedDB&&typeof indexedDB.databases==='function'&&typeof indexedDB.deleteDatabase==='function'){
   /* The app currently uses no IndexedDB; clear any database on this
      origin anyway so future storage cannot outlive the wipe. */
   try{
    const databases=await indexedDB.databases();
    await Promise.all((databases||[]).filter(db=>db&&db.name).map(db=>new Promise(resolve=>{
     const request=indexedDB.deleteDatabase(db.name);
     request.onsuccess=()=>{summary.indexedDb++;resolve();};
     request.onerror=()=>resolve();
     request.onblocked=()=>resolve();
    })));
   }catch{/* IndexedDB enumeration unavailable; local/session/cache wipe already done. */}
  }
  return summary;
 }

 return Object.freeze({
  KEEP_KEYS,
  isWipeKey,
  selectWipeKeys,
  storageKeys,
  hasMeaningfulPendingValue,
  detectPendingKeys,
  confirmationText,
  wipeDeviceData,
 });
});
