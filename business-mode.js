/* MONEYTRACE Business Mode v1.0 — separate local business workspace. */
(()=>{
'use strict';
const legacyProfileKey=(userId=window.mtUser?.id)=>`moneytrace_business_profile_v1_user_${userId||'local'}`;
const legacyStoreKey=(userId=window.mtUser?.id)=>`moneytrace_business_data_v1_user_${userId||'local'}`;
const legacyPendingKey=(userId=window.mtUser?.id)=>window.MTBusinessCloudSyncGuards?.pendingKey(userId)||`moneytrace_business_pending_sync_v1_user_${userId||'local'}`;
const sharedEnabled=()=>window.MONEYTRACE_SHARED_BUSINESS_WORKSPACES_ENABLED===true&&!!window.MTBusinessSharedWorkspace;
const PROFILE=(userId=window.mtUser?.id)=>sharedEnabled()&&sharedBusinessId&&userId===window.mtUser?.id?`moneytrace_business_profile_v2_user_${userId||'local'}_business_${sharedBusinessId}`:legacyProfileKey(userId);
const STORE=(userId=window.mtUser?.id)=>sharedEnabled()&&sharedBusinessId&&userId===window.mtUser?.id?`moneytrace_business_data_v2_user_${userId||'local'}_business_${sharedBusinessId}`:legacyStoreKey(userId);
const PENDING=(userId=window.mtUser?.id)=>sharedEnabled()&&sharedBusinessId&&userId===window.mtUser?.id?`moneytrace_business_pending_sync_v2_user_${userId||'local'}_business_${sharedBusinessId}`:legacyPendingKey(userId);
const activeSharedWorkspace=()=>sharedEnabled()&&!!sharedBusinessId;
const sharedWriter=()=>!activeSharedWorkspace()||['owner','admin','accountant','bookkeeper'].includes(sharedBusinessRole);
const $=s=>document.querySelector(s), money=n=>(window.moneyTraceFormatCurrency?window.moneyTraceFormatCurrency(n):'₪'+Number(n||0).toLocaleString('he-IL',{minimumFractionDigits:0,maximumFractionDigits:2}));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const userContent=s=>'<span data-mt-user-content>'+esc(s)+'</span>';
const today=()=>new Date().toISOString().slice(0,10), month=()=>today().slice(0,7);
const TYPES={
 retail:{name:'חנות ומסחר',desc:'מכירות, מלאי, ספקים ורווחיות מוצרים',modules:['dashboard','customers','suppliers','invoices','inventory','cashflow','profit','tax','reports','ai'],tips:['עקוב אחרי רווח גולמי לכל מוצר','הגדר נקודת הזמנה מחדש למלאי','בדוק מוצרים שלא נמכרו זמן רב']},
 food:{name:'מסעדה ובית קפה',desc:'מלאי חומרי גלם, ספקים, עלות מנה ומשמרות',modules:['dashboard','customers','suppliers','invoices','inventory','staff','special','cashflow','profit','tax','reports','ai'],tips:['חשב עלות חומרי גלם כאחוז מהמכירות','עקוב אחרי פחת ובזבוז מזון','השווה עלויות ספקים מדי חודש']},
 freelance:{name:'שירותים ופרילנס',desc:'לקוחות, פרויקטים, שעות עבודה וגבייה',modules:['dashboard','customers','invoices','special','cashflow','tax','reports','ai'],tips:['מדוד רווח לשעת עבודה','עקוב אחרי חשבוניות שטרם שולמו','תעד מקדמות ותשלומים לפי פרויקט']},
 online:{name:'חנות אונליין',desc:'הזמנות, מוצרים, משלוחים, מלאי ורווח אחרי עמלות',modules:['dashboard','customers','suppliers','invoices','inventory','special','cashflow','profit','tax','reports','ai'],tips:['כלול עמלות סליקה ומשלוח בעלות המוצר','בדוק שיעור החזרות','זהה מוצרים עם מלאי נמוך']},
 trades:{name:'בעלי מקצוע',desc:'עבודות, הצעות מחיר, לקוחות, ציוד ותשלומים',modules:['dashboard','customers','suppliers','invoices','special','cashflow','tax','reports','ai'],tips:['תעד עלות חומרים לכל עבודה','עקוב אחרי הצעות מחיר פתוחות','חשב רווח לפי פרויקט']},
 property:{name:'נדל״ן והשכרה',desc:'נכסים, שכירויות, הוצאות תחזוקה ותשלומים',modules:['dashboard','customers','suppliers','invoices','special','cashflow','tax','reports','ai'],tips:['עקוב אחרי תשלומי שכירות באיחור','הפרד תחזוקה מהוצאות שוטפות','חשב תשואה לכל נכס']},
 manufacturing:{name:'ייצור ותעשייה',desc:'חומרי גלם, מלאי, עלויות ייצור וספקים',modules:['dashboard','customers','suppliers','invoices','inventory','special','cashflow','profit','tax','reports','ai'],tips:['חשב עלות יחידה מלאה','עקוב אחרי פחת חומרי גלם','בדוק צווארי בקבוק במלאי']},
 other:{name:'עסק אחר',desc:'סביבת ניהול גמישה שאפשר להתאים אישית',modules:['dashboard','customers','suppliers','invoices','inventory','cashflow','profit','tax','reports','ai'],tips:['תעד כל הכנסה והוצאה עסקית','בדוק תזרים וחשבוניות פתוחות','הגדר קטגוריות שמתאימות לעסק']}
};
const MODULES=[['dashboard','לוח בקרה'],['accounting','הנהלת חשבונות'],['customers','לקוחות'],['suppliers','ספקים'],['invoices','חשבוניות וגבייה'],['inventory','מלאי ומוצרים'],['staff','עובדים ומשמרות'],['special','כלים ייעודיים לעסק'],['cashflow','תזרים מזומנים'],['profit','רווחיות'],['tax','מעקב מסים'],['reports','דוחות'],['ai','יועץ עסקי AI']];
const blank=()=>({customers:[],suppliers:[],supplierBills:[],products:[],invoices:[],entries:[],accountingOutbox:[],accountingManualOutbox:[],accountingReversalOutbox:[],staff:[],special:[]});
let profile=null,data=blank(),currentModule='dashboard';
let initialized=false,cloudReady=false,cloudLoading=null,cloudLoadingUser=null,cloudGeneration=0,cloudRevision=0,cloudQueue=Promise.resolve(),cloudStatus='Local device storage',cloudConflict=false,accountingOutboxPumpActive=false;
let sharedBusinessId=null,sharedBusinessRole=null,sharedBusinesses=[],sharedMembers=[],sharedInvitations=[],sharedInviteUrl='',sharedTeamError='',sharedHydration=null,sharedHydrationUser=null;
let relationalAccountingState={status:'idle',userId:null,businessId:null,accounts:[],activeAccounts:[],accountByCode:{},journal:[],error:null};
let relationalLedgerLoadGeneration=0,manualLedgerPumpActive=false,reversalLedgerPumpActive=false;
let legacyAccountingImportCloudAcknowledged=false;
function read(){try{profile=JSON.parse(localStorage.getItem(PROFILE())||'null')}catch{profile=null}try{data={...blank(),...JSON.parse(localStorage.getItem(STORE())||'{}')}}catch{data=blank()}if(profile){profile.modules=profile.modules||[];if(!profile.modules.includes('accounting'))profile.modules.push('accounting');}}
function snapshotFor(userId=window.mtUser?.id){
 if(userId===window.mtUser?.id)return JSON.parse(JSON.stringify({profile,data}));
 try{return{profile:JSON.parse(localStorage.getItem(PROFILE(userId))||'null'),data:{...blank(),...JSON.parse(localStorage.getItem(STORE(userId))||'{}')}}}catch{return null}
}
function hasWorkspaceData(snapshot){return !!snapshot?.profile||Object.values(snapshot?.data||{}).some(value=>Array.isArray(value)&&value.length>0)}
function persistPending(userId,snapshot,baseRevision=cloudRevision){
 if(!userId||!snapshot)return null;
 const guards=window.MTBusinessCloudSyncGuards,existing=guards?.parsePending(localStorage.getItem(PENDING(userId)));
 const revision=existing?existing.baseRevision:baseRevision;
 const pending=guards?.createPending(snapshot,revision)||{version:1,baseRevision:revision,snapshot};
 try{localStorage.setItem(PENDING(userId),JSON.stringify(pending));return pending}catch(error){console.error('Could not preserve pending business snapshot',error);return null}
}
function save(){
 if(activeSharedWorkspace()&&!sharedWriter()){toast('סביבת העסק מוגדרת לקריאה בלבד עבור התפקיד שלך.');return}
 localStorage.setItem(PROFILE(),JSON.stringify(profile));
 localStorage.setItem(STORE(),JSON.stringify(data));
 const userId=window.mtUser?.id;
 if(!userId||!window.mtSupabase)return;
 const snapshot=snapshotFor(userId);persistPending(userId,snapshot,cloudRevision);
 if(cloudReady&&!cloudConflict){if(activeSharedWorkspace())queueSharedCloudSave(snapshot);else queueCloudSave(snapshot);}
 else if(cloudConflict)cloudStatus='Conflict — local copy preserved';
 else cloudStatus='Sync paused — local changes saved';
 render();
}
function writeLocalSnapshot(){localStorage.setItem(PROFILE(),JSON.stringify(profile));localStorage.setItem(STORE(),JSON.stringify(data))}
function accountingLedgerRuntimeReady(){
 // Global release flags only assert that the server schema and read client are deployed.
 return window.MONEYTRACE_ACCOUNTING_LEDGER_ENABLED===true
  &&window.MONEYTRACE_ACCOUNTING_LEDGER_READ_MODEL_READY===true;
}
function accountingLedgerPostingAllowed(){
 // Posting is permitted during an explicitly approved import, or after its
 // completed marker has been acknowledged by the workspace cloud snapshot.
 return accountingLedgerRuntimeReady()
  &&data.accountingLegacyImport?.version===1
  &&(data.accountingLegacyImport?.status==='importing'
    ||(data.accountingLegacyImport?.status==='completed'&&legacyAccountingImportCloudAcknowledged));
}
function stageAccountingSource(entry,sourceType){
 const adapter=window.MTBusinessAccountingCloud;
 if(!adapter)return;
 try{return adapter.stage(data,entry,sourceType)}
 catch(error){console.error('MONEYTRACE could not stage accounting source event',error);toast(error.message||'לא ניתן להכין את התנועה לסנכרון חשבונאי');return null}
}
async function pumpAccountingOutbox(){
 const adapter=window.MTBusinessAccountingCloud,userId=window.mtUser?.id,generation=cloudGeneration;
 if(!accountingLedgerPostingAllowed()||!adapter||accountingOutboxPumpActive||!userId||!window.mtSupabase||!cloudReady||cloudConflict)return {status:'disabled',processed:0};
 if(!Array.isArray(data.accountingOutbox)||!data.accountingOutbox.some(item=>item?.status==='pending'))return {status:'empty',processed:0};
 const isCurrent=()=>window.mtUser?.id===userId&&generation===cloudGeneration&&cloudReady&&!cloudConflict;
 accountingOutboxPumpActive=true;
 try{
  await persistAccountingWorkspaceAcknowledged(userId,generation);
  if(!isCurrent())return {status:'stale',processed:0};
  return await adapter.drain({
   enabled:true,client:window.mtSupabase,userId,businessName:profile?.name||'MONEYTRACE Business',currency:'ILS',
   events:data.accountingOutbox,isCurrent,
   onUpdate:async event=>{
    if(!isCurrent())return;
    const stored=(data.accountingOutbox||[]).find(item=>item.sourceType===event.sourceType&&String(item.sourceId)===String(event.sourceId));
    if(!stored)throw new Error('Accounting outbox item disappeared before acknowledgement.');
    Object.assign(stored,event);
    localStorage.setItem(STORE(userId),JSON.stringify(data));
    const snapshot=snapshotFor(userId);
    persistPending(userId,snapshot,cloudRevision);
    await queueCloudSave(snapshot);
    render();
   }
  });
 }finally{accountingOutboxPumpActive=false}
}
function scheduleAccountingOutbox(){
 if(!accountingLedgerPostingAllowed()||!cloudReady||cloudConflict)return;
 if(!accountingOutboxPumpActive)Promise.resolve().then(()=>pumpAccountingOutbox()).catch(error=>console.error('MONEYTRACE accounting outbox retry failed',error));
 scheduleRelationalAccountingWork();
}

function createAccountingRequestId(){
 if(typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function')return crypto.randomUUID();
 if(typeof crypto!=='undefined'&&typeof crypto.getRandomValues==='function'){
  const bytes=new Uint8Array(16);crypto.getRandomValues(bytes);
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  return hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20);
 }
 throw new Error('Secure request IDs are unavailable in this browser. Use a supported secure browser.');
}
function accountingLedgerUiEnabled(){return accountingLedgerRuntimeReady()&&legacyAccountingImportCloudAcknowledged&&data.accountingLegacyImport?.version===1&&data.accountingLegacyImport?.status==='completed';}
function currentRelationalLedger(){return relationalAccountingState.userId===window.mtUser?.id&&relationalAccountingState.status==='ready';}
async function loadRelationalAccountingLedger(force=false){
 const userId=window.mtUser?.id,client=window.mtSupabase;
 if(!accountingLedgerPostingAllowed())return {status:'disabled'};
 if(!userId||!client||!cloudReady||cloudConflict){
  relationalAccountingState={...relationalAccountingState,status:'waiting',userId,error:null};
  render();return {status:'waiting'};
 }
 if(!force&&relationalAccountingState.userId===userId&&relationalAccountingState.status==='loading')return relationalAccountingState.promise;
 if(!force&&relationalAccountingState.userId===userId&&relationalAccountingState.status==='ready')return relationalAccountingState;
 const generation=++relationalLedgerLoadGeneration;
 relationalAccountingState={status:'loading',userId,businessId:null,accounts:[],activeAccounts:[],accountByCode:{},journal:[],error:null};
 render();
 const isCurrent=()=>generation===relationalLedgerLoadGeneration&&window.mtUser?.id===userId;
 const promise=(async()=>{
  try{
   const ledger=await window.MTBusinessAccountingLedger.loadLedger({
    client,businessName:profile?.name||'MONEYTRACE Business',currency:'ILS',isCurrent
   });
   if(!isCurrent())return {status:'stale'};
   relationalAccountingState={status:'ready',userId,...ledger,error:null};
   render();scheduleRelationalAccountingWork();
   return relationalAccountingState;
  }catch(error){
   if(isCurrent()){
    relationalAccountingState={status:'error',userId,businessId:null,accounts:[],activeAccounts:[],accountByCode:{},journal:[],error:String(error?.message||error)};
    render();
   }
   return {status:'error',error};
  }
 })();
 relationalAccountingState.promise=promise;
 return promise;
}
async function persistAccountingWorkspaceAcknowledged(userId,generation){
 if(window.mtUser?.id!==userId||generation!==cloudGeneration||!cloudReady||cloudConflict)throw new Error('The business workspace is not ready to sync accounting requests.');
 const snapshot=snapshotFor(userId);
 if(!snapshot)throw new Error('The business workspace snapshot is unavailable.');
 persistPending(userId,snapshot,cloudRevision);
 await queueCloudSave(snapshot);
 if(window.mtUser?.id!==userId||generation!==cloudGeneration)throw new Error('The signed-in account changed before accounting sync completed.');
 if(!cloudReady||cloudConflict)throw new Error('The business workspace sync is paused. The accounting request remains safely queued.');
 const pending=window.MTBusinessCloudSyncGuards?.parsePending(localStorage.getItem(PENDING(userId)));
 if(pending&&window.MTBusinessCloudSyncGuards?.pendingMatches(pending,snapshot))throw new Error('The accounting request has not yet been acknowledged by cloud workspace sync.');
}
async function pumpManualJournalOutbox(){
 const userId=window.mtUser?.id,generation=cloudGeneration;
 if(!accountingLedgerPostingAllowed()||manualLedgerPumpActive||!currentRelationalLedger()||!userId||!Array.isArray(data.accountingManualOutbox))return {status:'disabled',processed:0};
 if(data.accountingLegacyImport?.status==='importing'&&window.MTBusinessAccountingLegacyImport){
  const materialized=window.MTBusinessAccountingLegacyImport.materializeReversals(data,createAccountingRequestId);
  if(materialized.created){
   writeLocalSnapshot();persistPending(userId,snapshotFor(userId),cloudRevision);
   await persistAccountingWorkspaceAcknowledged(userId,generation);
  }
 }
 const pending=data.accountingManualOutbox.filter(item=>item&&item.status==='pending'&&(!item.nextAttemptAt||!Number.isFinite(Date.parse(item.nextAttemptAt))||Date.parse(item.nextAttemptAt)<=Date.now()));
 if(!pending.length)return {status:'empty',processed:0};
 manualLedgerPumpActive=true;let processed=0;
 try{
  const isCurrent=()=>window.mtUser?.id===userId&&generation===cloudGeneration&&currentRelationalLedger();
  for(const item of pending){
   if(!isCurrent())return {status:'stale',processed};
   try{
    await persistAccountingWorkspaceAcknowledged(userId,generation);
    const journalEntryId=await window.MTBusinessAccountingLedger.postManual({
     client:window.mtSupabase,businessId:relationalAccountingState.businessId,
     entry:{date:item.date,memo:item.memo,lines:item.lines},
     accountByCode:relationalAccountingState.accountByCode,idempotencyKey:item.idempotencyKey
    });
    if(!isCurrent())return {status:'stale',processed};
    item.status='posted';item.journalEntryId=journalEntryId;item.postedAt=new Date().toISOString();item.lastError=null;item.nextAttemptAt=null;processed++;
    if(data.accountingLegacyImport?.status==='importing')window.MTBusinessAccountingLegacyImport?.materializeReversals(data,createAccountingRequestId);
    writeLocalSnapshot();persistPending(userId,snapshotFor(userId),cloudRevision);
    await persistAccountingWorkspaceAcknowledged(userId,generation);
    await loadRelationalAccountingLedger(true);
   }catch(error){
    if(!isCurrent())return {status:'stale',processed};
    if(item.status==='posted'){
     item.lastError='הפקודה התקבלה ביומן, אך אישור שמירת הסטטוס בענן ממתין: '+String(error?.message||error).slice(0,350);
     writeLocalSnapshot();persistPending(userId,snapshotFor(userId),cloudRevision);
     try{await queueCloudSave(snapshotFor(userId))}catch{}
     toast('הפקודה התקבלה מהשרת. סטטוס האישור נשמר במכשיר וממתין לסנכרון.');
     return {status:'posted_sync_pending',processed,error:item.lastError};
    }
    const errorCode=String(error?.code||''),errorMessage=String(error?.message||error);
    const permanent=['23505','42501','22023','55000','P0002'].includes(errorCode)||/not available in this business chart|already been reversed|insufficient business permission|not found/i.test(errorMessage);
    item.status=permanent?'blocked':'pending';
    item.attempts=Math.max(0,Number(item.attempts)||0)+1;
    item.lastAttemptAt=new Date().toISOString();
    item.lastError=errorMessage.slice(0,500);
    item.nextAttemptAt=permanent?null:new Date(Date.now()+Math.min(3600000,60000*(2**Math.min(item.attempts-1,6)))).toISOString();
    writeLocalSnapshot();persistPending(userId,snapshotFor(userId),cloudRevision);
    try{await queueCloudSave(snapshotFor(userId))}catch{}
    toast(permanent?'הפקודה חסומה ודורשת בדיקה לפני ניסיון נוסף.':'הפקודה נשמרה בתור. הסנכרון ינסה שוב לאחר שהחיבור יתייצב.');
    return {status:permanent?'blocked':'retry_scheduled',processed,error:item.lastError};
   }
  }
  return {status:'complete',processed};
 }finally{manualLedgerPumpActive=false;render()}
}
async function pumpReversalOutbox(){
 const userId=window.mtUser?.id,generation=cloudGeneration;
 if(!accountingLedgerPostingAllowed()||reversalLedgerPumpActive||!currentRelationalLedger()||!userId||!Array.isArray(data.accountingReversalOutbox))return {status:'disabled',processed:0};
 const pending=data.accountingReversalOutbox.filter(item=>item&&item.status==='pending'&&(!item.nextAttemptAt||!Number.isFinite(Date.parse(item.nextAttemptAt))||Date.parse(item.nextAttemptAt)<=Date.now()));
 if(!pending.length)return {status:'empty',processed:0};
 reversalLedgerPumpActive=true;let processed=0;
 try{
  const isCurrent=()=>window.mtUser?.id===userId&&generation===cloudGeneration&&currentRelationalLedger();
  for(const item of pending){
   if(!isCurrent())return {status:'stale',processed};
   try{
    await persistAccountingWorkspaceAcknowledged(userId,generation);
    const reversalId=await window.MTBusinessAccountingLedger.reverseEntry({
     client:window.mtSupabase,businessId:relationalAccountingState.businessId,
     originalEntryId:item.originalEntryId,reversalDate:item.reversalDate,reason:item.reason,idempotencyKey:item.idempotencyKey
    });
    if(!isCurrent())return {status:'stale',processed};
    item.status='posted';item.reversalEntryId=reversalId;item.postedAt=new Date().toISOString();item.lastError=null;item.nextAttemptAt=null;processed++;
    writeLocalSnapshot();persistPending(userId,snapshotFor(userId),cloudRevision);
    await persistAccountingWorkspaceAcknowledged(userId,generation);
    await loadRelationalAccountingLedger(true);
   }catch(error){
    if(!isCurrent())return {status:'stale',processed};
    if(item.status==='posted'){
     item.lastError='פקודת הביטול התקבלה ביומן, אך אישור שמירת הסטטוס בענן ממתין: '+String(error?.message||error).slice(0,350);
     writeLocalSnapshot();persistPending(userId,snapshotFor(userId),cloudRevision);
     try{await queueCloudSave(snapshotFor(userId))}catch{}
     toast('פקודת הביטול התקבלה מהשרת. סטטוס האישור נשמר במכשיר וממתין לסנכרון.');
     return {status:'posted_sync_pending',processed,error:item.lastError};
    }
    const errorCode=String(error?.code||''),errorMessage=String(error?.message||error);
    const permanent=['23505','42501','22023','55000','P0002'].includes(errorCode)||/not available in this business chart|already been reversed|insufficient business permission|not found/i.test(errorMessage);
    item.status=permanent?'blocked':'pending';
    item.attempts=Math.max(0,Number(item.attempts)||0)+1;
    item.lastAttemptAt=new Date().toISOString();
    item.lastError=errorMessage.slice(0,500);
    item.nextAttemptAt=permanent?null:new Date(Date.now()+Math.min(3600000,60000*(2**Math.min(item.attempts-1,6)))).toISOString();
    writeLocalSnapshot();persistPending(userId,snapshotFor(userId),cloudRevision);
    try{await queueCloudSave(snapshotFor(userId))}catch{}
    toast(permanent?'בקשת הביטול חסומה ודורשת בדיקה לפני ניסיון נוסף.':'בקשת הביטול נשמרה בתור. הסנכרון ינסה שוב לאחר שהחיבור יתייצב.');
    return {status:permanent?'blocked':'retry_scheduled',processed,error:item.lastError};
   }
  }
  return {status:'complete',processed};
 }finally{reversalLedgerPumpActive=false;render()}
}
function scheduleRelationalAccountingWork(){
 if(!accountingLedgerPostingAllowed()||!cloudReady||cloudConflict)return;
 if(!currentRelationalLedger()){
  loadRelationalAccountingLedger().catch(error=>console.error('MONEYTRACE relational accounting ledger could not load',error));
  return;
 }
 Promise.resolve().then(()=>pumpManualJournalOutbox()).then(()=>pumpReversalOutbox()).catch(error=>console.error('MONEYTRACE relational accounting queue failed',error));
}
window.addEventListener('mt:backup-restored',()=>{read();if(cloudReady&&!cloudConflict)save();else render()});
function queueCloudSave(snapshot=snapshotFor()){
 const userId=window.mtUser?.id;
 if(!userId||!snapshot)return Promise.resolve();
 const generation=cloudGeneration;
 const operation={userId,generation};
 const isCurrent=()=>window.MTBusinessCloudSyncGuards
  ?window.MTBusinessCloudSyncGuards.isCurrent(operation,{userId:window.mtUser?.id,generation:cloudGeneration})
  :generation===cloudGeneration&&window.mtUser?.id===userId;
 // Capture the original account's key now; never resolve it from the active account in a later catch.
 const pendingKey=PENDING(userId);
 persistPending(userId,snapshot,cloudRevision);
 cloudStatus='Syncing…';render();
 cloudQueue=cloudQueue.then(async()=>{
  if(!cloudReady||!userId||!isCurrent())return;
  const client=window.mtSupabase;
  let result;
  if(cloudRevision===0){
   result=await client.from('mt_business_workspace_data').insert({user_id:userId,payload:snapshot,revision:1}).select('revision').single();
  }else{
   result=await client.from('mt_business_workspace_data').update({payload:snapshot,revision:cloudRevision+1,updated_at:new Date().toISOString()}).eq('user_id',userId).eq('revision',cloudRevision).select('revision').maybeSingle();
  }
  if(result.error)throw result.error;
  if(!result.data)throw new Error('Workspace changed on another device. Reload before saving again.');
  // An in-flight write may finish after another account has become active.
  // Its result must not mutate the new account's revision or sync status.
  if(!isCurrent()){
   // If the same account has been signed back in under a newer generation,
   // preserve the snapshot and force a reload instead of using a stale revision.
   if(window.mtUser?.id===userId){
    persistPending(userId,snapshotFor(userId)||snapshot,cloudRevision);
    cloudReady=false;cloudConflict=true;cloudStatus='Conflict — unsynced local copy preserved';
    render();
   }
   return;
  }
  cloudRevision=Number(result.data.revision);
  const guards=window.MTBusinessCloudSyncGuards,pending=guards?.parsePending(localStorage.getItem(pendingKey));
  if(guards?.pendingMatches(pending,snapshot))localStorage.removeItem(pendingKey);
  cloudConflict=false;
  cloudStatus=guards?.parsePending(localStorage.getItem(pendingKey))?'Syncing…':'Synced to cloud';
  render();
  scheduleAccountingOutbox();
 }).catch(error=>{
  // Preserve the failed snapshot under the account that created it, even if that
  // account has since signed out. Do not change another account's sync state.
  const latest=snapshotFor(userId),pending=window.MTBusinessCloudSyncGuards?.parsePending(localStorage.getItem(pendingKey));
  if(latest)persistPending(userId,latest,pending?pending.baseRevision:cloudRevision);
  if(window.mtUser?.id!==userId){
   console.warn('MONEYTRACE preserved a stale account snapshot without changing the active workspace state');
   return;
  }
  cloudReady=false;
  cloudConflict=/Workspace changed|duplicate|revision/i.test(String(error?.message||''))||error?.code==='23505';
  cloudStatus=cloudConflict?'Conflict — unsynced local copy preserved':'Sync paused — local changes preserved';
  render();
  console.error('MONEYTRACE business cloud sync failed',error);
  toast('Business data is saved on this device, but cloud sync paused. Reload before making more changes on another device.');
 });
 return cloudQueue;
}
async function hydrateCloud(){
 const user=window.mtUser,client=window.mtSupabase;
 if(!user?.id||!client)return;
 if(cloudLoading&&cloudLoadingUser===user.id)return cloudLoading;
 // A previous account may still be loading. Give this request its own generation
 // so stale responses can never overwrite the newly signed-in account's workspace.
 const generation=++cloudGeneration,userId=user.id;
 cloudLoadingUser=userId;
 cloudLoading=(async()=>{
  cloudReady=false;cloudStatus='Connecting to cloud…';
  const guards=window.MTBusinessCloudSyncGuards,pendingRaw=localStorage.getItem(PENDING(userId)),pending=guards?.parsePending(pendingRaw);
  if(pending){profile=pending.snapshot.profile||null;data={...blank(),...(pending.snapshot.data||{})};}
  try{
   if(pendingRaw&&!pending){cloudConflict=true;cloudStatus='Conflict — unreadable local sync copy preserved';return}
   const {data:row,error}=await client.from('mt_business_workspace_data').select('payload,revision').eq('user_id',userId).maybeSingle();
   if(error)throw error;
   if(generation!==cloudGeneration||window.mtUser?.id!==userId)return;
   const remoteRevision=Number(row?.revision||0);
   if(pending){
    cloudRevision=remoteRevision;
    writeLocalSnapshot();
    if(!guards?.canRetryPending(pending,remoteRevision)){
     cloudConflict=true;cloudStatus='Conflict — unsynced local copy preserved';return;
    }
    cloudConflict=false;cloudReady=true;cloudStatus='Syncing…';queueCloudSave(pending.snapshot);return;
   }
   cloudConflict=false;
   if(row?.payload){
    const remoteSnapshot={profile:row.payload.profile||null,data:{...blank(),...(row.payload.data||{})}},localSnapshot=snapshotFor(userId);
    cloudRevision=Number(row.revision||1);
    if(hasWorkspaceData(localSnapshot)&&JSON.stringify(localSnapshot)!==JSON.stringify(remoteSnapshot)){
     const legacyPending=guards?.createPending(localSnapshot,null)||{version:1,baseRevision:null,snapshot:localSnapshot};
     localStorage.setItem(PENDING(userId),JSON.stringify(legacyPending));
     cloudConflict=true;cloudStatus='Conflict — local and cloud copies preserved';return;
    }
    profile=remoteSnapshot.profile;
    data=remoteSnapshot.data;
    writeLocalSnapshot();
   }else{
    cloudRevision=0;
    // Migrate only the local cache already scoped to this signed-in account.
    if(profile||Object.values(data).some(v=>Array.isArray(v)&&v.length)){
     const snapshot=snapshotFor(userId);persistPending(userId,snapshot,0);
     cloudReady=true;cloudStatus='Syncing…';queueCloudSave(snapshot);return;
    }
   }
   if(generation!==cloudGeneration||window.mtUser?.id!==userId)return;
   cloudReady=true;cloudStatus=row?.payload?'Synced to cloud':'Ready to sync';
   scheduleAccountingOutbox();
  }catch(error){
   if(generation===cloudGeneration&&window.mtUser?.id===userId){cloudReady=false;cloudConflict=false;cloudStatus=pending?'Sync paused — local changes preserved':'Cloud sync unavailable';console.error('MONEYTRACE business workspace could not load from cloud',error)}
  }finally{if(generation===cloudGeneration){cloudLoading=null;cloudLoadingUser=null}}
 })();
 return cloudLoading;
}

function readLegacySnapshot(userId){
 try{
  return {
   profile:JSON.parse(localStorage.getItem(legacyProfileKey(userId))||'null'),
   data:{...blank(),...JSON.parse(localStorage.getItem(legacyStoreKey(userId))||'{}')}
  };
 }catch{return null}
}
function sharedSelectionKey(userId=window.mtUser?.id){return `moneytrace_active_business_v1_user_${userId||'local'}`}
function sharedRoleName(role){return ({owner:'בעלים',admin:'מנהל',accountant:'רואה חשבון',bookkeeper:'מנהל חשבונות',viewer:'צפייה בלבד'})[role]||'חבר עסק'}
function sharedApi(){if(!sharedEnabled())throw new Error('Shared Business Mode is not enabled in this release.');return window.MTBusinessSharedWorkspace}
async function queueSharedCloudSave(snapshot=snapshotFor()){
 const userId=window.mtUser?.id,businessId=sharedBusinessId,role=sharedBusinessRole;
 if(!userId||!businessId||!snapshot)return Promise.resolve();
 if(!sharedWriter()){cloudStatus='Read-only business access';render();return Promise.resolve()}
 const generation=cloudGeneration,pendingKey=PENDING(userId);
 const isCurrent=()=>window.mtUser?.id===userId&&generation===cloudGeneration&&sharedBusinessId===businessId;
 persistPending(userId,snapshot,cloudRevision);
 cloudStatus='Syncing…';render();
 cloudQueue=cloudQueue.then(async()=>{
  if(!cloudReady||!isCurrent())return;
  const revision=await sharedApi().saveWorkspace(window.mtSupabase,businessId,snapshot,cloudRevision,role);
  if(!isCurrent()){
   if(window.mtUser?.id===userId&&sharedBusinessId===businessId){
    persistPending(userId,snapshotFor(userId)||snapshot,cloudRevision);
    cloudReady=false;cloudConflict=true;cloudStatus='Conflict — unsynced local copy preserved';render();
   }
   return;
  }
  cloudRevision=revision;
  const guards=window.MTBusinessCloudSyncGuards,pending=guards?.parsePending(localStorage.getItem(pendingKey));
  if(guards?.pendingMatches(pending,snapshot))localStorage.removeItem(pendingKey);
  cloudConflict=false;cloudStatus=guards?.parsePending(localStorage.getItem(pendingKey))?'Syncing…':'Synced to shared business';
  render();
 }).catch(error=>{
  if(!isCurrent()){
   console.warn('MONEYTRACE preserved an inactive shared-business snapshot',error);
   return;
  }
  const latest=snapshotFor(userId);
  if(latest)persistPending(userId,latest,cloudRevision);
  cloudReady=false;
  cloudConflict=error?.code==='40001'||/changed on another device|revision/i.test(String(error?.message||''));
  cloudStatus=cloudConflict?'Conflict — shared workspace changed':'Shared workspace sync paused — local changes preserved';
  render();
  console.error('MONEYTRACE shared business cloud sync failed',error);
  toast(cloudConflict?'סביבת העסק עודכנה במכשיר אחר. העותק המקומי נשמר; טען את גרסת הענן לפני המשך עבודה.':'הנתונים נשמרו במכשיר, אך הסנכרון העסקי נעצר. העותק המקומי נשמר.');
 });
 return cloudQueue;
}
async function loadSharedTeam(){
 sharedMembers=[];sharedInvitations=[];sharedTeamError='';
 if(!activeSharedWorkspace())return;
 const api=sharedApi(),client=window.mtSupabase,businessId=sharedBusinessId,role=sharedBusinessRole;
 try{
  if(['owner','admin','accountant'].includes(role))sharedMembers=await api.listMembers(client,businessId,role);
  if(['owner','admin'].includes(role))sharedInvitations=await api.listInvitations(client,businessId,role);
 }catch(error){sharedTeamError=String(error?.message||error);console.warn('MONEYTRACE shared team directory unavailable',error)}
}
async function activateSharedBusiness(business,legacySnapshot=null){
 const userId=window.mtUser?.id,client=window.mtSupabase,api=sharedApi();
 if(!userId||!client||!business?.business_id)throw new Error('A signed-in business member is required.');
 if(sharedBusinessId&&cloudReady&&!cloudConflict)await cloudQueue;
 if(sharedBusinessId&&cloudConflict)throw new Error('יש לפתור תחילה את ההתנגשות בסביבת העסק הנוכחית.');
 const generation=++cloudGeneration;
 relationalLedgerLoadGeneration++;
 relationalAccountingState={status:'idle',userId:null,businessId:null,accounts:[],activeAccounts:[],accountByCode:{},journal:[],error:null};
 sharedBusinessId=business.business_id;sharedBusinessRole=business.role;
 localStorage.setItem(sharedSelectionKey(userId),sharedBusinessId);
 sharedInviteUrl='';read();cloudReady=false;cloudConflict=false;cloudRevision=0;cloudStatus='טוען סביבת עסק משותפת…';render();
 const localSnapshot=snapshotFor(userId);
 if(sharedBusinessRole==='owner')await api.initializeLegacyWorkspace(client,sharedBusinessId,sharedBusinessRole);
 const remote=await api.loadWorkspace(client,sharedBusinessId,sharedBusinessRole);
 if(generation!==cloudGeneration||window.mtUser?.id!==userId||sharedBusinessId!==business.business_id)return;
 const remoteRevision=Number(remote?.revision||0);
 const pendingRaw=localStorage.getItem(PENDING(userId));
 const guards=window.MTBusinessCloudSyncGuards;
 const pending=guards?.parsePending(pendingRaw);
 if(pendingRaw&&!pending){
  cloudRevision=remoteRevision;cloudConflict=true;cloudReady=false;
  cloudStatus='Conflict — unreadable shared local copy preserved';
  sharedTeamError='עותק סנכרון מקומי אינו קריא. הורד גיבוי לפני ניסיון שחזור.';
 }else if(pending){
  profile=pending.snapshot.profile||null;data={...blank(),...(pending.snapshot.data||{})};
  cloudRevision=remoteRevision;
  if(!guards?.canRetryPending(pending,remoteRevision)){
   cloudConflict=true;cloudReady=false;
   cloudStatus='Conflict — shared workspace changed';
  }else{
   cloudConflict=false;cloudReady=true;cloudStatus='Syncing…';
   writeLocalSnapshot();
  }
 }else if(remote){
  if(hasWorkspaceData(localSnapshot)&&JSON.stringify(localSnapshot)!==JSON.stringify(remote.payload)){
   persistPending(userId,localSnapshot,null);
   cloudConflict=true;cloudReady=false;cloudRevision=remoteRevision;
   cloudStatus='Conflict — local and shared cloud copies preserved';
  }else{
   profile=remote.payload.profile||null;data={...blank(),...(remote.payload.data||{})};
   legacyAccountingImportCloudAcknowledged=data.accountingLegacyImport?.version===1&&data.accountingLegacyImport?.status==='completed';
   writeLocalSnapshot();cloudRevision=remoteRevision;cloudReady=true;cloudConflict=false;cloudStatus='Synced to shared business';
  }
 }else{
  if(sharedBusinessRole!=='owner')throw new Error('סביבת העסק עדיין לא אותחלה על ידי הבעלים. פנה לבעל העסק.');
  const legacy=hasWorkspaceData(localSnapshot)?localSnapshot:legacySnapshot;
  if(legacy&&hasWorkspaceData(legacy)){
   profile=legacy.profile||null;data={...blank(),...(legacy.data||{})};
   writeLocalSnapshot();
   cloudRevision=await api.saveWorkspace(client,sharedBusinessId,{profile,data},0,sharedBusinessRole);
   cloudReady=true;cloudConflict=false;cloudStatus='Synced to shared business';
  }else{
   profile=null;data=blank();cloudRevision=0;cloudReady=true;cloudConflict=false;cloudStatus='Ready to set up shared business';
   writeLocalSnapshot();
  }
 }
 await loadSharedTeam();
 if(generation===cloudGeneration&&window.mtUser?.id===userId){
  if(pending&&cloudReady&&!cloudConflict)await queueSharedCloudSave(pending.snapshot);
  render();
 }
}
async function hydrateSharedBusinesses(preferredBusinessId=null){
 const user=window.mtUser,client=window.mtSupabase;
 if(!sharedEnabled()||!user?.id||!client)return;
 if(sharedHydration&&sharedHydrationUser===user.id)return sharedHydration;
 const userId=user.id;sharedHydrationUser=userId;
 sharedHydration=(async()=>{
  try{
   const api=sharedApi();
   let acceptedBusinessId=null;
   const inviteUrl=new URL(window.location.href),inviteToken=inviteUrl.searchParams.get('business_invite');
   if(inviteToken){
    acceptedBusinessId=await api.acceptInvitation(client,inviteToken);
    inviteUrl.searchParams.delete('business_invite');
    history.replaceState({},'',inviteUrl.pathname+inviteUrl.search+inviteUrl.hash);
    toast('ההזמנה התקבלה. סביבת העסק נוספה לחשבון שלך.');
   }
   // Finish any old user-keyed upload before handing the owner's data to the shared store.
   await cloudQueue;
   if(window.mtUser?.id!==userId)return;
   if(!cloudReady||cloudConflict)throw new Error('יש להשלים תחילה את סנכרון סביבת העסק הישנה. לא בוצעה העברה.');
   const legacyPending=localStorage.getItem(legacyPendingKey(userId));
   if(legacyPending)throw new Error('קיים עדכון עסקי ישן שממתין לאישור הענן. לא בוצעה העברה כדי למנוע אובדן נתונים.');
   const legacySnapshot=readLegacySnapshot(userId);
   let businesses=await api.listBusinesses(client);
   if(!businesses.length&&legacySnapshot?.profile?.name){
    const {data:created,error}=await client.rpc('mt_get_or_create_workspace_business',{
     p_name:String(legacySnapshot.profile.name).trim()||'MONEYTRACE Business',p_currency:'ILS'
    });
    if(error)throw error;
    if(typeof created!=='string'||!created)throw new Error('לא התקבל מזהה לסביבת העסק.');
    businesses=await api.listBusinesses(client);
   }
   sharedBusinesses=businesses;
   if(!businesses.length){
    sharedBusinessId=null;sharedBusinessRole=null;render();return;
   }
   const remembered=localStorage.getItem(sharedSelectionKey(userId));
   const desired=acceptedBusinessId||preferredBusinessId||remembered;
   const selected=businesses.find(item=>item.business_id===desired)||businesses[0];
   await activateSharedBusiness(selected,legacySnapshot);
  }catch(error){
   cloudReady=false;
   cloudStatus='Shared workspace unavailable — local data preserved';
   console.error('MONEYTRACE shared business workspace could not load',error);
   toast(error.message||'לא ניתן לטעון את סביבת העסק המשותפת. הנתונים המקומיים נשמרו.');
   render();
  }finally{
   if(sharedHydrationUser===userId){sharedHydration=null;sharedHydrationUser=null}
  }
 })();
 return sharedHydration;
}
async function switchSharedBusiness(businessId){
 if(!activeSharedWorkspace())return;
 const selected=sharedBusinesses.find(item=>item.business_id===businessId);
 if(!selected||selected.business_id===sharedBusinessId)return;
 if(!cloudReady||cloudConflict)throw new Error('יש להשלים את הסנכרון הנוכחי לפני מעבר בין עסקים.');
 await cloudQueue;
 await activateSharedBusiness(selected,null);
}
async function reloadSharedWorkspace(){
 const userId=window.mtUser?.id,api=sharedApi();
 if(!userId||!activeSharedWorkspace())return;
 if(!confirm('לפני החלפת העותק המקומי, הורד גיבוי של הנתונים שטרם סונכרנו. לטעון את הגרסה האחרונה מהענן?'))return;
 const generation=++cloudGeneration,businessId=sharedBusinessId;
 cloudReady=false;cloudStatus='טוען את גרסת הענן…';render();
 try{
  await cloudQueue;
  const remote=await api.loadWorkspace(window.mtSupabase,businessId,sharedBusinessRole);
  if(!remote)throw new Error('לא נמצאה גרסה משותפת בענן. העותק המקומי נשאר ללא שינוי.');
  if(generation!==cloudGeneration||window.mtUser?.id!==userId||sharedBusinessId!==businessId)return;
  profile=remote.payload.profile||null;data={...blank(),...(remote.payload.data||{})};
  legacyAccountingImportCloudAcknowledged=data.accountingLegacyImport?.version===1&&data.accountingLegacyImport?.status==='completed';
  writeLocalSnapshot();localStorage.removeItem(PENDING(userId));
  cloudRevision=remote.revision;cloudConflict=false;cloudReady=true;cloudStatus='Synced to shared business';
  await loadSharedTeam();render();toast('גרסת סביבת העסק מהענן נטענה.');
 }catch(error){
  if(generation===cloudGeneration&&window.mtUser?.id===userId){cloudReady=false;cloudConflict=true;cloudStatus='Conflict — local shared copy preserved';render();toast(error.message||'לא ניתן לטעון את גרסת הענן. העותק המקומי נשמר.')}
 }
}
function renderSharedBusinessSwitcher(){
 if(!activeSharedWorkspace())return '';
 const current=sharedBusinesses.find(item=>item.business_id===sharedBusinessId);
 if(sharedBusinesses.length<2)return '<div class="business-shared-context"><span>סביבת עבודה משותפת</span><b>'+esc(current?.name||profile?.name||'העסק')+'</b><small>'+sharedRoleName(sharedBusinessRole)+'</small></div>';
 return '<div class="business-shared-switcher"><label for="bizSharedBusinessSelect">סביבת עסק</label><select id="bizSharedBusinessSelect">'+sharedBusinesses.map(item=>'<option value="'+esc(item.business_id)+'" '+(item.business_id===sharedBusinessId?'selected':'')+'>'+esc(item.name)+' · '+esc(sharedRoleName(item.role))+'</option>').join('')+'</select></div>';
}
function renderSharedTeamPanel(){
 if(!activeSharedWorkspace())return '';
 const maySeeMembers=['owner','admin','accountant'].includes(sharedBusinessRole);
 const mayInvite=['owner','admin'].includes(sharedBusinessRole);
 const roleLabel={owner:'בעלים',admin:'מנהל',accountant:'רואה חשבון',bookkeeper:'מנהל חשבונות',viewer:'צפייה בלבד'};
 const members=maySeeMembers?sharedMembers.map(member=>'<div class="business-row"><div><b>'+esc(member.email||'משתמש')+'</b><small>'+esc(roleLabel[member.role]||member.role)+'</small></div><span class="business-chip">'+esc(member.joined_at?new Date(member.joined_at).toLocaleDateString('he-IL'):'חבר צוות')+'</span></div>').join(''):'<p class="business-muted">רשימת חברי הצוות זמינה לבעלים, מנהלים ורואי חשבון.</p>';
 const invitations=mayInvite?sharedInvitations.map(invite=>{
  const status=invite.accepted_at?'התקבלה':invite.revoked_at?'בוטלה':new Date(invite.expires_at).getTime()<Date.now()?'פגה':'ממתינה';
  return '<div class="business-row"><div><b>'+esc(invite.email)+'</b><small>'+esc(roleLabel[invite.role]||invite.role)+' · '+status+'</small></div>'+(!invite.accepted_at&&!invite.revoked_at&&status==='ממתינה'?'<button type="button" class="business-chip" data-biz-revoke-invite="'+esc(invite.invitation_id)+'">ביטול הזמנה</button>':'')+'</div>';
 }).join(''):'';
 const inviteForm=mayInvite?'<form class="business-form" id="bizSharedInviteForm"><h4>＋ הזמנת עובד או שותף</h4><label>כתובת אימייל<input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="employee@example.com"></label><label>תפקיד<select name="role">'+(sharedBusinessRole==='owner'?'<option value="admin">מנהל</option>':'')+'<option value="accountant">רואה חשבון</option><option value="bookkeeper">מנהל חשבונות</option><option value="viewer">צפייה בלבד</option></select></label><button class="secondary" type="submit">יצירת קישור הזמנה</button><small class="business-muted">הקישור מיועד לאדם עם כתובת האימייל שהוזנה. יש לשתף אותו ידנית; האפליקציה אינה שולחת אימייל.</small></form>':'';
 const link=sharedInviteUrl?'<div class="business-alert"><b>קישור הזמנה נוצר</b><p>שתף את הקישור עם העובד. עליו להתחבר עם אותה כתובת אימייל שהוזנה.</p><code>'+esc(sharedInviteUrl)+'</code><button type="button" class="business-chip" id="bizCopySharedInvite">העתקת קישור</button></div>':'';
 return '<section class="business-section"><div class="business-card-title"><div><h3>צוות והרשאות</h3><p>חברים עובדים על אותה סביבת עסק. ההרשאות נאכפות גם בצד השרת.</p></div></div>'+ (sharedTeamError?'<div class="business-alert">'+esc(sharedTeamError)+'</div>':'') + '<div class="business-form"><h4>חברי העסק</h4>'+members+'</div>'+inviteForm+link+(mayInvite?'<div class="business-form"><h4>הזמנות</h4>'+(invitations||'<p class="business-muted">אין הזמנות להצגה.</p>')+'</div>':'')+'</section>';
}
function applySharedRoleRestrictions(root){
 if(!activeSharedWorkspace()||sharedWriter())return;
 root.querySelectorAll('form').forEach(form=>form.querySelectorAll('input,select,textarea,button').forEach(control=>control.disabled=true));
 root.querySelectorAll('button').forEach(button=>{
  if(button.classList.contains('business-tab')||['bizExport','bizAccountingExport'].includes(button.id))return;
  button.disabled=true;
 });
 root.querySelectorAll('input,select,textarea').forEach(control=>{if(control.id!=='bizSharedBusinessSelect')control.disabled=true});
 const page=root.querySelector('.business-page')||root;
 page.insertAdjacentHTML('afterbegin','<div class="business-alert">לתפקיד '+esc(sharedRoleName(sharedBusinessRole))+' יש הרשאת צפייה בלבד.</div>');
}
async function createSharedInvitation(form){
 if(!activeSharedWorkspace()||!['owner','admin'].includes(sharedBusinessRole))throw new Error('אין לך הרשאה להזמין חברי צוות.');
 const values=Object.fromEntries(new FormData(form));
 const invitation=await sharedApi().createInvitation(window.mtSupabase,{
  businessId:sharedBusinessId,email:values.email,role:values.role,actorRole:sharedBusinessRole
 });
 const url=new URL(window.location.href);url.searchParams.set('business_invite',invitation.invite_token);
 sharedInviteUrl=url.toString();await loadSharedTeam();render();toast('קישור ההזמנה נוצר. שתף אותו ידנית עם הנמען.');
}

function toast(s){if(typeof showToast==='function')showToast(s);else alert(s)}
function sum(arr,fn){return arr.reduce((n,x)=>n+fn(x),0)}
function currentEntries(){return data.entries.filter(x=>String(x.date).slice(0,7)===month())}
function monthTotals(){const a=currentEntries(),inc=sum(a.filter(x=>x.kind==='income'),x=>+x.amount),out=sum(a.filter(x=>x.kind==='expense'),x=>+x.amount);return{inc,out,net:inc-out}}
function active(key){return (profile.modules||[]).includes(key)}
function defaultProfile(f){return{name:f.name.trim(),type:f.type,vat:Number(f.vat||18),modules:[...TYPES[f.type].modules,'accounting']}}
function onboarding(){return `<div class="business-hero"><h2>העסק שלך, בדרך שלך.</h2><p>בחר את סוג העסק. MONEYTRACE תתאים את לוח הבקרה, הכלים וההמלצות לפעילות שלך. הנתונים העסקיים נשמרים בנפרד מהנתונים האישיים.</p></div><section class="business-section"><h3>בוא נגדיר את העסק שלך</h3><p>אפשר לשנות את סוג העסק ואת הכלים בכל שלב.</p><form id="bizSetup"><label style="display:grid;gap:6px;font-size:12px;color:#aab7ca">שם העסק<input name="name" required placeholder="למשל: הקפה של צבי"></label><div class="business-type-grid">${Object.entries(TYPES).map(([k,t])=>`<label class="business-type"><input type="radio" name="type" value="${k}" ${k==='retail'?'checked':''}><b>${t.name}</b><small>${t.desc}</small></label>`).join('')}</div><div class="form-row"><label>שיעור מע״מ לצורך הערכה בלבד (%)<input name="vat" type="number" min="0" max="100" value="18"></label><div class="business-alert">המעקב כאן הוא כלי ניהולי בלבד. הוא אינו מפיק חשבונית מס רשמית ואינו מחליף רואה חשבון.</div></div><button class="primary" type="submit">יצירת סביבת העסק שלי</button></form></section>`}
function stat(label,value,note=''){return `<article class="business-stat"><small>${label}</small><strong>${value}</strong><div class="business-kpi-note">${note}</div></article>`}
function formEntry(){return `<form class="business-form" id="bizEntry"><h4>＋ הוספת הכנסה או הוצאה</h4><label>תיאור<input name="title" required placeholder="מכירה, שכירות, ציוד..."></label><div class="form-row"><label>סוג<select name="kind"><option value="income">הכנסה</option><option value="expense">הוצאה</option></select></label><label>סכום (₪)<input name="amount" type="number" min="0.01" step="0.01" required></label></div><div class="form-row"><label>קטגוריה<input name="category" placeholder="מכירות / שכר / חומרי גלם"></label><label>תאריך<input name="date" type="date" value="${today()}" required></label></div><button class="primary">שמירת תנועה עסקית</button></form>`}
function customerForm(){return `<form class="business-form" id="bizCustomer"><h4>＋ הוספת כרטיס לקוח</h4><label>שם הלקוח / העסק<input name="name" required maxlength="120" autocomplete="organization"></label><div class="form-row"><label>סוג לקוח<select name="kind"><option value="business">עסק</option><option value="person">אדם פרטי</option></select></label><label>ח.פ. / ע.מ. / ת.ז. (אופציונלי)<input name="registration" maxlength="30"></label></div><div class="form-row"><label>טלפון<input name="phone" type="tel" autocomplete="tel"></label><label>אימייל<input name="email" type="email" autocomplete="email"></label></div><div class="form-row"><label>תנאי תשלום<select name="paymentTerms"><option value="immediate">מיידי</option><option value="15">שוטף + 15</option><option value="30" selected>שוטף + 30</option><option value="60">שוטף + 60</option><option value="other">אחר / לפי הסכם</option></select></label><label>כתובת<input name="address" maxlength="180" autocomplete="street-address"></label></div><label>הערות פנימיות<textarea name="notes" rows="2" maxlength="500" placeholder="איש קשר, העדפות או פרטים חשובים..."></textarea></label><button class="secondary">שמירת כרטיס לקוח</button><small class="business-muted">הפרטים נשמרים בסביבת העסק שלך ומסונכרנים לחשבון המחובר.</small></form>`}
function supplierForm(){return `<form class="business-form" id="bizSupplier"><h4>＋ הוספת כרטיס ספק</h4><label>שם הספק / העסק<input name="name" required maxlength="120" autocomplete="organization"></label><div class="form-row"><label>ח.פ. / ע.מ. (אופציונלי)<input name="registration" maxlength="30"></label><label>טלפון<input name="phone" type="tel" autocomplete="tel"></label></div><div class="form-row"><label>אימייל<input name="email" type="email" autocomplete="email"></label><label>תחום / הערה<input name="note" maxlength="180"></label></div><button class="secondary">שמירת ספק</button></form>`}
function productForm(){return `<form class="business-form" id="bizProduct"><h4>＋ הוספת מוצר / פריט מלאי</h4><label>שם המוצר<input name="name" required></label><div class="form-row"><label>כמות במלאי<input name="stock" type="number" min="0" value="0"></label><label>נקודת הזמנה מחדש<input name="reorder" type="number" min="0" value="3"></label></div><div class="form-row"><label>עלות ליחידה (₪)<input name="cost" type="number" min="0" step="0.01" required></label><label>מחיר מכירה (₪)<input name="price" type="number" min="0" step="0.01" required></label></div><button class="secondary">שמירת מוצר</button></form>`}
function invoiceForm(){return `<form class="business-form" id="bizInvoice"><h4>＋ דרישת תשלום / טיוטת חשבונית</h4><label>לקוח<input name="customer" required placeholder="שם הלקוח"></label><label>תיאור השירות / המוצר<input name="title" required></label><div class="form-row"><label>סכום (₪)<input name="amount" type="number" min="0.01" step="0.01" required></label><label>תאריך לתשלום<input name="due" type="date" value="${today()}" required></label></div><button class="secondary">יצירת דרישת תשלום</button><small class="business-muted">מסמך מעקב פנימי בלבד — אינו חשבונית מס/קבלה רשמית.</small></form>`}
function listRows(items,empty,renderer){return items.length?`<div class="business-list">${items.map(renderer).join('')}</div>`:`<div class="business-empty">${empty}</div>`}
function renderSyncStatus(){
 const state=cloudConflict?'conflict':/Syncing|Connecting|טוען/.test(cloudStatus)?'syncing':cloudReady?(cloudStatus==='Ready to sync'||cloudStatus==='Ready to set up shared business'?'ready':'synced'):window.mtUser?.id?'paused':'local';
 const labels={
  conflict:['נדרש טיפול בסנכרון','יש עותק מקומי שלא אושר. הורד גיבוי לפני טעינת גרסת הענן.'],
  syncing:['הסנכרון מתבצע','השינויים נשמרים במכשיר בזמן שליחתם לענן.'],
  synced:['מסונכרן לענן','העדכון האחרון אושר על ידי הענן.'],
  ready:['הסנכרון זמין','נתונים חדשים יועלו לאחר שמירת שינוי.'],
  paused:['הסנכרון מושהה','השינויים נשמרים במכשיר. אפשר לנסות להתחבר שוב.'],
  local:['נשמר במכשיר זה','נתוני העסק המקומיים אינם מסונכרנים לחשבון.']
 };
 const [title,detail]=labels[state];
 let actions='';
 if(state==='conflict'){
  actions='<button type="button" id="bizDownloadConflict">הורדת גיבוי מקומי</button>';
  actions+=activeSharedWorkspace()?'<button type="button" id="bizUseCloudVersion">טעינת גרסת הענן</button>':'<button type="button" id="bizKeepLocalVersion">השארת המכשיר והעלאה</button><button type="button" id="bizUseCloudVersion">טעינת גרסת הענן</button>';
 }else if(state==='paused')actions='<button type="button" id="bizRetrySync">ניסיון סנכרון חוזר</button>';
 const role=activeSharedWorkspace()?'<small class="business-sync-role">סביבת עבודה משותפת · '+esc(sharedRoleName(sharedBusinessRole))+'</small>':'';
 return '<section class="business-sync-card is-'+state+'" role="status" aria-live="polite"><span class="business-sync-indicator" aria-hidden="true"></span><div class="business-sync-copy"><b>'+title+'</b><small>'+detail+'</small>'+role+'</div>'+(actions?'<div class="business-sync-actions">'+actions+'</div>':'')+'</section>';
}async function retryCloudSync(){
 if(activeSharedWorkspace()){await retrySharedCloudSync();return}
 cloudStatus='Connecting to cloud…';render();await hydrateCloud();render()
}
async function retrySharedCloudSync(){
 const userId=window.mtUser?.id,businessId=sharedBusinessId,role=sharedBusinessRole,api=sharedApi();
 if(!userId||!businessId)return;
 const generation=++cloudGeneration;cloudReady=false;cloudStatus='מתחבר לסביבת העסק…';render();
 try{
  const pendingRaw=localStorage.getItem(PENDING(userId)),guards=window.MTBusinessCloudSyncGuards;
  const pending=guards?.parsePending(pendingRaw);
  if(pendingRaw&&!pending)throw new Error('עותק הסנכרון המקומי אינו קריא. הורד גיבוי לפני כל פעולה.');
  const remote=await api.loadWorkspace(window.mtSupabase,businessId,role);
  if(generation!==cloudGeneration||window.mtUser?.id!==userId||sharedBusinessId!==businessId)return;
  const revision=Number(remote?.revision||0);
  if(pending){
   if(!guards?.canRetryPending(pending,revision)){
    cloudRevision=revision;cloudConflict=true;cloudStatus='Conflict — shared workspace changed';render();return;
   }
   cloudRevision=revision;cloudConflict=false;cloudReady=true;cloudStatus='Syncing…';
   await queueSharedCloudSave(pending.snapshot);return;
  }
  if(remote){
   const local=snapshotFor(userId);
   if(hasWorkspaceData(local)&&JSON.stringify(local)!==JSON.stringify(remote.payload)){
    persistPending(userId,local,null);cloudRevision=revision;cloudConflict=true;cloudStatus='Conflict — local and shared cloud copies preserved';render();return;
   }
   profile=remote.payload.profile||null;data={...blank(),...(remote.payload.data||{})};
   writeLocalSnapshot();cloudRevision=revision;cloudConflict=false;cloudReady=true;cloudStatus='Synced to shared business';
  }else if(role==='owner'){
   cloudRevision=0;cloudConflict=false;cloudReady=true;cloudStatus='Ready to set up shared business';
  }else throw new Error('בעל העסק עדיין לא אתחל את סביבת העבודה.');
  await loadSharedTeam();render();
 }catch(error){
  if(generation===cloudGeneration&&window.mtUser?.id===userId){cloudReady=false;cloudStatus='Shared workspace unavailable — local data preserved';render();toast(error.message||'הסנכרון העסקי עדיין אינו זמין. העותק המקומי נשמר.')}
 }
}
async function keepLocalVersion(){
 const userId=window.mtUser?.id,client=window.mtSupabase;if(!userId||!client)return;
 if(!confirm('הורד תחילה גיבוי מקומי. להעלות את העותק שבמכשיר ולדרוס את הגרסה הנוכחית בענן?'))return;
 const generation=++cloudGeneration;cloudReady=false;cloudStatus='Connecting to cloud…';render();
 try{
  await cloudQueue;
  const {data:row,error}=await client.from('mt_business_workspace_data').select('payload,revision').eq('user_id',userId).maybeSingle();
  if(error)throw error;if(generation!==cloudGeneration||window.mtUser?.id!==userId)return;
  cloudRevision=Number(row?.revision||0);const snapshot=snapshotFor(userId);
  const pending=window.MTBusinessCloudSyncGuards?.createPending(snapshot,cloudRevision)||{version:1,baseRevision:cloudRevision,snapshot};
  localStorage.setItem(PENDING(userId),JSON.stringify(pending));cloudConflict=false;cloudReady=true;queueCloudSave(snapshot);render();
 }catch(error){if(generation===cloudGeneration&&window.mtUser?.id===userId){cloudReady=false;cloudConflict=true;cloudStatus='Conflict — unsynced local copy preserved';render();toast(error.message||'לא ניתן לטעון את הגרסה העדכנית. העותק המקומי נשמר.')}}
}
async function useCloudVersion(){
 if(activeSharedWorkspace()){await reloadSharedWorkspace();return}
 const userId=window.mtUser?.id,client=window.mtSupabase;if(!userId||!client)return;
 if(!confirm('הורד תחילה גיבוי מקומי. להחליף את העותק המקומי בגרסה הנוכחית שבענן?'))return;
 const generation=++cloudGeneration;cloudReady=false;cloudStatus='Connecting to cloud…';render();
 try{
  await cloudQueue;
  const {data:row,error}=await client.from('mt_business_workspace_data').select('payload,revision').eq('user_id',userId).maybeSingle();
  if(error)throw error;if(generation!==cloudGeneration||window.mtUser?.id!==userId)return;
  if(!row?.payload)throw new Error('לא נמצאה גרסת ענן. העותק המקומי נשמר ללא שינוי.');
  profile=row.payload.profile||null;data={...blank(),...(row.payload.data||{})};
  legacyAccountingImportCloudAcknowledged=data.accountingLegacyImport?.version===1&&data.accountingLegacyImport?.status==='completed';
  writeLocalSnapshot();
  localStorage.removeItem(PENDING(userId));cloudRevision=Number(row.revision||1);cloudConflict=false;cloudReady=true;cloudStatus='Synced to cloud';render();toast('גרסת הענן נטענה.');
 }catch(error){if(generation===cloudGeneration&&window.mtUser?.id===userId){cloudReady=false;cloudConflict=true;cloudStatus='Conflict — unsynced local copy preserved';render();toast(error.message||'לא ניתן לטעון את גרסת הענן. העותק המקומי נשמר.')}}
}
function renderDashboard(){
 const t=monthTotals(),openRows=data.invoices.filter(x=>x.status!=='paid'),open=sum(openRows,x=>+x.amount),overdue=openRows.filter(x=>x.due&&x.due<today()),dueSoon=openRows.filter(x=>x.due&&x.due>=today()&&x.due<=new Date(Date.now()+7*86400000).toISOString().slice(0,10)),low=data.products.filter(x=>x.stock<=x.reorder);
 const customers=new Set(data.customers.map(x=>String(x.name).trim().toLocaleLowerCase('he'))).size;
 const bills=data.supplierBills||[],openBills=bills.filter(x=>x.status!=='paid'),payable=sum(openBills,x=>Number(x.amount)||0),overdueBills=openBills.filter(x=>x.due&&x.due<today()),billsDueSoon=openBills.filter(x=>x.due&&x.due>=today()&&x.due<=new Date(Date.now()+7*86400000).toISOString().slice(0,10));
 const netOutstanding=open-payable,due7=sum(billsDueSoon,x=>Number(x.amount)||0);

 const recent=data.entries.slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,5);
 const cats={};data.entries.filter(x=>x.kind==='expense'&&String(x.date).slice(0,7)===month()).forEach(x=>cats[x.category||'אחר']=(cats[x.category||'אחר']||0)+Number(x.amount||0));
 const top=Object.entries(cats).sort((a,b)=>b[1]-a[1]).slice(0,3),max=Math.max(1,...top.map(x=>x[1]));
 const health=overdue.length?'דורש טיפול':low.length?'כדאי לבדוק מלאי':t.net<0?'מעקב נדרש':'נראה תקין';
 const healthText=overdue.length?overdue.length+' דרישות תשלום באיחור':low.length?low.length+' פריטי מלאי מתחת לנקודת החידוש':t.net<0?'ההוצאות החודש גבוהות מההכנסות':'אין כרגע התראות דחופות';
 return '<section class="business-finance-strip"><div class="business-finance-heading"><div><b>תמונת התחייבויות וגבייה</b><small>יתרות פתוחות — לא יתרת מזומן בבנק</small></div><span class="business-finance-note">מחושב מהרשומות שהוזנו</span></div><div class="business-finance-grid"><button type="button" data-biz-view="invoices"><small>לקוחות חייבים לנו</small><strong>'+money(open)+'</strong><span>'+openRows.length+' דרישות פתוחות · '+overdue.length+' באיחור</span></button><button type="button" data-biz-view="suppliers"><small>אנחנו חייבים לספקים</small><strong>'+money(payable)+'</strong><span>'+openBills.length+' חשבונות פתוחים · '+overdueBills.length+' באיחור</span></button><div><small>יתרה פתוחה נטו</small><strong class="'+(netOutstanding>=0?'business-positive':'business-negative')+'">'+money(netOutstanding)+'</strong><span>'+(netOutstanding>=0?'יותר כסף פתוח לגבייה':'יותר התחייבויות פתוחות')+'</span></div><div><small>לתשלום לספקים ב־7 ימים</small><strong>'+money(due7)+'</strong><span>'+billsDueSoon.length+' חשבונות ספק לתשלום</span></div></div><p class="business-finance-disclaimer">MONEYTRACE עדיין לא מחובר ליתרות בנק. הסכומים משקפים חשבוניות וחשבונות ספק שהוזנו, ולא יתרת מזומן זמינה או תחזית בנקאית מלאה.</p></section>'+ `<section class="business-dashboard-head"><div><span class="business-eyebrow">BUSINESS OVERVIEW</span><h3>שלום, ${userContent(profile.name)}</h3><p>תמונת מצב עסקית · ${new Date().toLocaleDateString('he-IL',{month:'long',year:'numeric'})}</p></div><div class="business-health ${overdue.length||t.net<0?'warning':''}"><span></span><div><b>${health}</b><small>${esc(healthText)}</small></div></div></section>
 <div class="business-kpi-grid">${stat('הכנסות החודש',money(t.inc),'סך הכנסות שתועדו')}${stat('הוצאות החודש',money(t.out),'סך הוצאות שתועדו')}${stat('רווח תפעולי',money(t.net),t.net>=0?'לפני מס ועלויות חסרות':'הפסד לפי הנתונים שהוזנו')}${stat('כסף שטרם נגבה',money(open),openRows.length+' דרישות פתוחות')}</div>
 <section class="business-quick-actions"><div><b>פעולות מהירות</b><small>הפעולות הנפוצות בעסק</small></div><div class="business-quick-buttons"><button data-biz-view="invoices">＋ דרישת תשלום</button><button data-biz-view="customers">＋ לקוח חדש</button><button data-biz-view="dashboard" data-biz-action="new-entry">＋ תנועה עסקית</button><button data-biz-view="reports">↧ דוחות</button></div></section>
 <div class="business-dashboard-columns"><section class="business-section business-dashboard-card"><div class="business-card-title"><div><h3>גבייה ומעקב תשלומים</h3><p>מה דורש טיפול בימים הקרובים</p></div><button class="business-link" data-biz-view="invoices">לכל הגבייה ←</button></div><div class="business-collection-stats"><div><b>${money(open)}</b><small>פתוח לגבייה</small></div><div><b>${overdue.length}</b><small>באיחור</small></div><div><b>${dueSoon.length}</b><small>בשבוע הקרוב</small></div></div>${overdue.length?'<div class="business-alert business-alert-danger">יש דרישות תשלום באיחור. מומלץ ליצור קשר עם הלקוחות.</div>':openRows.length?'<div class="business-alert">יש יתרה פתוחה לגבייה. כדאי לעקוב אחרי מועדי התשלום.</div>':'<div class="business-empty">אין כרגע דרישות תשלום פתוחות.</div>'}${listRows(openRows.slice().sort((a,b)=>String(a.due).localeCompare(String(b.due))).slice(0,4),'כל דרישות התשלום סומנו כשולמו.',x=>`<div class="business-row"><div><b>${userContent(x.customer)}</b><small>${userContent(x.title)} · ${x.due&&x.due<today()?'באיחור · ': 'לתשלום · '}${x.due?userContent(x.due):'ללא תאריך'}</small></div><strong>${money(x.amount)}</strong></div>`)}</section>
 <section class="business-section business-dashboard-card"><div class="business-card-title"><div><h3>תמונת העסק</h3><p>מדדים תפעוליים מרכזיים</p></div></div><div class="business-mini-metrics"><div><span>לקוחות רשומים</span><b>${customers}</b></div><div><span>מוצרים במלאי</span><b>${data.products.length}</b></div><div><span>פריטים לחידוש מלאי</span><b>${low.length}</b></div><div><span>שווי מלאי לפי עלות</span><b>${money(sum(data.products,x=>x.stock*x.cost))}</b></div></div>${low.length?'<div class="business-alert business-alert-warning">בדוק את המלאי של '+low.length+' פריטים.</div>':'<div class="business-empty">אין פריטי מלאי שמחייבים חידוש כרגע.</div>'}</section></div>
 <div class="business-dashboard-columns"><section class="business-section business-dashboard-card"><div class="business-card-title"><div><h3>הוצאות לפי קטגוריה</h3><p>החודש בלבד</p></div><button class="business-link" data-biz-view="profit">ניתוח רווחיות ←</button></div>${top.length?top.map(([name,value])=>`<div class="business-bar-row"><div><span>${userContent(name)}</span><b>${money(value)}</b></div><div class="business-bar-track"><i style="width:${Math.max(2,value/max*100)}%"></i></div></div>`).join(''):'<div class="business-empty">הזן הוצאות כדי לראות את החלוקה.</div>'}</section>
 <section class="business-section business-dashboard-card"><div class="business-card-title"><div><h3>פעילות אחרונה</h3><p>התנועות האחרונות שהוזנו</p></div><button class="business-link" data-biz-view="cashflow">לתזרים ←</button></div>${listRows(recent,'עדיין לא הוזנו תנועות עסקיות.',x=>`<div class="business-row"><div><b>${userContent(x.title)}</b><small>${x.category?userContent(x.category):'ללא קטגוריה'} · ${userContent(x.date)}</small></div><strong class="${x.kind==='income'?'business-positive':'business-negative'}">${x.kind==='income'?'+':'−'}${money(x.amount)}</strong></div>`)}</section></div>`;
}
function renderCustomers(){
 const norm=s=>String(s||'').trim().toLocaleLowerCase('he');
 const invoiceRows=data.invoices.filter(x=>x.status!=='paid');
 const receivables={};invoiceRows.forEach(x=>{const k=norm(x.customer);receivables[k]=(receivables[k]||0)+Number(x.amount||0)});
 const overdueNames=new Set(invoiceRows.filter(x=>x.due&&x.due<today()).map(x=>norm(x.customer)));
 const sorted=data.customers.slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'he'));
 const openTotal=sum(Object.values(receivables),x=>x);
 const cards=sorted.map(x=>{
  const key=norm(x.name), balance=receivables[key]||0;
  const history=data.invoices.filter(i=>norm(i.customer)===key).sort((a,b)=>String(b.due).localeCompare(String(a.due)));
  const overdue=overdueNames.has(key),paid=sum(history.filter(i=>i.status==='paid'),i=>Number(i.amount||0));
  const contact=x.phone?'<a href="tel:'+esc(x.phone)+'">☎ '+esc(x.phone)+'</a>':'';
  const email=x.email?'<a href="mailto:'+esc(x.email)+'">✉ '+esc(x.email)+'</a>':'';
  return `<article class="business-customer-card" data-customer-search="${esc((x.name+' '+(x.phone||'')+' '+(x.email||'')+' '+(x.registration||'')).toLocaleLowerCase('he'))}"><div class="business-customer-head"><div><b>${userContent(x.name)}</b><small>${x.kind==='person'?'לקוח פרטי':'לקוח עסקי'} ${x.registration?'· '+esc(x.registration):''}</small></div><span class="business-customer-balance ${overdue?'business-negative':''}">${balance?money(balance)+' פתוח':'אין יתרה פתוחה'}</span></div><div class="business-customer-contact">${contact}${email}</div><div class="business-customer-meta"><span>תנאי תשלום: ${esc(({immediate:'מיידי','15':'שוטף + 15','30':'שוטף + 30','60':'שוטף + 60',other:'לפי הסכם'})[x.paymentTerms]||'לא הוגדר')}</span>${x.address?'<span>'+esc(x.address)+'</span>':''}</div>${x.notes?'<p class="business-customer-notes">'+esc(x.notes)+'</p>':''}<div class="business-customer-footer"><small>${history.length} דרישות תשלום · ${money(paid)} נגבה בעבר ${overdue?'· קיים חוב באיחור':''}</small><button type="button" class="business-chip" data-biz-customer-history="${esc(x.id)}">היסטוריית תשלומים</button><button type="button" class="business-chip" data-biz-delete="customer" data-id="${esc(x.id)}">מחיקה</button></div><div class="business-customer-history hidden" id="bizCustomerHistory-${esc(x.id)}">${history.length?history.map(i=>'<div class="business-row"><div><b>'+esc(i.title)+'</b><small>'+esc(i.due||'ללא תאריך')+' · '+(i.status==='paid'?'שולם':i.due&&i.due<today()?'באיחור':'פתוח')+'</small></div><strong>'+money(i.amount)+'</strong></div>').join(''):'<small>אין עדיין דרישות תשלום ללקוח הזה.</small>'}</div></article>`;
 }).join('');
 return `<section class="business-section"><div class="business-card-title"><div><h3>ניהול לקוחות</h3><p>כרטיסי לקוח, פרטי קשר, תנאי תשלום והיסטוריית גבייה</p></div></div><div class="business-grid">${stat('לקוחות רשומים',data.customers.length)}${stat('לקוחות עם יתרה פתוחה',Object.keys(receivables).length)}${stat('סך יתרות פתוחות',money(openTotal))}</div><div class="business-forms">${customerForm()}<div class="business-form"><div class="business-card-title"><h4>מאגר לקוחות</h4><input id="bizCustomerSearch" type="search" placeholder="חיפוש שם, טלפון או מספר מזהה..." aria-label="חיפוש לקוחות"></div>${cards||'<div class="business-empty">אין לקוחות עדיין. הוסף לקוח ראשון כדי להתחיל.</div>'}</div></div></section>`;
}
function renderSuppliers(){
 data.supplierBills=data.supplierBills||[];
 const open=data.supplierBills.filter(x=>x.status!=='paid'),overdue=open.filter(x=>x.due&&x.due<today());
 const supplierName=id=>data.suppliers.find(s=>s.id===id)?.name||'ספק שהוסר';
 const options=data.suppliers.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+'</option>').join('');
 const billForm=data.suppliers.length?`<form class="business-form" id="bizSupplierBill"><h4>＋ רישום חשבון ספק / הוצאה לתשלום</h4><label>ספק<select name="supplierId" required>${options}</select></label><div class="form-row"><label>מספר חשבונית / אסמכתא<input name="reference" maxlength="60"></label><label>תיאור ההוצאה<input name="title" required maxlength="140" placeholder="סחורה, שכירות, שירות..."></label></div><div class="form-row"><label>סכום לתשלום (₪)<input name="amount" type="number" min="0.01" step="0.01" required></label><label>מועד תשלום<input name="due" type="date" value="${today()}" required></label></div><label>קטגוריה<input name="category" maxlength="80" placeholder="סחורה / שכירות / שירותים"></label><button class="secondary">שמירת חשבון ספק</button><small class="business-muted">החשבון יופיע כהתחייבות צפויה. הוצאה בפועל תירשם רק בסימון החשבון כשולם.</small></form>`:'<div class="business-alert">הוסף ספק כדי להתחיל לרשום חשבונות והוצאות לתשלום.</div>';
 const bills=listRows(data.supplierBills.slice().sort((a,b)=>String(a.due).localeCompare(String(b.due))),'אין חשבונות ספקים רשומים עדיין.',x=>`<div class="business-row"><div><b>${userContent(supplierName(x.supplierId))} · ${money(x.amount)}</b><small>${userContent(x.title)} ${x.reference?'· אסמכתא '+esc(x.reference):''} · ${userContent(x.due)} · ${x.status==='paid'?'שולם':x.due<today()?'באיחור':'ממתין לתשלום'}</small></div><div class="business-actions">${x.status!=='paid'?'<button data-biz-supplier-paid="'+esc(x.id)+'">סמן כשולם</button><button data-biz-delete="supplierBill" data-id="'+esc(x.id)+'">×</button>':'<span class="business-chip">נרשם כהוצאה</span>'}</div></div>`);
 const suppliers=listRows(data.suppliers,'אין ספקים עדיין.',x=>{const billsFor=data.supplierBills.filter(b=>b.supplierId===x.id),balance=sum(billsFor.filter(b=>b.status!=='paid'),b=>Number(b.amount||0));return `<div class="business-row"><div><b>${userContent(x.name)}</b><small>${esc(x.phone||'')} ${x.email?'· '+esc(x.email):''} ${x.registration?'· '+esc(x.registration):''} ${x.note?'· '+esc(x.note):''}</small><small>${billsFor.length} חשבונות · יתרה לתשלום: ${money(balance)}</small></div><button class="business-chip" data-biz-delete="supplier" data-id="${esc(x.id)}">מחיקה</button></div>`});
 return `<section class="business-section"><h3>ניהול ספקים ותשלומים</h3><p>כרטיסי ספק, חשבונות פתוחים והוצאות שנרשמות בעת התשלום בפועל.</p><div class="business-grid">${stat('ספקים רשומים',data.suppliers.length)}${stat('חשבונות פתוחים',open.length)}${stat('יתרה לתשלום',money(sum(open,x=>Number(x.amount||0))))}${stat('חשבונות באיחור',overdue.length)}</div><div class="business-forms">${supplierForm()}<div class="business-form"><h4>מאגר ספקים</h4>${suppliers}</div></div><div class="business-forms" style="margin-top:14px">${billForm}<div class="business-form"><h4>חשבונות ספקים</h4>${bills}</div></div></section>`;
}
function renderInvoices(){
 const rows=data.invoices.slice().sort((a,b)=>String(a.due).localeCompare(String(b.due))),open=rows.filter(x=>x.status!=='paid'),paid=rows.filter(x=>x.status==='paid'),collected=rows.filter(x=>x.status==='paid'&&x.incomeEntryId&&data.entries.some(entry=>String(entry.id)===String(x.incomeEntryId))),overdue=open.filter(x=>x.due&&x.due<today());
 return `<section class="business-section"><div class="business-card-title"><div><h3>חשבוניות וגבייה</h3><p>ניהול דרישות תשלום ומעקב אחרי גבייה. מסמכים פנימיים בלבד.</p></div></div><div class="business-grid">${stat('פתוח לגבייה',money(sum(open,x=>+x.amount)),open.length+' דרישות')}${stat('באיחור',money(sum(overdue,x=>+x.amount)),overdue.length+' דרישות')}${stat('תקבולים שנרשמו',money(sum(collected,x=>+x.amount)),collected.length+' תקבולים בפועל')}${stat('סה״כ דרישות',rows.length)}</div><div class="business-forms">${invoiceForm()}<div class="business-form"><h4>כל דרישות התשלום</h4>${listRows(rows,'אין דרישות תשלום עדיין.',x=>`<div class="business-row"><div><b>${userContent(x.customer)} · ${money(x.amount)}</b><small>${userContent(x.title)} · לתשלום עד ${userContent(x.due)} · ${x.status==='paid'?(x.incomeEntryId?'תקבול נרשם':'סומן כשולם בעבר · ללא תנועת תקבול'):x.due&&x.due<today()?'באיחור':'פתוח'}</small></div><div class="business-actions">${x.status!=='paid'?`<button data-biz-paid="${esc(x.id)}">רשום תקבול מלא</button>`:''}<button data-biz-delete="invoice" data-id="${esc(x.id)}">×</button></div></div>`)}</div></div><small class="business-muted">רישום תקבול מלא יוצר גם תנועת הכנסה עסקית בתאריך הקבלה. תקבולים חלקיים עדיין אינם נתמכים. דרישות שסומנו כשולמו בגרסה קודמת לא יומרו אוטומטית לתנועות, כי לא נשמר עבורן תאריך קבלה אמין. המערכת אינה שולחת חשבוניות ואינה מפיקה חשבונית מס/קבלה רשמית.</small></section>`;
}
function renderInventory(){const value=sum(data.products,x=>x.stock*x.cost);return `<section class="business-section"><h3>מלאי ומוצרים</h3><p>מעקב כמויות, עלות, מחיר מכירה ורווח גולמי משוער.</p><div class="business-alert">שווי מלאי לפי עלות: ${money(value)} · ${data.products.filter(x=>x.stock<=x.reorder).length} פריטים דורשים בדיקה</div><div class="business-forms">${productForm()}<div class="business-form"><h4>מוצרים</h4>${listRows(data.products,'אין מוצרים. הוסף מוצר ראשון כדי להתחיל לנהל מלאי.',x=>`<div class="business-row"><div><b>${userContent(x.name)}</b><small>מלאי: ${x.stock} · עלות ${money(x.cost)} · מחיר ${money(x.price)} · רווח גולמי ${money(x.price-x.cost)}</small></div><div class="business-actions"><button data-biz-stock="${esc(x.id)}" data-delta="-1">−</button><button data-biz-stock="${esc(x.id)}" data-delta="1">＋</button><button data-biz-delete="product" data-id="${esc(x.id)}">×</button></div></div>`)}</div></div></section>`}
function renderCashflow(){
 const t=monthTotals(),supplierOutflows=(data.supplierBills||[]).filter(x=>x.status!=='paid'&&x.due).map(x=>({id:'supplier-'+x.id,kind:'expense',amount:x.amount,date:x.due,title:'תשלום לספק: '+(data.suppliers.find(s=>s.id===x.supplierId)?.name||'ספק')+' — '+x.title})),forecast=window.MTBusinessAccounting.cashflowForecast([...data.entries,...supplierOutflows],data.invoices,today(),30);
 const schedule=forecast.schedule.slice(0,8);
 const scheduleHtml=schedule.length?'<div class="business-list">'+schedule.map(x=>'<div class="business-row"><div><b>'+esc(x.label)+'</b><small>'+esc(x.date)+' · '+(x.kind==='receivable'?'גבייה צפויה':x.kind==='income'?'הכנסה מתוכננת':'הוצאה מתוכננת')+'</small></div><strong class="'+(x.kind==='expense'?'business-negative':'business-positive')+'">'+(x.kind==='expense'?'−':'+')+money(x.amount)+'</strong></div>').join('')+'</div>':'<div class="business-empty">אין כרגע גבייה או תנועות מתוכננות עם תאריך ב־30 הימים הקרובים.</div>';
 return '<section class="business-section"><h3>תזרים מזומנים · 30 הימים הקרובים</h3><p>תחזית ניהולית על בסיס מועדי גבייה ותנועות עתידיות שהוזנו. אין כאן חיבור לחשבון הבנק.</p><div class="business-grid">'+stat('נטו החודש',money(t.net),'בפועל לפי תנועות שתועדו')+stat('גבייה צפויה',money(forecast.receivablesDue),'דרישות פתוחות שמועדן ב־30 הימים הקרובים')+stat('דרישות באיחור',money(forecast.overdueReceivables),'מוצגות בנפרד ואינן נספרות כגבייה צפויה')+stat('הוצאות מתוכננות',money(forecast.plannedExpenses),'תנועות עתידיות שהוזנו')+'</div><div class="business-alert">שינוי צפוי בתזרים: '+money(forecast.netExpectedMovement)+' (גבייה צפויה + הכנסות מתוכננות − הוצאות מתוכננות). זה אינו יתרת בנק או הבטחה לגבייה.</div><h4 style="margin-top:18px">תנועות וגבייה קרובות</h4>'+scheduleHtml+'<small class="business-muted">התחזית אינה כוללת הוצאות חוזרות שלא הוזנו, חיובים בנקאיים לא מתועדים או חשבוניות ללא תאריך יעד. מלאי לפי עלות: '+money(sum(data.products,x=>x.stock*x.cost))+'</small></section>';
}

