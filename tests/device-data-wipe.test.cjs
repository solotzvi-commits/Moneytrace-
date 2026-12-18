const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const wipe=require('../device-data-wipe.js');

function mockStorage(initial={}){
 const map=new Map(Object.entries(initial));
 return {
  get length(){return map.size},
  key:i=>[...map.keys()][i]??null,
  getItem:k=>map.has(k)?map.get(k):null,
  setItem:(k,v)=>map.set(k,String(v)),
  removeItem:k=>map.delete(k),
  dump:()=>Object.fromEntries(map),
 };
}

const LOCAL_FIXTURE={
 moneytrace_ui_language_v1:'en',
 moneytrace_transactions_v1:'[]',
 moneytrace_transactions_v1_user_u1:'[{"id":"1"}]',
 moneytrace_transaction_sync_pending_v1_user_u1:'{"1":{"kind":"upsert"}}',
 moneytrace_budgets_v1:'{}',
 moneytrace_budgets_v1_user_u1:'{}',
 moneytrace_goals_v1:'[]',
 moneytrace_business_data_v1_user_u1:'{}',
 moneytrace_business_profile_v1_user_u1:'{}',
 moneytrace_business_pending_sync_v1_user_u1:'{"snapshot":{}}',
 moneytrace_business_selected_v1_user_u1:'b1',
 moneytrace_business_snapshot_v2_business_b1:'{}',
 moneytrace_business_pending_v2_business_b1:'{"snapshot":{}}',
 moneytrace_financial_settings_owner_v1:'abc',
 moneytrace_fixed_expenses_v1:'[]',
 moneytrace_savings_pool_v1:'10',
 moneytrace_smart_subscriptions_v1_u1:'[]',
 moneytrace_legacy_transactions_imported_v1_user_u1:'1',
 moneytrace_workspace_v1_u1:'personal',
 moneytrace_preferences_v1_u1:'{"theme":"dark"}',
 moneytrace_passkey_unlock_v1_u1:'1',
 moneytrace_analytics_open_u1:'1',
 moneytrace_fx_rates_ils_v1:'{}',
 moneytrace_last_processed_week_v1:'2026-W50',
 moneytrace_mobile_tabs_v1_u1:'[]',
 moneytrace_idle_lock_minutes_v1:'15',
 mt_month_limit:'1000',
 mt_bank_balance:'5000',
 mt_challenge_goal:'100',
 mtForecastHorizon:'6',
 'sb-projectref-auth-token':'{"access_token":"x"}',
 'sb-projectref-auth-token-code-verifier':'verifier',
 unrelated_other_app_key:'keep-me',
};

test('key selection wipes Moneytrace + Supabase auth keys, keeps language and unrelated keys',()=>{
 const selected=wipe.selectWipeKeys(Object.keys(LOCAL_FIXTURE));
 assert.ok(!selected.includes('moneytrace_ui_language_v1'));
 assert.ok(!selected.includes('unrelated_other_app_key'));
 for(const key of Object.keys(LOCAL_FIXTURE)){
  if(key==='moneytrace_ui_language_v1'||key==='unrelated_other_app_key')continue;
  assert.ok(selected.includes(key),key+' should be wiped');
 }
 assert.equal(wipe.isWipeKey('moneytrace_ui_language_v1'),false);
 assert.equal(wipe.isWipeKey('sb-abc-auth-token'),true);
 assert.equal(wipe.isWipeKey('someone_elses_key'),false);
});

test('pending detection finds unsynced transaction/business keys with real payloads',()=>{
 const storage=mockStorage(LOCAL_FIXTURE);
 assert.deepEqual(wipe.detectPendingKeys(storage).sort(),[
  'moneytrace_business_pending_sync_v1_user_u1',
  'moneytrace_business_pending_v2_business_b1',
  'moneytrace_transaction_sync_pending_v1_user_u1',
 ]);
});

test('pending detection ignores empty pending payloads',()=>{
 const storage=mockStorage({
  moneytrace_transaction_sync_pending_v1_user_u1:'{}',
  moneytrace_business_pending_sync_v1_user_u1:'',
  moneytrace_business_pending_v2_business_b1:'null',
  moneytrace_transactions_v1_user_u1:'[]',
 });
 assert.deepEqual(wipe.detectPendingKeys(storage),[]);
 assert.equal(wipe.hasMeaningfulPendingValue('not-json{'),true);
 assert.equal(wipe.hasMeaningfulPendingValue('[]'),false);
});

test('wipe clears local/session/caches/indexedDB and keeps only language + unrelated',async()=>{
 const localStorage=mockStorage(LOCAL_FIXTURE);
 const sessionStorage=mockStorage({
  moneytrace_google_mail_access_token_v1:'token',
  moneytrace_pending_invitation_email_v1:'{"invitationId":"i1"}',
  other_session_key:'keep',
 });
 const cacheNames=new Set(['moneytrace-release-v70','other-cache']);
 const caches={
  keys:async()=>[...cacheNames],
  delete:async name=>cacheNames.delete(name),
 };
 const deletedDbs=[];
 const indexedDB={
  databases:async()=>[{name:'moneytrace-db'},{name:'other-db'}],
  deleteDatabase:name=>{
   const request={};
   deletedDbs.push(name);
   queueMicrotask(()=>request.onsuccess&&request.onsuccess());
   return request;
  },
 };
 const summary=await wipe.wipeDeviceData({localStorage,sessionStorage,caches,indexedDB});
 assert.deepEqual(localStorage.dump(),{
  moneytrace_ui_language_v1:'en',
  unrelated_other_app_key:'keep-me',
 });
 assert.deepEqual(sessionStorage.dump(),{other_session_key:'keep'});
 assert.equal(cacheNames.size,0);
 assert.deepEqual(deletedDbs.sort(),['moneytrace-db','other-db']);
 assert.ok(summary.localKeys>20);
 assert.equal(summary.sessionKeys,2);
 assert.equal(summary.caches,2);
 assert.equal(summary.indexedDb,2);
});

test('wipe tolerates missing caches/indexedDB (older browsers)',async()=>{
 const localStorage=mockStorage({moneytrace_goals_v1:'[]',moneytrace_ui_language_v1:'he'});
 const summary=await wipe.wipeDeviceData({localStorage});
 assert.deepEqual(localStorage.dump(),{moneytrace_ui_language_v1:'he'});
 assert.equal(summary.caches,0);
 assert.equal(summary.indexedDb,0);
});

test('confirmation copy explains cloud data stays; pending variant warns about loss',()=>{
 const base=wipe.confirmationText(false);
 assert.match(base,/העותק המקומי/);
 assert.match(base,/הנתונים בחשבון ובענן לא יימחקו/);
 assert.match(base,/במכשיר אחר/);
 const pending=wipe.confirmationText(true);
 assert.match(pending,/עדיין לא סונכרנו לענן/);
 assert.match(pending,/יאבדו/);
});

test('UI wiring: separate buttons, profile action, script + precache, translations',()=>{
 const index=fs.readFileSync('index.html','utf8');
 const app=fs.readFileSync('app.js','utf8');
 const profile=fs.readFileSync('profile-settings.js','utf8');
 const language=fs.readFileSync('language.js','utf8');
 const sw=fs.readFileSync('sw.js','utf8');
 assert.match(index,/id="authLogoutClearDevice"[^>]*>התנתקות ומחיקת נתונים מהמכשיר</);
 assert.match(index,/data-profile-action="logout-clear-device"[^>]*>🧹 התנתקות ומחיקת נתונים מהמכשיר</);
 assert.ok(index.indexOf('device-data-wipe.js')<index.indexOf('app.js'),'wipe module loads before app.js');
 assert.match(sw,/device-data-wipe\.js/);
 assert.match(profile,/action==='logout-clear-device'.*authLogoutClearDevice/);
 assert.match(language,/'התנתקות ומחיקת נתונים מהמכשיר':'Sign out and clear this device'/);
 /* Both confirmation strings have exact English dictionary entries. */
 assert.ok(language.includes(JSON.stringify(wipe.confirmationText(false))),'base confirm translated');
 assert.ok(language.includes(JSON.stringify(wipe.confirmationText(true))),'pending confirm translated');
 /* Flow: flush, pending check, confirm, local sign-out, wipe, reload. */
 assert.match(app,/logoutClearDevice\?\.addEventListener\('click'/);
 assert.match(app,/detectPendingKeys\(localStorage\)/);
 assert.match(app,/confirm\(api\.confirmationText\(hasPending\)\)/);
 assert.match(app,/client\.auth\.signOut\(\{scope:'local'\}\)/);
 assert.match(app,/api\.wipeDeviceData\(/);
 assert.match(app,/location\.reload\(\)/);
});

test('normal logout path is unchanged (keeps local cache)',()=>{
 const app=fs.readFileSync('app.js','utf8');
 assert.match(app,/logout\.addEventListener\('click',async\(\)=>\{cloudLoadGeneration\+\+;window\.mtCloudSyncEnabled=false;if\(pollHandle\)clearInterval\(pollHandle\);const \{error\}=await client\.auth\.signOut\(\);/);
});