function renderProfit(){const by={};data.entries.filter(x=>x.kind==='expense'&&x.date.slice(0,7)===month()).forEach(x=>by[x.category||'אחר']=(by[x.category||'אחר']||0)+x.amount);const rows=Object.entries(by).sort((a,b)=>b[1]-a[1]);const prods=data.products.slice().sort((a,b)=>(b.price-b.cost)-(a.price-a.cost));return `<section class="business-section"><h3>רווחיות העסק</h3><p>ניתוח תפעולי על בסיס הנתונים שהוזנו. לא כולל בהכרח מסים, שכר, פחת או עלויות שלא תועדו.</p><div class="business-grid">${stat('רווח גולמי פוטנציאלי במלאי',money(sum(data.products,x=>(x.price-x.cost)*x.stock)))}${stat('שיעור רווח גולמי ממוצע',data.products.length?(sum(data.products,x=>x.price-x.cost)/Math.max(1,sum(data.products,x=>x.price))*100).toFixed(1)+'%':'—')}${stat('מספר מוצרים',data.products.length)}${stat('הוצאות החודש',money(monthTotals().out))}</div><h4>הוצאות לפי קטגוריה</h4>${listRows(rows,'אין הוצאות מתועדות החודש.',x=>`<div class="business-row"><b>${userContent(x[0])}</b><strong>${money(x[1])}</strong></div>`)}<h4 style="margin-top:18px">מוצרים לפי רווח ליחידה</h4>${listRows(prods.slice(0,8),'הוסף מוצרים כדי לראות רווחיות.',x=>`<div class="business-row"><div><b>${userContent(x.name)}</b><small>מחיר ${money(x.price)} · עלות ${money(x.cost)}</small></div><strong class="business-positive">${money(x.price-x.cost)} ליחידה</strong></div>`)}</section>`}
function renderTax(){const t=monthTotals(),vat=profile.vat||0,estimate=t.inc*vat/(100+vat);return `<section class="business-section"><h3>מעקב מסים ומע״מ</h3><p>כלי מעקב והערכה בלבד — אינו מחשב חבות מס סופית ואינו מחליף ייעוץ מקצועי.</p><form id="bizVat" class="business-form" style="max-width:420px"><label>שיעור מע״מ לצורך אומדן (%)<input name="vat" type="number" min="0" max="100" value="${profile.vat}"></label><button class="secondary">עדכון שיעור</button></form><div class="business-grid">${stat('הכנסות החודש',money(t.inc))}${stat('אומדן רכיב מע״מ בהכנסות',money(estimate),'בהנחה שהמחיר כולל מע״מ')}${stat('הוצאות החודש',money(t.out))}${stat('רווח תפעולי לפני מס',money(t.net))}</div><div class="business-alert">האומדן אינו מקזז מע״מ תשומות ואינו כולל מס הכנסה, ביטוח לאומי, פטורים או התאמות חשבונאיות. יש לאמת מול רואה חשבון.</div></section>`}
function renderReports(){const rows=data.entries.slice().sort((a,b)=>b.date.localeCompare(a.date));return `<section class="business-section"><h3>דוחות עסקיים</h3><p>ייצוא הפעילות העסקית בלבד לקובץ CSV שאפשר לפתוח ב־Excel.</p><button class="primary" id="bizExport">↓ ייצוא דוח עסקי CSV</button><div class="business-list" style="margin-top:14px">${listRows(rows.slice(0,12),'אין נתונים לדוח.',x=>`<div class="business-row"><div><b>${userContent(x.title)}</b><small>${userContent(x.date)} · ${x.category?userContent(x.category):''}</small></div><strong>${x.kind==='income'?'+':'−'}${money(x.amount)}</strong></div>`)}</div></section>`}
function renderStaff(){return `<section class="business-section"><h3>עובדים ומשמרות</h3><p>רישום עובדים ומעקב בסיסי אחר שעות עבודה ועלות משמרת. לא מערכת שכר.</p><div class="business-forms"><form class="business-form" id="bizStaff"><h4>＋ הוספת עובד / משמרת</h4><label>שם העובד<input name="name" required></label><div class="form-row"><label>תאריך<input name="date" type="date" value="${today()}" required></label><label>שעות עבודה<input name="hours" type="number" min="0" step="0.5" required></label></div><label>עלות לשעה (₪)<input name="rate" type="number" min="0" step="0.01" required></label><button class="secondary">שמירת משמרת</button></form><div class="business-form"><h4>משמרות שנרשמו</h4>${listRows(data.staff.slice().sort((a,b)=>b.date.localeCompare(a.date)),'אין משמרות עדיין.',x=>`<div class="business-row"><div><b>${userContent(x.name)}</b><small>${userContent(x.date)} · ${x.hours} שעות</small></div><strong>${money(x.hours*x.rate)}</strong></div>`)}</div></div></section>`}
function renderSpecial(){const type=profile.type;let title='ניהול פעילות ייעודית',desc='כלים שמתאימים לאופי העסק שלך.',form='';
if(type==='food'){title='תמחור מנות ומתכונים';desc='חשב עלות חומרי גלם למנה והשווה למחיר המכירה.';form=`<form class="business-form" id="bizSpecial"><h4>＋ הוספת מנה</h4><label>שם המנה<input name="name" required></label><div class="form-row"><label>עלות חומרי גלם למנה (₪)<input name="cost" type="number" min="0" step="0.01" required></label><label>מחיר בתפריט (₪)<input name="price" type="number" min="0" step="0.01" required></label></div><button class="secondary">שמירת מנה</button></form>`}
else if(type==='online'){title='הזמנות ומשלוחים';desc='עקוב אחרי הזמנות, עלות משלוח והחזרות.';form=`<form class="business-form" id="bizSpecial"><h4>＋ הזמנה חדשה</h4><label>מספר הזמנה / לקוח<input name="name" required></label><div class="form-row"><label>סכום הזמנה (₪)<input name="amount" type="number" min="0" step="0.01" required></label><label>עלות משלוח (₪)<input name="cost" type="number" min="0" step="0.01" value="0"></label></div><label>סטטוס<select name="status"><option>חדשה</option><option>נשלחה</option><option>נמסרה</option><option>הוחזרה</option></select></label><button class="secondary">שמירת הזמנה</button></form>`}
else if(type==='freelance'||type==='trades'){title='פרויקטים והצעות מחיר';desc='נהל עבודות, הצעות מחיר, סטטוס וסכום צפוי.';form=`<form class="business-form" id="bizSpecial"><h4>＋ פרויקט / הצעת מחיר</h4><label>שם פרויקט / לקוח<input name="name" required></label><div class="form-row"><label>סכום מוצע (₪)<input name="amount" type="number" min="0" step="0.01" required></label><label>עלות משוערת (₪)<input name="cost" type="number" min="0" step="0.01" value="0"></label></div><label>סטטוס<select name="status"><option>טיוטה</option><option>נשלחה ללקוח</option><option>אושרה</option><option>הושלמה</option><option>נדחתה</option></select></label><button class="secondary">שמירת פרויקט</button></form>`}
else if(type==='property'){title='נכסים ושכירויות';desc='מעקב אחר נכסים, שכר דירה והוצאות חודשיות.';form=`<form class="business-form" id="bizSpecial"><h4>＋ נכס / יחידת השכרה</h4><label>שם הנכס / כתובת<input name="name" required></label><div class="form-row"><label>שכר דירה חודשי (₪)<input name="amount" type="number" min="0" step="0.01" required></label><label>הוצאות חודשיות (₪)<input name="cost" type="number" min="0" step="0.01" value="0"></label></div><label>שוכר / הערה<input name="status"></label><button class="secondary">שמירת נכס</button></form>`}
else if(type==='manufacturing'){title='תכנון אצוות ייצור';desc='תעד כמויות ועלות ייצור משוערת לכל אצווה.';form=`<form class="business-form" id="bizSpecial"><h4>＋ אצוות ייצור</h4><label>מוצר / אצווה<input name="name" required></label><div class="form-row"><label>כמות יחידות<input name="amount" type="number" min="0" required></label><label>עלות כוללת (₪)<input name="cost" type="number" min="0" step="0.01" required></label></div><button class="secondary">שמירת אצווה</button></form>`}
else{title='מבצעים ופעילות מיוחדת';desc='תעד פעילות עסקית ייחודית, סכום וסטטוס.';form=`<form class="business-form" id="bizSpecial"><h4>＋ פעילות חדשה</h4><label>שם הפעילות<input name="name" required></label><div class="form-row"><label>סכום (₪)<input name="amount" type="number" min="0" step="0.01" value="0"></label><label>עלות (₪)<input name="cost" type="number" min="0" step="0.01" value="0"></label></div><label>סטטוס / הערה<input name="status"></label><button class="secondary">שמירה</button></form>`}
const rows=data.special.map(x=>{let extra=type==='food'?`עלות ${money(x.cost)} · מחיר ${money(x.price)} · רווח ${money(x.price-x.cost)}`:type==='property'?`שכירות ${money(x.amount)} · הוצאות ${money(x.cost)} · נטו ${money(x.amount-x.cost)}`:type==='online'?`סכום ${money(x.amount)} · משלוח ${money(x.cost)} · ${esc(x.status)}`:type==='manufacturing'?`${x.amount} יחידות · עלות ${money(x.cost)} · עלות ליחידה ${money(x.cost/Math.max(1,x.amount))}`:`סכום ${money(x.amount)} · עלות ${money(x.cost)} · ${esc(x.status||'')}`;return `<div class="business-row"><div><b>${userContent(x.name)}</b><small>${extra}</small></div><button class="business-chip" data-biz-delete="special" data-id="${esc(x.id)}">מחיקה</button></div>`}).join('');
return `<section class="business-section"><h3>${title}</h3><p>${desc}</p><div class="business-forms">${form}<div class="business-form"><h4>רשומות פעילות</h4>${rows?`<div class="business-list">${rows}</div>`:'<div class="business-empty">עדיין אין רשומות. הוסף את הראשונה.</div>'}</div></div></section>`}
function renderAI(){const t=monthTotals(),open=data.invoices.filter(x=>x.status!=='paid'),low=data.products.filter(x=>x.stock<=x.reorder),exp=data.entries.filter(x=>x.kind==='expense'&&x.date.slice(0,7)===month()),cats={};exp.forEach(x=>cats[x.category||'אחר']=(cats[x.category||'אחר']||0)+x.amount);const top=Object.entries(cats).sort((a,b)=>b[1]-a[1])[0];const insights=[...TYPES[profile.type].tips];if(t.net<0)insights.unshift(`העסק בהפסד תפעולי של ${money(Math.abs(t.net))} החודש לפי התנועות שהוזנו.`);else insights.unshift(`הרווח התפעולי המתועד החודש הוא ${money(t.net)} לפני מס ועלויות שלא הוזנו.`);if(open.length)insights.push(`${open.length} דרישות תשלום פתוחות בסך ${money(sum(open,x=>x.amount))}. מומלץ לבצע מעקב גבייה.`);if(low.length)insights.push(`בדוק חידוש מלאי עבור: ${low.map(x=>x.name).join(', ')}.`);if(top)insights.push(`קטגוריית ההוצאה הגבוהה ביותר החודש: ${top[0]} (${money(top[1])}).`);return `<section class="business-section"><h3>יועץ עסקי חכם</h3><p>כרגע זהו ניתוח מקומי לפי נתוני העסק, לא שיחה עם מודל GPT. הוא לא שולח נתונים לשרת חיצוני.</p><div class="business-alert">${insights.map(x=>'• '+esc(x)).join('<br>')}</div><form id="bizAsk" class="business-form"><h4>שאל את היועץ העסקי</h4><label>מה תרצה לבדוק?<input name="question" required placeholder="למשל: איך לשפר את הרווחיות שלי?"></label><button class="secondary">קבלת ניתוח</button><div id="bizAnswer" class="business-muted" aria-live="polite"></div></form></section>`}
function renderRelationalAccounting(){
 data.accountingManualOutbox=data.accountingManualOutbox||[];
 data.accountingReversalOutbox=data.accountingReversalOutbox||[];
 const state=relationalAccountingState,userId=window.mtUser?.id;
 if(state.userId!==userId&&userId&&cloudReady&&!cloudConflict){
  Promise.resolve().then(()=>loadRelationalAccountingLedger()).catch(error=>console.error(error));
  return '<section class="business-section"><h3>הנהלת חשבונות כפולה</h3><div class="business-alert">מתחבר ליומן החשבונאי של העסק…</div></section>';
 }
 if(state.status==='idle'||state.status==='waiting'){
  if(userId&&cloudReady&&!cloudConflict)Promise.resolve().then(()=>loadRelationalAccountingLedger()).catch(error=>console.error(error));
  return '<section class="business-section"><h3>הנהלת חשבונות כפולה</h3><div class="business-alert">ממתין לסנכרון סביבת העסק לפני טעינת היומן החשבונאי.</div></section>';
 }
 if(state.status==='loading')return '<section class="business-section"><h3>הנהלת חשבונות כפולה</h3><div class="business-alert">טוען את היומן החשבונאי המאושר מהענן…</div></section>';
 if(state.status==='error')return '<section class="business-section"><h3>הנהלת חשבונות כפולה</h3><div class="business-alert business-alert-danger">'+esc(state.error||'לא ניתן לטעון את היומן החשבונאי.')+'</div><button type="button" class="secondary" id="bizRetryLedger">ניסיון טעינה מחדש</button></section>';
 const A=window.MTBusinessAccounting,journal=state.journal||[],summary=A.summarize(journal);
 const pendingManual=(data.accountingManualOutbox||[]).filter(x=>x?.status==='pending');
 const blockedManual=(data.accountingManualOutbox||[]).filter(x=>x?.status==='blocked');
 const blockedCash=(data.accountingOutbox||[]).filter(x=>x?.status==='blocked');
 const blockedReversals=(data.accountingReversalOutbox||[]).filter(x=>x?.status==='blocked');
 const pendingReversals=(data.accountingReversalOutbox||[]).filter(x=>x?.status==='pending');
 const postedReversals=(data.accountingReversalOutbox||[]).filter(x=>x?.status==='posted');
 const reversedIds=new Set(journal.map(x=>x.reversalOf).filter(Boolean));
 const pendingReverseIds=new Set(pendingReversals.map(x=>String(x.originalEntryId)));
 const postedReverseIds=new Set(postedReversals.map(x=>String(x.originalEntryId)));
 const fmt=money;
 const options=state.activeAccounts.map(a=>'<option value="'+esc(a.code)+'">'+esc(a.code)+' · '+esc(a.name)+'</option>').join('');
 const debitDefault=state.accountByCode['1000']?'1000':String(state.activeAccounts[0]?.code||'');
 const creditDefault=state.accountByCode['4000']?'4000':String(state.activeAccounts.find(a=>a.code!==debitDefault)?.code||'');
 const canPostManual=state.activeAccounts.length>=2&&debitDefault!==creditDefault;
 const rows=journal.slice().sort((a,b)=>Number(b.entryNumber||0)-Number(a.entryNumber||0)).slice(0,12).map(entry=>{
  const accountNames=entry.lines.map(line=>esc(state.accounts.find(a=>String(a.code)===String(line.account))?.name||line.account)).join(' / ');
  const amount=entry.lines.reduce((n,line)=>n+Number(line.debit||0),0);
  const isReversal=!!entry.reversalOf,alreadyReversed=reversedIds.has(String(entry.id));
  const action=isReversal?'<span class="business-chip">פקודת ביטול</span>':alreadyReversed?'<span class="business-chip">בוטלה</span>':postedReverseIds.has(String(entry.id))?'<span class="business-chip">ביטול התקבל — רענן היומן</span>':pendingReverseIds.has(String(entry.id))?'<span class="business-chip">ביטול ממתין</span>':'<button type="button" class="business-chip" data-biz-reverse="'+esc(entry.id)+'">ביטול באמצעות פקודה נגדית</button>';
  return '<div class="business-row"><div><b>'+esc(entry.memo)+'</b><small>#'+esc(entry.entryNumber||'')+' · '+esc(entry.date)+' · '+accountNames+' · '+esc(entry.source||'manual')+'</small></div><div class="business-actions"><strong>'+fmt(amount)+'</strong>'+action+'</div></div>';
 }).join('');
 const trial=summary.trialBalance.filter(a=>a.debit||a.credit).map(a=>'<tr><td>'+esc(a.code)+'</td><td>'+esc(a.name)+'</td><td>'+fmt(a.debit)+'</td><td>'+fmt(a.credit)+'</td><td>'+fmt(Math.abs(a.balance))+' '+(a.balance>=0?'חובה':'זכות')+'</td></tr>').join('');
 const blockedDetails=[...blockedCash.map(x=>'תנועת מזומן '+String(x?.memo||x?.sourceId||'')+': '+String(x?.lastError||'נדרשת בדיקה')), ...blockedManual.map(x=>'פקודת יומן '+String(x?.legacyEntryId||x?.memo||'')+': '+String(x?.lastError||'נדרשת בדיקה')), ...blockedReversals.map(x=>'פקודת ביטול '+String(x?.legacyReversalId||'')+': '+String(x?.lastError||'נדרשת בדיקה'))];
 const blockedHtml=blockedDetails.length?'<div class="business-alert business-alert-danger"><b>פריטים חסומים — נדרשת בדיקה לפני ניסיון נוסף</b><ul>'+blockedDetails.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div>':'';
 const queue=(pendingManual.length||blockedDetails.length||pendingReversals.length)?'<div class="business-alert">'+pendingManual.length+' פקודות ממתינות · '+pendingReversals.length+' ביטולים ממתינים'+(blockedDetails.length?' · '+blockedDetails.length+' פריטים דורשים בדיקה':'')+' '+((pendingManual.length||pendingReversals.length)?'<button type="button" class="business-chip" id="bizRetryAccountingQueue">ניסיון סנכרון</button>':'')+'</div>'+blockedHtml:'';
 return '<section class="business-section"><div class="business-card-title"><div><h3>הנהלת חשבונות כפולה</h3><p>מקור הנתונים: היומן החשבונאי בענן. כתיבה וביטול מתבצעים באמצעות פעולות מאובטחות במסד הנתונים.</p></div><span class="business-chip">יומן ענן</span></div><div class="business-grid">'+stat('הכנסות חשבונאיות',fmt(summary.profitAndLoss.income))+stat('הוצאות חשבונאיות',fmt(summary.profitAndLoss.expenses))+stat('רווח / הפסד',fmt(summary.profitAndLoss.net))+stat('תנועת מזומן נטו',fmt(summary.cashMovement))+'</div><div class="business-alert '+(summary.isBalanced?'':'business-alert-danger')+'">'+(summary.isBalanced?'מאזן היומן מאוזן לפי הפקודות שהתקבלו מהשרת.':'נמצאה אי-התאמה במאזן.')+' זהו רישום ניהולי בלבד ואינו אישור חשבונאי או מס.</div>'+queue+'<div class="business-forms"><form class="business-form" id="bizJournal"><h4>＋ רישום פקודת יומן</h4><label>תאריך<input name="date" type="date" value="'+today()+'" required></label><label>תיאור הפקודה<input name="memo" required maxlength="500" placeholder="למשל: מכירה שהתקבלה בבנק"></label><label>חשבון חובה<select name="debitAccount" required>'+options.replace('value="'+debitDefault+'"','value="'+debitDefault+'" selected')+'</select></label><label>חשבון זכות<select name="creditAccount" required>'+options.replace('value="'+creditDefault+'"','value="'+creditDefault+'" selected')+'</select></label><label>סכום (₪)<input name="amount" type="number" min="0.01" step="0.01" required></label><button class="primary" type="submit"'+(canPostManual?'':' disabled')+'>בדיקה ושמירת פקודה מאוזנת</button>'+(canPostManual?'':'<div class="business-alert business-alert-danger">נדרשים לפחות שני חשבונות פעילים שונים כדי לרשום פקודה ידנית.</div>')+'<small class="business-muted">פקודה תסומן כהושלמה רק לאחר אישור מהשרת. בקשות שלא קיבלו אישור יישארו בתור עם אותו מפתח ניסיון.</small></form><div class="business-form"><h4>דוחות חשבונאיים</h4><div class="business-mini-metrics"><div><span>נכסים</span><b>'+fmt(summary.balanceSheet.assets)+'</b></div><div><span>התחייבויות</span><b>'+fmt(summary.balanceSheet.liabilities)+'</b></div><div><span>הון עצמי כולל רווח תקופתי</span><b>'+fmt(summary.balanceSheet.equity)+'</b></div><div><span>הפרש מאזן</span><b>'+fmt(summary.balanceSheet.difference)+'</b></div></div><button class="secondary" id="bizAccountingExport">ייצוא דוחות חשבונאיים (CSV)</button><button class="secondary" id="bizRefreshLedger">רענון היומן</button></div></div><div class="business-section"><h3>מאזן בוחן</h3><div class="business-table-wrap"><table><thead><tr><th>קוד</th><th>חשבון</th><th>חובה</th><th>זכות</th><th>יתרה</th></tr></thead><tbody>'+trial+'</tbody></table></div></div><div class="business-section"><h3>פקודות אחרונות</h3>'+(rows||'<div class="business-empty">עדיין לא נרשמו פקודות יומן בענן.</div>')+'</div><small class="business-muted">הדוחות מחושבים מהפקודות שהתקבלו מהיומן היחסי. MONEYTRACE אינו מפיק דוחות סטטוטוריים ואינו מגיש דיווחי מס.</small></section>';
}
function renderLegacyAccountingImportPanel(){
 if(!accountingLedgerRuntimeReady())return '';
 const Import=window.MTBusinessAccountingLegacyImport;
 if(!Import)return '<section class="business-section"><div class="business-alert business-alert-danger">רכיב בדיקת הנתונים ההיסטוריים לא נטען.</div></section>';
 const state=data.accountingLegacyImport;
 const waitingForCompletionAck=state?.status==='completed'&&!legacyAccountingImportCloudAcknowledged;
 if(state?.status==='completed'&&legacyAccountingImportCloudAcknowledged)return '';
 if(state?.status==='importing'||state?.status==='finalizing'||waitingForCompletionAck){
  const progressData=state.status==='importing'?data:{...data,accountingLegacyImport:{...state,status:'importing'}};
  const p=Import.progress(progressData);
  const retry=(p.pending||p.blocked)?'<button type="button" class="secondary" id="bizRetryLegacyImport">ניסיון סנכרון מחדש</button>':'';
  const finalize=state.status==='importing'&&p.canFinalize?'<button type="button" class="primary" id="bizFinalizeLegacyImport">אישור סופי והצגת היומן החדש</button>':'';
  const retryFinal=(state.status==='finalizing'||waitingForCompletionAck)?'<button type="button" class="primary" id="bizFinalizeLegacyImport">ניסיון השלמת המעבר</button>':'';
  return '<section class="business-section"><h3>ייבוא הנהלת החשבונות הקיימת</h3><div class="business-alert">'+((state.status==='finalizing'||waitingForCompletionAck)?'כל הרשומות נקלטו. ממתין לאישור שמירת מצב המעבר בענן.':'הייבוא אושר ונמצא בתהליך. היומן הישן נשאר מוצג עד שכל הרשומות ייקלטו.')+'</div><div class="business-grid">'+stat('נקלטו',p.posted+' / '+p.total)+stat('ממתינות',p.pending)+stat('חסומות לבדיקה',p.blocked)+stat('ממתינות לפקודת מקור',p.waiting)+'</div>'+(p.issues?'<div class="business-alert business-alert-danger">'+p.issues+' בעיות דורשות פתרון לפני השלמת הייבוא.</div>':'')+retry+finalize+retryFinal+'<small class="business-muted">אין למחוק או לערוך את היומן הישן בזמן הייבוא. דרישות תשלום ישנות שסומנו כשולמו ללא תנועת תקבול מתוארכת אינן נרשמות אוטומטית כהכנסה.</small></section>';
 }
 let p;
 try{p=Import.preview(data,{today:today(),accountCodes:window.MTBusinessAccounting?.ACCOUNTS?.map(x=>x.code),validateJournal:window.MTBusinessAccounting?.validateJournal});}
 catch(error){return '<section class="business-section"><h3>בדיקת רשומות קיימות</h3><div class="business-alert business-alert-danger">'+esc(error.message||'לא ניתן לבדוק את הרשומות.')+'</div></section>';}
 const issues=p.issues.slice(0,12).map(issue=>'<li>'+esc(issue.message)+'</li>').join('');
 const more=p.issues.length>12?'<li>ועוד '+(p.issues.length-12)+' בעיות נוספות.</li>':'';
 const startDisabled=p.canStart?'':' disabled';
 return '<section class="business-section"><h3>בדיקת הנהלת החשבונות הקיימת</h3><p>לפני מעבר ליומן החשבונאי החדש, MONEYTRACE יבדוק את התנועות ואת פקודות היומן שכבר נשמרו בסביבת העסק. הבדיקה אינה משנה נתונים ואינה פונה למסד הנתונים.</p><div class="business-grid">'+stat('תקבולים והוצאות לתיעוד',p.counts.cash)+stat('פקודות יומן קיימות',p.counts.manual)+stat('פקודות ביטול',p.counts.reversals)+stat('תנועות עתידיות שלא יירשמו כמזומן',p.counts.futureCash)+'</div><div class="business-alert">פקודות ותנועות עבר ייקלטו רק לאחר שתאשר את הסקירה. תנועות שכבר נמצאות בתור הסנכרון יזוהו ולא יוכפלו.</div>'+(p.issues.length?'<div class="business-alert business-alert-danger"><b>נדרשת בדיקה לפני ייבוא</b><ul>'+issues+more+'</ul></div>':'<div class="business-alert">לא נמצאו בעיות מבניות ברשומות שנבדקו.</div>')+'<button type="button" class="primary" id="bizStartLegacyImport"'+startDisabled+'>אישור והתחלת ייבוא הרשומות</button><small class="business-muted">תנועות עתידיות נשארות בתחזית ולא נרשמות כתנועת מזומן. חשבוניות ישנות שסומנו כשולמו ללא תקבול מתוארך לא יוצרות תקבול בדיעבד. מעבר לתצוגת היומן החדש יתבצע רק לאחר אישור שכל הרשומות הרלוונטיות נקלטו ושמצב ההשלמה נשמר בענן.</small></section>';
}
function startLegacyAccountingImport(){
 const Import=window.MTBusinessAccountingLegacyImport,cloud=window.MTBusinessAccountingCloud;
 if(!Import||!cloud)throw new Error('רכיב ייבוא הנהלת החשבונות לא נטען.');
 if(!accountingLedgerRuntimeReady())throw new Error('שירות היומן החדש עדיין לא אושר להפעלה.');if(!window.mtUser?.id||!window.mtSupabase||!cloudReady||cloudConflict)throw new Error('נדרש חיבור ענן פעיל וללא התנגשויות לפני תחילת הייבוא.');
 const preview=Import.preview(data,{today:today(),accountCodes:window.MTBusinessAccounting?.ACCOUNTS?.map(x=>x.code),validateJournal:window.MTBusinessAccounting?.validateJournal});
 if(!preview.canStart)throw new Error('יש לפתור את כל הבעיות שמופיעות בסקירה לפני תחילת הייבוא.');
 const summary='נמצאו '+preview.counts.cash+' תנועות מזומן, '+preview.counts.manual+' פקודות יומן ו-'+preview.counts.reversals+' פקודות ביטול. '+preview.counts.futureCash+' תנועות עתידיות יישארו מחוץ ליומן המזומן. להתחיל ייבוא?';
 if(!confirm(summary))return false;
 Import.begin(data,preview,createAccountingRequestId,{cloud});
 save();render();
 scheduleAccountingOutbox();scheduleRelationalAccountingWork();
 toast('הייבוא התחיל. היומן הישן נשאר מוצג עד לסיום ואישור הסנכרון.');
 return true;
}
function retryLegacyAccountingImport(){
 for(const item of data.accountingOutbox||[])if(item?.status==='pending')item.nextAttemptAt=null;
 for(const item of data.accountingManualOutbox||[])if(item?.status==='pending')item.nextAttemptAt=null;
 for(const item of data.accountingReversalOutbox||[])if(item?.status==='pending')item.nextAttemptAt=null;
 save();scheduleAccountingOutbox();scheduleRelationalAccountingWork();
}
async function finalizeLegacyAccountingImport(){
 const Import=window.MTBusinessAccountingLegacyImport;
 if(!Import)throw new Error('רכיב ייבוא הנהלת החשבונות לא נטען.');
 const userId=window.mtUser?.id,generation=cloudGeneration;
 if(!userId||!cloudReady||cloudConflict)throw new Error('נדרש חיבור ענן פעיל לפני השלמת מעבר היומן.');
 const state=data.accountingLegacyImport;
 if(!state||!['importing','finalizing','completed'].includes(state.status))throw new Error('לא נמצא ייבוא פעיל להשלמה.');
 const checkData=state.status==='importing'?data:{...data,accountingLegacyImport:{...state,status:'importing'}};
 if(!Import.progress(checkData).canFinalize)throw new Error('עדיין יש רשומות שלא נקלטו ביומן.');
 if(state.status==='importing'){Import.setFinalizing(data);save();}
 if(state.status!=='completed'){
  await persistAccountingWorkspaceAcknowledged(userId,generation);
  if(window.mtUser?.id!==userId||generation!==cloudGeneration)throw new Error('החשבון השתנה בזמן השלמת הייבוא.');
  const completedSnapshot=snapshotFor(userId);
  Import.setCompleted(completedSnapshot.data);
  data.accountingLegacyImport=completedSnapshot.data.accountingLegacyImport;
  legacyAccountingImportCloudAcknowledged=false;
  save();
 }
 await persistAccountingWorkspaceAcknowledged(userId,generation);
 if(window.mtUser?.id!==userId||generation!==cloudGeneration)throw new Error('החשבון השתנה בזמן שמירת האישור בענן.');
 const pending=window.MTBusinessCloudSyncGuards?.parsePending(localStorage.getItem(PENDING(userId)));
 if(pending)throw new Error('אישור המעבר עדיין לא נשמר בענן. היומן הישן נשאר מוצג; אפשר לנסות שוב.');
 legacyAccountingImportCloudAcknowledged=true;
 render();
 scheduleAccountingOutbox();
 await loadRelationalAccountingLedger(true);
 toast('הייבוא הושלם. היומן החשבונאי החדש נטען מהענן.');
}
function renderAccounting(){
 const A=window.MTBusinessAccounting;if(!A)return '<section class="business-section">רכיב הנהלת החשבונות לא נטען. רענן את האפליקציה.</section>';
 if(accountingLedgerUiEnabled())return renderRelationalAccounting();
 const importPanel=renderLegacyAccountingImportPanel();
 data.accountingJournal=data.accountingJournal||[];
 const summary=A.summarize(data.accountingJournal),money2=money;
 const opts=A.ACCOUNTS.map(a=>'<option value="'+a.code+'">'+a.code+' · '+esc(a.name)+'</option>').join('');
 const fmt=n=>money2(n);
 const rows=data.accountingJournal.slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,8).map(e=>'<div class="business-row"><div><b>'+esc(e.memo)+'</b><small>'+esc(e.date)+' · '+e.lines.map(l=>esc(A.ACCOUNTS.find(a=>a.code===l.account)?.name||l.account)).join(' / ')+(e.reversalOf?' · פקודת ביטול':'')+'</small></div><div class="business-actions"><strong>'+fmt(e.lines.reduce((n,l)=>n+Number(l.debit||0),0))+'</strong>'+(e.reversalOf?'':'<button class="business-chip" data-biz-reverse="'+esc(e.id)+'">ביטול באמצעות פקודה נגדית</button>')+'</div></div>').join('');
 const trial=summary.trialBalance.filter(a=>a.debit||a.credit).map(a=>'<tr><td>'+a.code+'</td><td>'+esc(a.name)+'</td><td>'+fmt(a.debit)+'</td><td>'+fmt(a.credit)+'</td><td>'+fmt(Math.abs(a.balance))+' '+(a.balance>=0?'חובה':'זכות')+'</td></tr>').join('');
 return importPanel+'<section class="business-section"><div class="business-card-title"><div><h3>הנהלת חשבונות כפולה</h3><p>יומן פקודות, מאזן בוחן, רווח והפסד ומאזן. כל פקודה חייבת להיות מאוזנת.</p></div></div><div class="business-grid">'+stat('הכנסות חשבונאיות',fmt(summary.profitAndLoss.income)) + stat('הוצאות חשבונאיות',fmt(summary.profitAndLoss.expenses))+stat('רווח / הפסד',fmt(summary.profitAndLoss.net))+stat('תנועת מזומן נטו',fmt(summary.cashMovement))+'</div><div class="business-alert '+(summary.isBalanced?'':'business-alert-danger')+'">'+(summary.isBalanced?'המאזן מאוזן לפי הפקודות שנרשמו.':'נמצאה אי-התאמה במאזן. יש לבדוק את הפקודות.')+' זהו רישום ניהולי בלבד ואינו אישור חשבונאי או מס.</div><div class="business-forms"><form class="business-form" id="bizJournal"><h4>＋ רישום פקודת יומן</h4><label>תאריך<input name="date" type="date" value="'+today()+'" required></label><label>תיאור הפקודה<input name="memo" required placeholder="למשל: מכירה שהתקבלה בבנק"></label><label>חשבון חובה<select name="debitAccount">'+opts+'</select></label><label>חשבון זכות<select name="creditAccount">'+opts+'</select></label><label>סכום (₪)<input name="amount" type="number" min="0.01" step="0.01" required></label><button class="primary">בדיקה ושמירת פקודה מאוזנת</button><small class="business-muted">כל פקודה נשמרת ביומן. אין מחיקה או שינוי של פקודה לאחר רישומה.</small></form><div class="business-form"><h4>דוחות חשבונאיים</h4><div class="business-mini-metrics"><div><span>נכסים</span><b>'+fmt(summary.balanceSheet.assets)+'</b></div><div><span>התחייבויות</span><b>'+fmt(summary.balanceSheet.liabilities)+'</b></div><div><span>הון עצמי כולל רווח תקופתי</span><b>'+fmt(summary.balanceSheet.equity)+'</b></div><div><span>הפרש מאזן</span><b>'+fmt(summary.balanceSheet.difference)+'</b></div></div><button class="secondary" id="bizAccountingExport">ייצוא דוחות חשבונאיים (CSV)</button></div></div><div class="business-section"><h3>מאזן בוחן</h3><div class="business-table-wrap"><table><thead><tr><th>קוד</th><th>חשבון</th><th>חובה</th><th>זכות</th><th>יתרה</th></tr></thead><tbody>'+trial+'</tbody></table></div></div><div class="business-section"><h3>פקודות אחרונות</h3>'+(rows||'<div class="business-empty">עדיין לא נרשמו פקודות יומן.</div>')+'</div><small class="business-muted">יומן הנהלת החשבונות הוא חלק מנתוני סביבת העסק. כשהסנכרון פעיל הוא מסונכרן לענן; עד לקבלת אישור מהענן השינויים נשמרים בעותק המקומי ובהמתנה לסנכרון. MONEYTRACE אינו מפיק דוחות סטטוטוריים ואינו מגיש דיווחי מס.</small></section>';
}
function moduleSection(key){return ({dashboard:renderDashboard,accounting:renderAccounting,customers:renderCustomers,suppliers:renderSuppliers,invoices:renderInvoices,inventory:renderInventory,staff:renderStaff,special:renderSpecial,cashflow:renderCashflow,profit:renderProfit,tax:renderTax,reports:renderReports,ai:renderAI})[key]?.()||''}
function renderSettings(){
 const manageProfile=!activeSharedWorkspace()||['owner','admin'].includes(sharedBusinessRole);
 const resetBusiness=!activeSharedWorkspace()||sharedBusinessRole==='owner';
 const team=renderSharedTeamPanel();
 return `<section class="business-section"><h3>התאמת סביבת העסק</h3><p>בחר אילו כלים להציג. אפשר להפעיל או לכבות מודולים בכל עת.</p><div class="business-settings">${MODULES.map(([k,n])=>`<label><input type="checkbox" data-biz-module="${k}" ${active(k)?'checked':''}>${n}</label>`).join('')}</div><div class="business-actions" style="margin-top:14px">${manageProfile?'<button id="bizEditProfile">שינוי סוג העסק / פרטים</button>':''}${resetBusiness?'<button id="bizReset">איפוס סביבת העסק</button>':''}</div><small class="business-muted">הנתונים העסקיים נשמרים בנפרד מהתנועות האישיות. מצב הסנכרון מוצג בראש סביבת העסק; שינויים שלא אושרו על ידי הענן נשארים מסומנים במכשיר.</small></section>${team}`;
}function render(){
 const root=$('#businessRoot');if(!root)return;
 if(!profile){if(activeSharedWorkspace()&&!cloudReady){root.innerHTML=renderSyncStatus()+renderSharedBusinessSwitcher()+'<section class="business-section"><div class="business-alert">לא ניתן לטעון את סביבת העסק המשותפת כרגע. אין לבצע הגדרה מחדש או יצירת נתונים עד לחידוש החיבור.</div></section>';return}root.innerHTML=renderSyncStatus()+renderSharedBusinessSwitcher()+onboarding();applySharedRoleRestrictions(root);return}
 const t=TYPES[profile.type]||TYPES.other;
 const available=MODULES.filter(([k])=>active(k));
 if(!available.some(([k])=>k===currentModule))currentModule=available[0]?.[0]||'dashboard';
 const nav=available.map(([k,n])=>`<button type="button" class="business-tab ${currentModule===k?'active':''}" data-biz-view="${k}">${n}</button>`).join('');
 const canEditProfile=!activeSharedWorkspace()||['owner','admin'].includes(sharedBusinessRole);
 root.innerHTML=renderSyncStatus()+renderSharedBusinessSwitcher()+`<div class="business-hero"><div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap"><div><span class="business-chip">Business Mode</span><h2>${userContent(profile.name)} · ${t.name}</h2><p>${t.desc}. סביבת העסק שלך מופרדת מהמרחב האישי.</p></div>${canEditProfile?'<button class="secondary" id="bizEditProfile">⚙ פרטי העסק</button>':''}</div></div><nav class="business-tabs" aria-label="ניווט עסקי">${nav}<button type="button" class="business-tab ${currentModule==='settings'?'active':''}" data-biz-view="settings">⚙ הגדרות</button></nav><div class="business-page">${currentModule==='settings'?renderSettings():moduleSection(currentModule)}</div>`;
 applySharedRoleRestrictions(root);
}async function initialize(){
 if(!initialized){initialized=true;read();}
 if(window.mtUser?.id&&window.mtSupabase&&!cloudReady)await hydrateCloud();
 if(sharedEnabled()&&window.mtUser?.id&&window.mtSupabase)await hydrateSharedBusinesses();
 render();
}
window.renderBusinessMode=()=>{initialize().catch(error=>{console.error(error);render()})};
window.addEventListener('mt:user-ready',()=>{
 relationalLedgerLoadGeneration++;relationalAccountingState={status:'idle',userId:null,businessId:null,accounts:[],activeAccounts:[],accountByCode:{},journal:[],error:null};
 manualLedgerPumpActive=false;reversalLedgerPumpActive=false;legacyAccountingImportCloudAcknowledged=false;
 cloudGeneration++;cloudLoading=null;cloudLoadingUser=null;cloudReady=false;cloudRevision=0;cloudConflict=false;
 sharedBusinessId=null;sharedBusinessRole=null;sharedBusinesses=[];sharedMembers=[];sharedInvitations=[];sharedInviteUrl='';sharedTeamError='';sharedHydration=null;sharedHydrationUser=null;
 read();initialized=true;
 if(window.mtUser?.id&&window.mtSupabase){
  cloudReady=false;cloudRevision=0;
  hydrateCloud().then(()=>sharedEnabled()?hydrateSharedBusinesses():null).then(()=>{if(initialized)render()});
 }else{
  cloudReady=false;cloudRevision=0;cloudConflict=false;cloudStatus='Local device storage';
  render();
 }
});
document.addEventListener('submit',async e=>{
 const f=e.target;
 if(f.id==='bizSharedInviteForm'){e.preventDefault();createSharedInvitation(f).catch(error=>toast(error.message||'לא ניתן ליצור הזמנה'));return}
 if(activeSharedWorkspace()&&!sharedWriter()){e.preventDefault();toast('סביבת העסק מוגדרת לקריאה בלבד עבור התפקיד שלך.');return}
 if(f.id==='bizSetup'){
  e.preventDefault();const old=profile;profile=defaultProfile(Object.fromEntries(new FormData(f)));
  if(old&&old.type===profile.type)profile.modules=old.modules;
  save();render();toast('סביבת העסק נשמרה');
  if(sharedEnabled()&&window.mtUser?.id&&window.mtSupabase){
   try{await cloudQueue;await hydrateSharedBusinesses(sharedBusinessId)}catch(error){toast(error.message||'העסק נשמר במכשיר; ההעברה למרחב המשותף ממתינה.')}
  }
  return;
 }
 if(!profile)return;
if(f.id==='bizJournal'){e.preventDefault();if(['importing','finalizing'].includes(data.accountingLegacyImport?.status)||data.accountingLegacyImport?.status==='completed'&&!legacyAccountingImportCloudAcknowledged){toast('יש להשלים את ייבוא היומן הקיים לפני רישום פקודה חדשה.');return}const submitButton=f.querySelector('button[type="submit"]');if(submitButton?.disabled)return;if(submitButton)submitButton.disabled=true;try{
 const v=Object.fromEntries(new FormData(f)),amount=Number(v.amount);
 const entry={date:v.date,memo:String(v.memo||'').trim(),createdAt:new Date().toISOString(),lines:[{account:v.debitAccount,debit:amount,credit:0},{account:v.creditAccount,debit:0,credit:amount}]};
 window.MTBusinessAccounting.validateJournal(entry);
 if(accountingLedgerUiEnabled()){
  if(entry.lines[0].account===entry.lines[1].account)throw new Error('יש לבחור חשבון חובה וחשבון זכות שונים.');
  const loaded=await loadRelationalAccountingLedger();
  if(!currentRelationalLedger()||loaded.status==='error')throw new Error('היומן החשבונאי בענן אינו זמין. הפקודה לא נשלחה.');
  if(!relationalAccountingState.accountByCode[entry.lines[0].account]||!relationalAccountingState.accountByCode[entry.lines[1].account])throw new Error('אחד החשבונות אינו פעיל או אינו זמין בעסק הזה.');
  data.accountingManualOutbox=data.accountingManualOutbox||[];
  data.accountingManualOutbox.push({
   idempotencyKey:createAccountingRequestId(),date:entry.date,memo:entry.memo,lines:entry.lines.map(line=>({...line})),
   status:'pending',attempts:0,lastError:null,nextAttemptAt:null,createdAt:new Date().toISOString()
  });
  save();render();toast('הפקודה נשמרה בתור ותישלח לאחר אישור סנכרון סביבת העסק.');
  scheduleRelationalAccountingWork();return;
 }
 data.accountingJournal=data.accountingJournal||[];
 const legacyEntry={id:createAccountingRequestId(),...entry};
 data.accountingJournal.push(legacyEntry);
 window.MTBusinessAccounting.validateJournalSet(data.accountingJournal);
 save();render();toast('פקודת היומן נשמרה ומאוזנת');
 }catch(err){toast(err.message||'לא ניתן לשמור את הפקודה')}finally{if(submitButton)submitButton.disabled=false}return}
 if(f.id==='bizEntry'){e.preventDefault();const v=Object.fromEntries(new FormData(f)),entry={id:crypto.randomUUID?.()||'biz-entry-'+Date.now()+'-'+Math.random().toString(36).slice(2),...v,amount:+v.amount};data.entries.push(entry);stageAccountingSource(entry,entry.kind==='income'?'other_income':'other_expense');save();render();toast('התנועה העסקית נשמרה')}
if(f.id==='bizCustomer'){e.preventDefault();const v=Object.fromEntries(new FormData(f));const norm=s=>String(s||'').trim().toLocaleLowerCase('he');if(data.customers.some(x=>norm(x.name)===norm(v.name))){toast('כבר קיים לקוח בשם הזה. אפשר לחפש אותו ברשימה.');return}const customer={id:crypto.randomUUID?.()||String(Date.now()),...v,createdAt:new Date().toISOString()};data.customers.push(customer);save();render();toast('כרטיס הלקוח נשמר')}
if(f.id==='bizSupplier'){e.preventDefault();const v=Object.fromEntries(new FormData(f)),norm=s=>String(s||'').trim().toLocaleLowerCase('he');if(data.suppliers.some(x=>norm(x.name)===norm(v.name))){toast('כבר קיים ספק בשם הזה.');return}data.suppliers.push({id:crypto.randomUUID?.()||String(Date.now()),...v,createdAt:new Date().toISOString()});save();render();toast('כרטיס הספק נשמר')}
if(f.id==='bizSupplierBill'){e.preventDefault();data.supplierBills=data.supplierBills||[];const v=Object.fromEntries(new FormData(f)),amount=Number(v.amount);if(!data.suppliers.some(s=>s.id===v.supplierId)||!Number.isFinite(amount)||amount<=0){toast('בדוק את פרטי הספק והסכום');return}data.supplierBills.push({id:crypto.randomUUID?.()||String(Date.now()),...v,amount,status:'open',createdAt:new Date().toISOString()});save();render();toast('חשבון הספק נשמר כהתחייבות פתוחה')}
if(f.id==='bizProduct'){e.preventDefault();const v=Object.fromEntries(new FormData(f));data.products.push({id:String(Date.now()),...v,stock:+v.stock,reorder:+v.reorder,cost:+v.cost,price:+v.price});save();render();toast('המוצר נוסף למלאי')}
if(f.id==='bizInvoice'){e.preventDefault();const v=Object.fromEntries(new FormData(f));const norm=x=>String(x||'').trim().toLocaleLowerCase('he');const duplicate=data.invoices.find(x=>norm(x.customer)===norm(v.customer)&&norm(x.title)===norm(v.title)&&Number(x.amount)===Number(v.amount)&&String(x.due)===String(v.due));if(duplicate&&!confirm('נמצאה דרישת תשלום דומה לאותו לקוח, תיאור, סכום ותאריך. ליצור בכל זאת?'))return;data.invoices.push({id:String(Date.now()),...v,amount:+v.amount,status:'open'});save();render();toast(duplicate?'דרישת תשלום נוספת נוצרה לאחר אישורך':'דרישת התשלום נוצרה')}
if(f.id==='bizStaff'){e.preventDefault();const v=Object.fromEntries(new FormData(f));data.staff.push({id:String(Date.now()),...v,hours:+v.hours,rate:+v.rate});save();render();toast('המשמרת נשמרה')}
if(f.id==='bizSpecial'){e.preventDefault();const v=Object.fromEntries(new FormData(f));data.special.push({id:String(Date.now()),...v,amount:+(v.amount||0),cost:+(v.cost||0),price:+(v.price||0)});save();render();toast('הרשומה נשמרה')}
if(f.id==='bizVat'){e.preventDefault();profile.vat=+new FormData(f).get('vat');save();render();toast('שיעור המע״מ עודכן')}
if(f.id==='bizAsk'){e.preventDefault();const q=new FormData(f).get('question'),t=monthTotals(),open=data.invoices.filter(x=>x.status!=='paid'),low=data.products.filter(x=>x.stock<=x.reorder);const ans=`${profile.name}: החודש תועדו הכנסות של ${money(t.inc)}, הוצאות של ${money(t.out)} ורווח תפעולי של ${money(t.net)}. יש ${open.length} דרישות תשלום פתוחות ו-${low.length} פריטים במלאי שדורשים בדיקה. השאלה שלך: "${q}". כדי לקבל המלצה מדויקת יותר, הוסף תנועות, לקוחות ומוצרים מלאים.`;f.querySelector('#bizAnswer').textContent=ans}
});
document.addEventListener('click',e=>{
 const copyInvite=e.target.closest('#bizCopySharedInvite');
 if(copyInvite){
  if(!sharedInviteUrl)return;
  if(navigator.clipboard?.writeText)navigator.clipboard.writeText(sharedInviteUrl).then(()=>toast('קישור ההזמנה הועתק.')).catch(()=>prompt('העתק את קישור ההזמנה:',sharedInviteUrl));
  else prompt('העתק את קישור ההזמנה:',sharedInviteUrl);
  return;
 }
 const revokeInvite=e.target.closest('[data-biz-revoke-invite]');
 if(revokeInvite){
  revokeInvite.disabled=true;
  sharedApi().revokeInvitation(window.mtSupabase,revokeInvite.dataset.bizRevokeInvite)
   .then(async()=>{await loadSharedTeam();render();toast('ההזמנה בוטלה.')})
   .catch(error=>{revokeInvite.disabled=false;toast(error.message||'לא ניתן לבטל את ההזמנה')});
  return;
 }
 if(e.target.closest('#bizStartLegacyImport')){try{startLegacyAccountingImport()}catch(error){toast(error.message||'לא ניתן להתחיל ייבוא')}return}
 if(e.target.closest('#bizRetryLegacyImport')){retryLegacyAccountingImport();toast('נשלח ניסיון סנכרון מחדש לרשומות הממתינות.');return}
 if(e.target.closest('#bizFinalizeLegacyImport')){finalizeLegacyAccountingImport().catch(error=>toast(error.message||'לא ניתן להשלים את הייבוא'));return}

 if(e.target.closest('#bizRetryLedger')||e.target.closest('#bizRefreshLedger')){loadRelationalAccountingLedger(true);return}
 if(e.target.closest('#bizRetryAccountingQueue')){
  (data.accountingManualOutbox||[]).filter(item=>item?.status==='pending').forEach(item=>{item.nextAttemptAt=null});
  (data.accountingReversalOutbox||[]).filter(item=>item?.status==='pending').forEach(item=>{item.nextAttemptAt=null});
  save();scheduleRelationalAccountingWork();return;
 }
 if(e.target.closest('#bizRetrySync')){retryCloudSync();return}if(e.target.closest('#bizKeepLocalVersion')){keepLocalVersion();return}if(e.target.closest('#bizUseCloudVersion')){useCloudVersion();return}});
document.addEventListener('input',e=>{if(e.target.id!=='bizCustomerSearch')return;const q=e.target.value.trim().toLocaleLowerCase('he');document.querySelectorAll('[data-customer-search]').forEach(row=>{row.style.display=row.dataset.customerSearch.includes(q)?'':'none'})});
document.addEventListener('change',e=>{
 const picker=e.target.closest('#bizSharedBusinessSelect');
 if(picker){switchSharedBusiness(picker.value).catch(error=>{toast(error.message||'לא ניתן לעבור לסביבת העסק');render()});return}
 const cb=e.target.closest('[data-biz-module]');
 if(!cb||!profile||!sharedWriter())return;
 const k=cb.dataset.bizModule;profile.modules=profile.modules||[];
 profile.modules=cb.checked?[...new Set([...profile.modules,k])]:profile.modules.filter(x=>x!==k);
 save();render();
});
document.addEventListener('click',e=>{if(!profile)return;const historyBtn=e.target.closest('[data-biz-customer-history]');if(historyBtn){const panel=$('#bizCustomerHistory-'+historyBtn.dataset.bizCustomerHistory);if(panel){panel.classList.toggle('hidden');historyBtn.textContent=panel.classList.contains('hidden')?'היסטוריית תשלומים':'הסתרת היסטוריה'}return;}const tab=e.target.closest('[data-biz-view]');if(tab){if(tab.dataset.bizAction==='new-entry'){currentModule='dashboard';render();setTimeout(()=>$('#bizEntry')?.scrollIntoView({behavior:'smooth',block:'center'}),50);return;}currentModule=tab.dataset.bizView;render();return;}const reverse=e.target.closest('[data-biz-reverse]');if(reverse){
 if(!accountingLedgerUiEnabled()&&(['importing','finalizing'].includes(data.accountingLegacyImport?.status)||data.accountingLegacyImport?.status==='completed'&&!legacyAccountingImportCloudAcknowledged)){toast('יש להשלים את ייבוא היומן הקיים לפני ביטול פקודה.');return}
 if(accountingLedgerUiEnabled()){
  const original=(relationalAccountingState.journal||[]).find(x=>String(x.id)===reverse.dataset.bizReverse);
  if(!original||original.reversalOf)return;
  const alreadyReversed=(relationalAccountingState.journal||[]).some(x=>String(x.reversalOf||'')===String(original.id));
  const alreadyPending=(data.accountingReversalOutbox||[]).some(x=>String(x.originalEntryId)===String(original.id));
  if(alreadyReversed||alreadyPending){toast('כבר קיימת או ממתינה פקודת ביטול עבור הפקודה הזו.');return}
  const reason=prompt('מה סיבת ביטול הפקודה?');
  if(!reason||!reason.trim())return;
  try{
   data.accountingReversalOutbox=data.accountingReversalOutbox||[];
   data.accountingReversalOutbox.push({
    idempotencyKey:createAccountingRequestId(),originalEntryId:String(original.id),reversalDate:today(),reason:reason.trim(),
    status:'pending',attempts:0,lastError:null,nextAttemptAt:null,createdAt:new Date().toISOString()
   });
   save();render();toast('בקשת הביטול נשמרה בתור ותישלח לאחר אישור סנכרון סביבת העסק.');
   scheduleRelationalAccountingWork();
  }catch(err){toast(err.message||'לא ניתן להכין את בקשת הביטול')}
  return;
 }
 const original=(data.accountingJournal||[]).find(x=>String(x.id)===reverse.dataset.bizReverse);
 if(!original)return;
 const reason=prompt('מה סיבת ביטול הפקודה?');if(!reason||!reason.trim())return;
 try{const reversal=window.MTBusinessAccounting.reverseJournal(original,reason.trim());data.accountingJournal.push(reversal);original.reversedBy=reversal.id;window.MTBusinessAccounting.validateJournalSet(data.accountingJournal);save();render();toast('נוצרה פקודת ביטול נגדית; המקור נשמר')}catch(err){toast(err.message||'לא ניתן לבטל את הפקודה')}
 return;
}const supplierPaid=e.target.closest('[data-biz-supplier-paid]');if(supplierPaid){data.supplierBills=data.supplierBills||[];const bill=data.supplierBills.find(x=>x.id===supplierPaid.dataset.bizSupplierPaid);if(!bill||bill.status==='paid')return;const supplier=data.suppliers.find(x=>x.id===bill.supplierId);if(!supplier){toast('הספק לא נמצא. לא נרשמה הוצאה.');return}const entryId=crypto.randomUUID?.()||'supplier-payment-'+Date.now()+'-'+Math.random().toString(36).slice(2),entry={id:entryId,kind:'expense',title:'תשלום לספק: '+supplier.name+' — '+bill.title,category:bill.category||'ספקים',amount:Number(bill.amount),date:today(),supplierId:supplier.id,supplierBillId:bill.id,createdAt:new Date().toISOString()};data.entries.push(entry);stageAccountingSource(entry,'supplier_payment');bill.status='paid';bill.paidAt=today();bill.expenseEntryId=entryId;save();render();toast('התשלום סומן ושויך כהוצאה בפועל');return;}const paid=e.target.closest('[data-biz-paid]');if(paid){try{const result=window.MTBusinessPayments.recordInvoiceCollection(data,paid.dataset.bizPaid,today(),()=>crypto.randomUUID?.()||'receipt-'+Date.now()+'-'+Math.random().toString(36).slice(2));if(!result.changed){toast('הדרישה כבר סומנה כשולמה.');return}if(!result.reused&&result.entry)stageAccountingSource(result.entry,'customer_receipt');save();render();toast('התקבול נרשם כתנועת הכנסה עסקית')}catch(error){toast(error.message||'לא ניתן לרשום את התקבול')}return}const stock=e.target.closest('[data-biz-stock]');if(stock){const x=data.products.find(x=>x.id===stock.dataset.bizStock);if(x)x.stock=Math.max(0,x.stock+(+stock.dataset.delta));save();render();return}const del=e.target.closest('[data-biz-delete]');if(del){const key={customer:'customers',supplier:'suppliers',product:'products',invoice:'invoices',special:'special',supplierBill:'supplierBills'}[del.dataset.bizDelete];if(key){if(key==='invoice'&&data.invoices.some(x=>x.id===del.dataset.id&&x.status==='paid')){toast('לא ניתן למחוק דרישה שסומנה כשולמה. השאר אותה בהיסטוריה כדי לשמור על עקבות התקבול.');return}if(key==='suppliers'&&(data.supplierBills||[]).some(x=>x.supplierId===del.dataset.id)){toast('לא ניתן למחוק ספק עם חשבונות רשומים. מחק תחילה חשבונות פתוחים או השאר את הספק בארכיון.');return}if(key==='supplierBills'&&(data.supplierBills||[]).some(x=>x.id===del.dataset.id&&x.status==='paid')){toast('חשבון ששולם נשמר כחלק מהיסטוריית ההוצאות.');return}data[key]=data[key].filter(x=>x.id!==del.dataset.id);save();render();toast('הרשומה נמחקה')}return}if(e.target.closest('#bizDownloadConflict')){const snapshot={profile,data,exportedAt:new Date().toISOString(),note:'Unsynced local Business Mode snapshot. Do not overwrite cloud data until reviewed.'};const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'}));a.download='moneytrace-business-unsynced-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);toast('גיבוי הנתונים המקומי הורד');return}if(e.target.closest('#bizAccountingExport')){const A=window.MTBusinessAccounting,journal=accountingLedgerUiEnabled()?(relationalAccountingState.journal||[]):(data.accountingJournal||[]),s=A.summarize(journal),rows=[['Report','Account code','Account','Debit','Credit','Balance'],...s.trialBalance.map(a=>['Trial balance',a.code,a.name,a.debit,a.credit,a.balance]),['Profit and loss','','Income',s.profitAndLoss.income,'',''],['Profit and loss','','Expenses',s.profitAndLoss.expenses,'',''],['Profit and loss','','Net profit',s.profitAndLoss.net,'',''],['Balance sheet','','Assets',s.balanceSheet.assets,'',''],['Balance sheet','','Liabilities',s.balanceSheet.liabilities,'',''],['Balance sheet','','Equity',s.balanceSheet.equity,'','']];const csv=window.MoneytraceCsv.encode(rows);const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='moneytrace-accounting-reports.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);toast('הדוחות החשבונאיים יוצאו');return}if(e.target.closest('#bizEditProfile')){const r=$('#businessRoot');r.innerHTML=onboarding();const f=$('#bizSetup');f.elements.name.value=profile.name;f.elements.vat.value=profile.vat;f.querySelector(`[value="${profile.type}"]`).checked=true;return}if(e.target.closest('#bizReset')){if(confirm('לאפס את סביבת העסק? הנתונים העסקיים המקומיים והעותק בענן יימחקו.')){if(window.mtUser?.id&&!cloudReady){toast('הסנכרון העסקי אינו זמין כרגע. הנתונים לא אופסו כדי למנוע אובדן או חזרה של מידע.');return}profile=null;data=blank();save();render();toast('סביבת העסק אופסה')}return}if(e.target.closest('#bizExport')){const rows=[['תאריך','סוג','תיאור','קטגוריה','סכום'],...data.entries.map(x=>[x.date,x.kind,x.title,x.category,x.amount])];const csv=window.MoneytraceCsv.encode(rows);const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='moneytrace-business-report.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);toast('הדוח העסקי הורד');return}});
})();
