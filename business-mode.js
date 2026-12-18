/* MONEYTRACE Business Mode v1.0 — separate local business workspace. */
(()=>{
'use strict';
const PROFILE=(userId=window.mtUser?.id)=>`moneytrace_business_profile_v1_user_${userId||'local'}`, STORE=(userId=window.mtUser?.id)=>`moneytrace_business_data_v1_user_${userId||'local'}`, PENDING=(userId=window.mtUser?.id)=>window.MTBusinessCloudSyncGuards?.pendingKey(userId)||`moneytrace_business_pending_sync_v1_user_${userId||'local'}`;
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
let relationalAccountingState={status:'idle',userId:null,businessId:null,accounts:[],activeAccounts:[],accountByCode:{},journal:[],error:null};
let relationalLedgerLoadGeneration=0,manualLedgerPumpActive=false,reversalLedgerPumpActive=false;
let legacyAccountingImportCloudAcknowledged=false;
let sharedWorkspaceSession=null,sharedWorkspaceApi=null,sharedWorkspaceUserId=null,sharedWorkspaceLoad=null,sharedWorkspaceModeActive=false,sharedWorkspaceError=null,sharedWorkspaceLegacySnapshot=null,teamRequestGeneration=0;
const sharedWorkspacesEnabled=()=>window.MONEYTRACE_SHARED_BUSINESS_WORKSPACES_ENABLED===true;
const sharedBusinessRole=()=>sharedWorkspaceSession?.state?.activeBusiness?.role||null;
const sharedViewer=()=>sharedWorkspaceModeActive&&sharedBusinessRole()==='viewer';
function applySharedWorkspaceSnapshot(snapshot){profile=snapshot?.profile||null;data={...blank(),...(snapshot?.data||{})};legacyAccountingImportCloudAcknowledged=false;}
function currentSharedWorkspaceSnapshot(){return JSON.parse(JSON.stringify({profile,data}));}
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
 if(sharedWorkspaceModeActive){
  const session=sharedWorkspaceSession,id=session?.state?.activeBusinessId,userId=window.mtUser?.id;
  if(!session||!id||!userId){toast('סביבת העסק המשותפת עדיין אינה זמינה. השינוי לא נשמר.');return}
  if(sharedViewer()){applySharedWorkspaceSnapshot(session.state.payload);toast('לחשבון הזה יש הרשאת צפייה בלבד.');render();return}
  const snapshot=currentSharedWorkspaceSnapshot();
  cloudStatus='Syncing…';render();
  try{
   session.save(snapshot).then(revision=>{
    if(window.mtUser?.id!==userId||sharedWorkspaceSession!==session)return;
    if(session.state.activeBusinessId===id&&!session.state.conflict){
     cloudRevision=revision;cloudReady=true;cloudConflict=false;cloudStatus='Synced to company';
    }
    render();
   }).catch(error=>{
    if(window.mtUser?.id!==userId||sharedWorkspaceSession!==session||session.state.activeBusinessId!==id)return;
    cloudRevision=session.state.revision;cloudConflict=session.state.conflict||error?.code==='40001';
    cloudReady=false;cloudStatus=cloudConflict?'Conflict — unsynced local copy preserved':'Sync paused — local changes preserved';
    render();toast(error.message||'השמירה לענן נכשלה. העותק המקומי נשמר.');
   });
  }catch(error){cloudReady=false;cloudConflict=error?.code==='40001';cloudStatus=cloudConflict?'Conflict — unsynced local copy preserved':'Sync paused — local changes preserved';render();toast(error.message||'לא ניתן לשמור את סביבת העסק')}
  return;
 }
 localStorage.setItem(PROFILE(),JSON.stringify(profile));
 localStorage.setItem(STORE(),JSON.stringify(data));
 const userId=window.mtUser?.id;
 if(!userId||!window.mtSupabase)return;
 const snapshot=snapshotFor(userId);persistPending(userId,snapshot,cloudRevision);
 if(cloudReady&&!cloudConflict)queueCloudSave(snapshot);
 else if(cloudConflict)cloudStatus='Conflict — local copy preserved';
 else cloudStatus='Sync paused — local changes saved';
 render();
}
function writeLocalSnapshot(){
 if(sharedWorkspaceModeActive&&sharedWorkspaceSession?.state?.activeBusinessId){
  localStorage.setItem(sharedWorkspaceSession.cacheKey(sharedWorkspaceSession.state.activeBusinessId),JSON.stringify(currentSharedWorkspaceSnapshot()));
  return;
 }
 localStorage.setItem(PROFILE(),JSON.stringify(profile));localStorage.setItem(STORE(),JSON.stringify(data))
}
function accountingLedgerRuntimeReady(){
 // Global release flags only assert that the server schema and read client are deployed.
 return window.MONEYTRACE_ACCOUNTING_LEDGER_ENABLED===true
  &&window.MONEYTRACE_ACCOUNTING_LEDGER_READ_MODEL_READY===true;
}
function accountingLedgerPostingAllowed(){
 if(sharedWorkspaceModeActive)return false;
 // Posting is permitted during an explicitly approved import, or after its
 // completed marker has been acknowledged by the workspace cloud snapshot.
 return accountingLedgerRuntimeReady()
  &&data.accountingLegacyImport?.version===1
  &&(data.accountingLegacyImport?.status==='importing'
    ||(data.accountingLegacyImport?.status==='completed'&&legacyAccountingImportCloudAcknowledged));
}
function stageAccountingSource(entry,sourceType){
 if(sharedWorkspaceModeActive)return null;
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
function accountingLedgerUiEnabled(){return !sharedWorkspaceModeActive&&accountingLedgerRuntimeReady()&&legacyAccountingImportCloudAcknowledged&&data.accountingLegacyImport?.version===1&&data.accountingLegacyImport?.status==='completed';}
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
window.addEventListener('mt:backup-restored',()=>{
 if(sharedWorkspaceModeActive&&sharedWorkspaceSession){
  if(sharedViewer()){
   applySharedWorkspaceSnapshot(sharedWorkspaceSession.state.payload);
   render();toast('הגיבוי נשמר במכשיר, אך הרשאת הצפייה אינה מאפשרת לשחזר אותו לעסק המשותף.');return;
  }
  if(cloudConflict||sharedWorkspaceSession.state.conflict){
   const state=sharedWorkspaceSession.state;
   applySharedWorkspaceSnapshot(state.pendingSnapshot||state.payload);
   render();toast('יש לפתור תחילה את התנגשות הסנכרון. הגיבוי שיובא נשאר שמור במכשיר.');return;
  }
  read();
  save();return;
 }
 read();if(cloudReady&&!cloudConflict)save();else render();
});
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
async function hydrateSharedWorkspace(){
 const user=window.mtUser,client=window.mtSupabase;
 if(!user?.id||!client)return;
 if(sharedWorkspaceLoad&&sharedWorkspaceUserId===user.id)return sharedWorkspaceLoad;
 const generation=++cloudGeneration,userId=user.id;
 const legacyLocalSnapshot=sharedWorkspaceLegacySnapshot?.userId===userId?sharedWorkspaceLegacySnapshot.snapshot:snapshotFor(userId);
 sharedWorkspaceLegacySnapshot={userId,snapshot:legacyLocalSnapshot};
 sharedWorkspaceUserId=userId;sharedWorkspaceModeActive=true;sharedWorkspaceError=null;
 profile=null;data=blank();cloudReady=false;cloudStatus='Connecting to shared business…';render();
 sharedWorkspaceLoad=(async()=>{
  try{
   if(!window.MTBusinessSharedWorkspaces||!window.MTBusinessWorkspaceSession)throw new Error('רכיבי סביבת העסק המשותפת אינם זמינים בגרסה הזו.');
   const legacyPendingRaw=localStorage.getItem(PENDING(userId));
   const legacyPending=window.MTBusinessCloudSyncGuards?.parsePending(legacyPendingRaw);
   if(legacyPendingRaw&&!legacyPending)throw new Error('נמצא עותק עסקי מקומי שלא ניתן לקרוא. הוא נשמר ללא שינוי ולא בוצעה העברה אוטומטית.');
   const legacySnapshot=legacyPending?.snapshot||legacyLocalSnapshot;
   const api=window.MTBusinessSharedWorkspaces.create(client);
   const session=window.MTBusinessWorkspaceSession.create({api,storage:localStorage,userId,blankSnapshot:()=>({profile:null,data:blank()})});
   sharedWorkspaceApi=api;sharedWorkspaceSession=session;
   const invitationUrl=new URL(window.location.href),invitationToken=invitationUrl.searchParams.get('mt_invite');
   let acceptedInvitationBusinessId=null;
   if(invitationToken){
    if(!api.isValidId(invitationToken))throw new Error('קישור ההזמנה אינו תקין.');
    try{acceptedInvitationBusinessId=await api.acceptInvitation(invitationToken);clearTeamInvitationTokenFromUrl()}
    catch(error){if(/email does not match|email.*match/i.test(String(error?.message||'')))throw new Error('ההזמנה מיועדת לאימייל אחר. יש להתחבר לחשבון MONEYTRACE עם אותה כתובת שאליה נשלחה ההזמנה.');throw error}
   }
   await session.initialize({
    legacySnapshot:acceptedInvitationBusinessId?null:legacySnapshot,
    legacyName:legacySnapshot?.profile?.name||'MONEYTRACE Business',
    importLegacySnapshot:acceptedInvitationBusinessId?false:hasWorkspaceData(legacySnapshot)
   });
   if(acceptedInvitationBusinessId){
    await session.refreshBusinesses();
    const selected=await session.selectBusiness(String(acceptedInvitationBusinessId));
    if(selected.status==='stale')throw new Error('ההצטרפות הצליחה, אך טעינת סביבת העסק לא הושלמה. נסה לרענן.');
   }
   if(generation!==cloudGeneration||window.mtUser?.id!==userId||sharedWorkspaceSession!==session)return;
   const sessionState=session.state;
   const activeSnapshot=sessionState.conflict?(sessionState.pendingSnapshot||sessionState.payload):sessionState.payload;
   applySharedWorkspaceSnapshot(activeSnapshot);
   cloudRevision=sessionState.revision;cloudConflict=sessionState.conflict;
   cloudReady=!sessionState.conflict;cloudStatus=cloudConflict?'Conflict — unsynced local copy preserved':'Synced to company';
   writeLocalSnapshot();
   scheduleAccountingOutbox();
   void deliverPendingBusinessInvitationEmail(userId);
   if(acceptedInvitationBusinessId)toast('הצטרפת בהצלחה לסביבת העסק.');
  }catch(error){
   if(generation===cloudGeneration&&window.mtUser?.id===userId){
    sharedWorkspaceError=String(error?.message||'לא ניתן לטעון את סביבת העסק המשותפת.');
    profile=null;data=blank();cloudReady=false;cloudConflict=false;cloudStatus='Shared workspace unavailable';
    console.error('MONEYTRACE shared Business Mode could not initialize',error);
   }
  }finally{
   if(generation===cloudGeneration){sharedWorkspaceLoad=null;cloudLoading=null;cloudLoadingUser=null;}
   if(generation===cloudGeneration)render();
  }
 })();
 cloudLoading=sharedWorkspaceLoad;cloudLoadingUser=userId;
 return sharedWorkspaceLoad;
}
async function hydrateCloud(){
 if(sharedWorkspacesEnabled())return hydrateSharedWorkspace();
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
 const state=cloudConflict?'conflict':/Syncing|Connecting/.test(cloudStatus)?'syncing':cloudReady?(cloudStatus==='Ready to sync'?'ready':'synced'):window.mtUser?.id?'paused':'local';
 const labels={conflict:['נדרש טיפול בסנכרון','יש עותק מקומי שלא סונכרן. שמור גיבוי לפני בחירת גרסה.'],syncing:['הסנכרון מתבצע','השינויים נשמרים במכשיר בזמן שליחת העדכון.'],synced:['מסונכרן לענן','העדכון האחרון אושר על ידי הענן.'],ready:['הסנכרון זמין','נתונים חדשים יועלו לאחר שמירת שינוי.'],paused:['הסנכרון מושהה','השינויים נשמרים במכשיר. אפשר לנסות להתחבר שוב.'],local:['נשמר במכשיר זה','נתוני העסק המקומיים אינם מסונכרנים לחשבון.']};
 const [title,detail]=labels[state];
 let actions='';
 if(state==='conflict')actions='<button type="button" id="bizDownloadConflict">הורדת גיבוי מקומי</button>'+(sharedViewer()?'':'<button type="button" id="bizKeepLocalVersion">השארת המכשיר והעלאה</button>')+'<button type="button" id="bizUseCloudVersion">טעינת גרסת הענן</button>';
 else if(state==='paused')actions='<button type="button" id="bizRetrySync">ניסיון סנכרון חוזר</button>';
 return '<section class="business-sync-card is-'+state+'" role="status" aria-live="polite"><span class="business-sync-indicator" aria-hidden="true"></span><div class="business-sync-copy"><b>'+title+'</b><small>'+detail+'</small></div>'+(actions?'<div class="business-sync-actions">'+actions+'</div>':'')+'</section>';
}
function renderSharedWorkspaceSwitcher(){
 if(!sharedWorkspaceModeActive||!sharedWorkspaceSession)return '';
 const businesses=sharedWorkspaceSession.state.businesses||[];
 const activeId=sharedWorkspaceSession.state.activeBusinessId;
 const roleLabels={owner:'בעלים',admin:'מנהל',accountant:'רואה חשבון',bookkeeper:'מנהל חשבונות',viewer:'צפייה בלבד'};
 const options=businesses.map(item=>'<option value="'+esc(item.businessId)+'" '+(item.businessId===activeId?'selected':'')+'>'+esc(item.name||'עסק ללא שם')+'</option>').join('');
 return '<div class="business-workspace-controls"><label><span>סביבת עסק</span><select id="bizWorkspaceSelect" aria-label="בחירת סביבת עסק">'+options+'</select></label><span class="business-workspace-role">'+esc(roleLabels[sharedBusinessRole()]||sharedBusinessRole()||'חבר צוות')+'</span><button type="button" class="secondary" id="bizCreateWorkspace">＋ עסק נוסף</button></div>';
}
async function switchSharedBusiness(id){
 const session=sharedWorkspaceSession;
 if(!session||!id||id===session.state.activeBusinessId)return;
 cloudReady=false;cloudConflict=false;cloudStatus='Connecting to shared business…';sharedWorkspaceError=null;
 profile=null;data=blank();render();
 try{
  const result=await session.selectBusiness(id);
  if(sharedWorkspaceSession!==session||window.mtUser?.id!==sharedWorkspaceUserId||session.state.activeBusinessId!==id||result.status==='stale')return;
  const state=session.state,selected=state.conflict?(state.pendingSnapshot||state.payload):state.payload;
  applySharedWorkspaceSnapshot(selected);
  cloudRevision=state.revision;cloudConflict=state.conflict;cloudReady=!state.conflict;
  cloudStatus=cloudConflict?'Conflict — unsynced local copy preserved':'Synced to company';
  relationalLedgerLoadGeneration++;relationalAccountingState={status:'idle',userId:window.mtUser?.id,businessId:null,accounts:[],activeAccounts:[],accountByCode:{},journal:[],error:null};
  currentModule='dashboard';render();
 }catch(error){
  if(sharedWorkspaceSession===session&&session.state.activeBusinessId===id){
   sharedWorkspaceError=String(error?.message||'לא ניתן לטעון את העסק שנבחר.');
   cloudReady=false;cloudConflict=false;cloudStatus='Shared workspace unavailable';render();
   toast(sharedWorkspaceError);
  }
 }
}
async function submitSharedBusinessCreation(values,form){
 const session=sharedWorkspaceSession,userId=window.mtUser?.id;
 if(!session||!userId||userId!==sharedWorkspaceUserId){toast('יש להתחבר מחדש לפני יצירת סביבת עסק.');return}
 const name=String(values.name||'').trim(),type=TYPES[values.type]?values.type:'other',vat=Number(values.vat??profile?.vat??18);
 if(name.length<1||name.length>160){toast('יש להזין שם עסק באורך של 1 עד 160 תווים.');return}
 const initialProfile=defaultProfile({name,type,vat:Number.isFinite(vat)?vat:18});
 const snapshot={profile:initialProfile,data:blank()};
 const submit=form?.querySelector('button[type="submit"]');if(submit)submit.disabled=true;
 $('#bizSharedBusinessDialog')?.remove();
 cloudReady=false;cloudStatus='Creating business workspace…';render();
 try{
  const result=await session.createBusiness(name,'ILS',snapshot);
  if(sharedWorkspaceSession!==session||window.mtUser?.id!==userId)return;
  if(result.business?.role!=='owner')throw new Error('העסק נוצר אך לא התקבלה הרשאת בעלים. יש לרענן לפני יצירת הזמנות.');
  applySharedWorkspaceSnapshot(session.state.payload);
  cloudRevision=result.revision;cloudReady=true;cloudConflict=false;cloudStatus='Synced to company';
  sharedWorkspaceError=null;currentModule='dashboard';render();toast('סביבת העסק נוצרה בענן');
 }catch(error){
  if(sharedWorkspaceSession===session&&window.mtUser?.id===userId){
   applySharedWorkspaceSnapshot(session.state.payload);
   cloudReady=false;cloudConflict=session.state.conflict;cloudStatus=cloudConflict?'Conflict — unsynced local copy preserved':'Sync paused — local changes preserved';
   render();toast(error.message||'לא ניתן ליצור סביבת עסק חדשה');
  }
 }finally{if(submit)submit.disabled=false}
}
function createSharedBusiness(){
 const session=sharedWorkspaceSession,root=$('#businessRoot');
 if(!session||!root)return;
 $('#bizSharedBusinessDialog')?.remove();
 const typeOptions=Object.entries(TYPES).map(([key,item])=>'<option value="'+esc(key)+'" '+(profile?.type===key?'selected':'')+'>'+esc(item.name)+'</option>').join('');
 const dialog=document.createElement('section');
 dialog.className='business-section';
 dialog.id='bizSharedBusinessDialog';
 dialog.innerHTML='<h3>יצירת סביבת עסק בענן</h3><p>העסק יישמר בחשבון שלך ותהיה לך הרשאת בעלים.</p><form id="bizSharedCreateForm" class="business-form"><label>שם העסק<input name="name" required maxlength="160" autocomplete="organization" value="'+esc(profile?.name||'')+'"></label><label>סוג העסק<select name="type">'+typeOptions+'</select></label><label>שיעור מע״מ לצורך הערכה בלבד (%)<input name="vat" type="number" min="0" max="100" value="'+esc(profile?.vat??18)+'"></label><div class="business-actions"><button class="primary" type="submit">יצירת סביבת עסק</button><button class="secondary" type="button" id="bizCancelCreateWorkspace">ביטול</button></div></form>';
 root.prepend(dialog);
 dialog.scrollIntoView({behavior:'smooth',block:'center'});
 dialog.querySelector('[name="name"]')?.focus();
}
async function retryCloudSync(){cloudStatus='Connecting to cloud…';render();await hydrateCloud();render()}
async function keepLocalVersion(){
 const userId=window.mtUser?.id,client=window.mtSupabase;if(!userId||!client)return;
 if(!confirm('הורד תחילה גיבוי מקומי. להעלות את העותק שבמכשיר ולדרוס את הגרסה הנוכחית בענן?'))return;
 if(sharedWorkspaceModeActive&&sharedWorkspaceSession){
  if(sharedViewer()){toast('לחשבון הזה יש הרשאת צפייה בלבד.');return}
  const session=sharedWorkspaceSession;
  try{
   const result=await session.resolveConflict('local');
   if(result.status==='stale'||sharedWorkspaceSession!==session||window.mtUser?.id!==userId)return;
   applySharedWorkspaceSnapshot(session.state.payload);cloudRevision=session.state.revision;
   cloudConflict=false;cloudReady=true;cloudStatus='Synced to company';render();toast('העותק המקומי נשמר בסביבת העסק.');
  }catch(error){cloudRevision=session.state.revision;cloudConflict=session.state.conflict;cloudReady=false;cloudStatus='Conflict — unsynced local copy preserved';render();toast(error.message||'לא ניתן לשחזר את העותק המקומי.')}
  return;
 }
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
 const userId=window.mtUser?.id,client=window.mtSupabase;if(!userId||!client)return;
 if(!confirm('הורד תחילה גיבוי מקומי. להחליף את העותק המקומי בגרסה הנוכחית שבענן?'))return;
 if(sharedWorkspaceModeActive&&sharedWorkspaceSession){
  const session=sharedWorkspaceSession;
  try{
   const result=await session.resolveConflict('cloud');
   if(result.status==='stale'||sharedWorkspaceSession!==session||window.mtUser?.id!==userId)return;
   applySharedWorkspaceSnapshot(session.state.payload);cloudRevision=session.state.revision;
   cloudConflict=false;cloudReady=true;cloudStatus='Synced to company';render();toast('גרסת העסק מהענן נטענה.');
  }catch(error){cloudReady=false;cloudConflict=true;cloudStatus='Conflict — unsynced local copy preserved';render();toast(error.message||'לא ניתן לטעון את גרסת העסק מהענן.')}
  return;
 }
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
function renderInventory(){const value=sum(data.products,x=>x.stock*x.cost);return `<section class="business-section"><h3>מלאי ומוצרים</h3><p>מעקב כמויות, עלות, מחיר מכירה ורווח גולמי משוער.</p><div class="business-alert">שווי מלאי לפי עלות: ${money(value)} · ${data.products.filter(x=>x.stock<=x.reorder).length} פריטים דורשים בדיקה</div><div class="business-forms">${productForm()}<div class="business-form"><h4>מוצרים</h4>${listRows(data.products,'אין מוצרים. הוסף מוצר ראשון כדי להתחיל לנהל מלאי.',x=>`<div class="business-row"><div><b>${userContent(x.name)}</b><small>מלאי: ${Number(x.stock)||0} · עלות ${money(x.cost)} · מחיר ${money(x.price)} · רווח גולמי ${money(x.price-x.cost)}</small></div><div class="business-actions"><button data-biz-stock="${esc(x.id)}" data-delta="-1">−</button><button data-biz-stock="${esc(x.id)}" data-delta="1">＋</button><button data-biz-delete="product" data-id="${esc(x.id)}">×</button></div></div>`)}</div></div></section>`}
function renderCashflow(){
 const t=monthTotals(),supplierOutflows=(data.supplierBills||[]).filter(x=>x.status!=='paid'&&x.due).map(x=>({id:'supplier-'+x.id,kind:'expense',amount:x.amount,date:x.due,title:'תשלום לספק: '+(data.suppliers.find(s=>s.id===x.supplierId)?.name||'ספק')+' — '+x.title})),forecast=window.MTBusinessAccounting.cashflowForecast([...data.entries,...supplierOutflows],data.invoices,today(),30);
 const schedule=forecast.schedule.slice(0,8);
 const scheduleHtml=schedule.length?'<div class="business-list">'+schedule.map(x=>'<div class="business-row"><div><b>'+esc(x.label)+'</b><small>'+esc(x.date)+' · '+(x.kind==='receivable'?'גבייה צפויה':x.kind==='income'?'הכנסה מתוכננת':'הוצאה מתוכננת')+'</small></div><strong class="'+(x.kind==='expense'?'business-negative':'business-positive')+'">'+(x.kind==='expense'?'−':'+')+money(x.amount)+'</strong></div>').join('')+'</div>':'<div class="business-empty">אין כרגע גבייה או תנועות מתוכננות עם תאריך ב־30 הימים הקרובים.</div>';
 return '<section class="business-section"><h3>תזרים מזומנים · 30 הימים הקרובים</h3><p>תחזית ניהולית על בסיס מועדי גבייה ותנועות עתידיות שהוזנו. אין כאן חיבור לחשבון הבנק.</p><div class="business-grid">'+stat('נטו החודש',money(t.net),'בפועל לפי תנועות שתועדו')+stat('גבייה צפויה',money(forecast.receivablesDue),'דרישות פתוחות שמועדן ב־30 הימים הקרובים')+stat('דרישות באיחור',money(forecast.overdueReceivables),'מוצגות בנפרד ואינן נספרות כגבייה צפויה')+stat('הוצאות מתוכננות',money(forecast.plannedExpenses),'תנועות עתידיות שהוזנו')+'</div><div class="business-alert">שינוי צפוי בתזרים: '+money(forecast.netExpectedMovement)+' (גבייה צפויה + הכנסות מתוכננות − הוצאות מתוכננות). זה אינו יתרת בנק או הבטחה לגבייה.</div><h4 style="margin-top:18px">תנועות וגבייה קרובות</h4>'+scheduleHtml+'<small class="business-muted">התחזית אינה כוללת הוצאות חוזרות שלא הוזנו, חיובים בנקאיים לא מתועדים או חשבוניות ללא תאריך יעד. מלאי לפי עלות: '+money(sum(data.products,x=>x.stock*x.cost))+'</small></section>';
}

function renderProfit(){const by={};data.entries.filter(x=>x.kind==='expense'&&x.date.slice(0,7)===month()).forEach(x=>by[x.category||'אחר']=(by[x.category||'אחר']||0)+x.amount);const rows=Object.entries(by).sort((a,b)=>b[1]-a[1]);const prods=data.products.slice().sort((a,b)=>(b.price-b.cost)-(a.price-a.cost));return `<section class="business-section"><h3>רווחיות העסק</h3><p>ניתוח תפעולי על בסיס הנתונים שהוזנו. לא כולל בהכרח מסים, שכר, פחת או עלויות שלא תועדו.</p><div class="business-grid">${stat('רווח גולמי פוטנציאלי במלאי',money(sum(data.products,x=>(x.price-x.cost)*x.stock)))}${stat('שיעור רווח גולמי ממוצע',data.products.length?(sum(data.products,x=>x.price-x.cost)/Math.max(1,sum(data.products,x=>x.price))*100).toFixed(1)+'%':'—')}${stat('מספר מוצרים',data.products.length)}${stat('הוצאות החודש',money(monthTotals().out))}</div><h4>הוצאות לפי קטגוריה</h4>${listRows(rows,'אין הוצאות מתועדות החודש.',x=>`<div class="business-row"><b>${userContent(x[0])}</b><strong>${money(x[1])}</strong></div>`)}<h4 style="margin-top:18px">מוצרים לפי רווח ליחידה</h4>${listRows(prods.slice(0,8),'הוסף מוצרים כדי לראות רווחיות.',x=>`<div class="business-row"><div><b>${userContent(x.name)}</b><small>מחיר ${money(x.price)} · עלות ${money(x.cost)}</small></div><strong class="business-positive">${money(x.price-x.cost)} ליחידה</strong></div>`)}</section>`}
function renderTax(){const t=monthTotals(),vat=profile.vat||0,estimate=t.inc*vat/(100+vat);return `<section class="business-section"><h3>מעקב מסים ומע״מ</h3><p>כלי מעקב והערכה בלבד — אינו מחשב חבות מס סופית ואינו מחליף ייעוץ מקצועי.</p><form id="bizVat" class="business-form" style="max-width:420px"><label>שיעור מע״מ לצורך אומדן (%)<input name="vat" type="number" min="0" max="100" value="${Number(profile.vat)||0}"></label><button class="secondary">עדכון שיעור</button></form><div class="business-grid">${stat('הכנסות החודש',money(t.inc))}${stat('אומדן רכיב מע״מ בהכנסות',money(estimate),'בהנחה שהמחיר כולל מע״מ')}${stat('הוצאות החודש',money(t.out))}${stat('רווח תפעולי לפני מס',money(t.net))}</div><div class="business-alert">האומדן אינו מקזז מע״מ תשומות ואינו כולל מס הכנסה, ביטוח לאומי, פטורים או התאמות חשבונאיות. יש לאמת מול רואה חשבון.</div></section>`}
function renderReports(){const rows=data.entries.slice().sort((a,b)=>b.date.localeCompare(a.date));return `<section class="business-section"><h3>דוחות עסקיים</h3><p>ייצוא הפעילות העסקית בלבד לקובץ CSV שאפשר לפתוח ב־Excel.</p><button class="primary" id="bizExport">↓ ייצוא דוח עסקי CSV</button><div class="business-list" style="margin-top:14px">${listRows(rows.slice(0,12),'אין נתונים לדוח.',x=>`<div class="business-row"><div><b>${userContent(x.title)}</b><small>${userContent(x.date)} · ${x.category?userContent(x.category):''}</small></div><strong>${x.kind==='income'?'+':'−'}${money(x.amount)}</strong></div>`)}</div></section>`}
function renderStaff(){return `<section class="business-section"><h3>עובדים ומשמרות</h3><p>רישום עובדים ומעקב בסיסי אחר שעות עבודה ועלות משמרת. לא מערכת שכר.</p><div class="business-forms"><form class="business-form" id="bizStaff"><h4>＋ הוספת עובד / משמרת</h4><label>שם העובד<input name="name" required></label><div class="form-row"><label>תאריך<input name="date" type="date" value="${today()}" required></label><label>שעות עבודה<input name="hours" type="number" min="0" step="0.5" required></label></div><label>עלות לשעה (₪)<input name="rate" type="number" min="0" step="0.01" required></label><button class="secondary">שמירת משמרת</button></form><div class="business-form"><h4>משמרות שנרשמו</h4>${listRows(data.staff.slice().sort((a,b)=>b.date.localeCompare(a.date)),'אין משמרות עדיין.',x=>`<div class="business-row"><div><b>${userContent(x.name)}</b><small>${userContent(x.date)} · ${Number(x.hours)||0} שעות</small></div><strong>${money(x.hours*x.rate)}</strong></div>`)}</div></div></section>`}
function renderSpecial(){const type=profile.type;let title='ניהול פעילות ייעודית',desc='כלים שמתאימים לאופי העסק שלך.',form='';
if(type==='food'){title='תמחור מנות ומתכונים';desc='חשב עלות חומרי גלם למנה והשווה למחיר המכירה.';form=`<form class="business-form" id="bizSpecial"><h4>＋ הוספת מנה</h4><label>שם המנה<input name="name" required></label><div class="form-row"><label>עלות חומרי גלם למנה (₪)<input name="cost" type="number" min="0" step="0.01" required></label><label>מחיר בתפריט (₪)<input name="price" type="number" min="0" step="0.01" required></label></div><button class="secondary">שמירת מנה</button></form>`}
else if(type==='online'){title='הזמנות ומשלוחים';desc='עקוב אחרי הזמנות, עלות משלוח והחזרות.';form=`<form class="business-form" id="bizSpecial"><h4>＋ הזמנה חדשה</h4><label>מספר הזמנה / לקוח<input name="name" required></label><div class="form-row"><label>סכום הזמנה (₪)<input name="amount" type="number" min="0" step="0.01" required></label><label>עלות משלוח (₪)<input name="cost" type="number" min="0" step="0.01" value="0"></label></div><label>סטטוס<select name="status"><option>חדשה</option><option>נשלחה</option><option>נמסרה</option><option>הוחזרה</option></select></label><button class="secondary">שמירת הזמנה</button></form>`}
else if(type==='freelance'||type==='trades'){title='פרויקטים והצעות מחיר';desc='נהל עבודות, הצעות מחיר, סטטוס וסכום צפוי.';form=`<form class="business-form" id="bizSpecial"><h4>＋ פרויקט / הצעת מחיר</h4><label>שם פרויקט / לקוח<input name="name" required></label><div class="form-row"><label>סכום מוצע (₪)<input name="amount" type="number" min="0" step="0.01" required></label><label>עלות משוערת (₪)<input name="cost" type="number" min="0" step="0.01" value="0"></label></div><label>סטטוס<select name="status"><option>טיוטה</option><option>נשלחה ללקוח</option><option>אושרה</option><option>הושלמה</option><option>נדחתה</option></select></label><button class="secondary">שמירת פרויקט</button></form>`}
else if(type==='property'){title='נכסים ושכירויות';desc='מעקב אחר נכסים, שכר דירה והוצאות חודשיות.';form=`<form class="business-form" id="bizSpecial"><h4>＋ נכס / יחידת השכרה</h4><label>שם הנכס / כתובת<input name="name" required></label><div class="form-row"><label>שכר דירה חודשי (₪)<input name="amount" type="number" min="0" step="0.01" required></label><label>הוצאות חודשיות (₪)<input name="cost" type="number" min="0" step="0.01" value="0"></label></div><label>שוכר / הערה<input name="status"></label><button class="secondary">שמירת נכס</button></form>`}
else if(type==='manufacturing'){title='תכנון אצוות ייצור';desc='תעד כמויות ועלות ייצור משוערת לכל אצווה.';form=`<form class="business-form" id="bizSpecial"><h4>＋ אצוות ייצור</h4><label>מוצר / אצווה<input name="name" required></label><div class="form-row"><label>כמות יחידות<input name="amount" type="number" min="0" required></label><label>עלות כוללת (₪)<input name="cost" type="number" min="0" step="0.01" required></label></div><button class="secondary">שמירת אצווה</button></form>`}
else{title='מבצעים ופעילות מיוחדת';desc='תעד פעילות עסקית ייחודית, סכום וסטטוס.';form=`<form class="business-form" id="bizSpecial"><h4>＋ פעילות חדשה</h4><label>שם הפעילות<input name="name" required></label><div class="form-row"><label>סכום (₪)<input name="amount" type="number" min="0" step="0.01" value="0"></label><label>עלות (₪)<input name="cost" type="number" min="0" step="0.01" value="0"></label></div><label>סטטוס / הערה<input name="status"></label><button class="secondary">שמירה</button></form>`}
const rows=data.special.map(x=>{let extra=type==='food'?`עלות ${money(x.cost)} · מחיר ${money(x.price)} · רווח ${money(x.price-x.cost)}`:type==='property'?`שכירות ${money(x.amount)} · הוצאות ${money(x.cost)} · נטו ${money(x.amount-x.cost)}`:type==='online'?`סכום ${money(x.amount)} · משלוח ${money(x.cost)} · ${esc(x.status)}`:type==='manufacturing'?`${Number(x.amount)||0} יחידות · עלות ${money(x.cost)} · עלות ליחידה ${money(x.cost/Math.max(1,x.amount))}`:`סכום ${money(x.amount)} · עלות ${money(x.cost)} · ${esc(x.status||'')}`;return `<div class="business-row"><div><b>${userContent(x.name)}</b><small>${extra}</small></div><button class="business-chip" data-biz-delete="special" data-id="${esc(x.id)}">מחיקה</button></div>`}).join('');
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
 const opts=A.ACCOUNTS.map(a=>'<option value="'+esc(a.code)+'">'+esc(a.code)+' · '+esc(a.name)+'</option>').join('');
 const fmt=n=>money2(n);
 const rows=data.accountingJournal.slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,8).map(e=>'<div class="business-row"><div><b>'+esc(e.memo)+'</b><small>'+esc(e.date)+' · '+e.lines.map(l=>esc(A.ACCOUNTS.find(a=>a.code===l.account)?.name||l.account)).join(' / ')+(e.reversalOf?' · פקודת ביטול':'')+'</small></div><div class="business-actions"><strong>'+fmt(e.lines.reduce((n,l)=>n+Number(l.debit||0),0))+'</strong>'+(e.reversalOf?'':'<button class="business-chip" data-biz-reverse="'+esc(e.id)+'">ביטול באמצעות פקודה נגדית</button>')+'</div></div>').join('');
 const trial=summary.trialBalance.filter(a=>a.debit||a.credit).map(a=>'<tr><td>'+esc(a.code)+'</td><td>'+esc(a.name)+'</td><td>'+fmt(a.debit)+'</td><td>'+fmt(a.credit)+'</td><td>'+fmt(Math.abs(a.balance))+' '+(a.balance>=0?'חובה':'זכות')+'</td></tr>').join('');
 return importPanel+'<section class="business-section"><div class="business-card-title"><div><h3>הנהלת חשבונות כפולה</h3><p>יומן פקודות, מאזן בוחן, רווח והפסד ומאזן. כל פקודה חייבת להיות מאוזנת.</p></div></div><div class="business-grid">'+stat('הכנסות חשבונאיות',fmt(summary.profitAndLoss.income)) + stat('הוצאות חשבונאיות',fmt(summary.profitAndLoss.expenses))+stat('רווח / הפסד',fmt(summary.profitAndLoss.net))+stat('תנועת מזומן נטו',fmt(summary.cashMovement))+'</div><div class="business-alert '+(summary.isBalanced?'':'business-alert-danger')+'">'+(summary.isBalanced?'המאזן מאוזן לפי הפקודות שנרשמו.':'נמצאה אי-התאמה במאזן. יש לבדוק את הפקודות.')+' זהו רישום ניהולי בלבד ואינו אישור חשבונאי או מס.</div><div class="business-forms"><form class="business-form" id="bizJournal"><h4>＋ רישום פקודת יומן</h4><label>תאריך<input name="date" type="date" value="'+today()+'" required></label><label>תיאור הפקודה<input name="memo" required placeholder="למשל: מכירה שהתקבלה בבנק"></label><label>חשבון חובה<select name="debitAccount">'+opts+'</select></label><label>חשבון זכות<select name="creditAccount">'+opts+'</select></label><label>סכום (₪)<input name="amount" type="number" min="0.01" step="0.01" required></label><button class="primary">בדיקה ושמירת פקודה מאוזנת</button><small class="business-muted">כל פקודה נשמרת ביומן. אין מחיקה או שינוי של פקודה לאחר רישומה.</small></form><div class="business-form"><h4>דוחות חשבונאיים</h4><div class="business-mini-metrics"><div><span>נכסים</span><b>'+fmt(summary.balanceSheet.assets)+'</b></div><div><span>התחייבויות</span><b>'+fmt(summary.balanceSheet.liabilities)+'</b></div><div><span>הון עצמי כולל רווח תקופתי</span><b>'+fmt(summary.balanceSheet.equity)+'</b></div><div><span>הפרש מאזן</span><b>'+fmt(summary.balanceSheet.difference)+'</b></div></div><button class="secondary" id="bizAccountingExport">ייצוא דוחות חשבונאיים (CSV)</button></div></div><div class="business-section"><h3>מאזן בוחן</h3><div class="business-table-wrap"><table><thead><tr><th>קוד</th><th>חשבון</th><th>חובה</th><th>זכות</th><th>יתרה</th></tr></thead><tbody>'+trial+'</tbody></table></div></div><div class="business-section"><h3>פקודות אחרונות</h3>'+(rows||'<div class="business-empty">עדיין לא נרשמו פקודות יומן.</div>')+'</div><small class="business-muted">יומן הנהלת החשבונות הוא חלק מנתוני סביבת העסק. כשהסנכרון פעיל הוא מסונכרן לענן; עד לקבלת אישור מהענן השינויים נשמרים בעותק המקומי ובהמתנה לסנכרון. MONEYTRACE אינו מפיק דוחות סטטוטוריים ואינו מגיש דיווחי מס.</small></section>';
}
function moduleSection(key){return ({dashboard:renderDashboard,accounting:renderAccounting,customers:renderCustomers,suppliers:renderSuppliers,invoices:renderInvoices,inventory:renderInventory,staff:renderStaff,special:renderSpecial,cashflow:renderCashflow,profit:renderProfit,tax:renderTax,reports:renderReports,ai:renderAI})[key]?.()||''}

function teamDate(value){if(!value)return '—';const date=new Date(value);return Number.isNaN(date.getTime())?'—':date.toLocaleDateString('he-IL')}
function teamRoleLabel(role){return ({owner:'בעלים',admin:'מנהל',accountant:'רואה חשבון',bookkeeper:'מנהל חשבונות',viewer:'צפייה בלבד'})[role]||role||'—'}
// Mirrors the server rules for mt_remove_business_member /
// mt_set_business_member_role; the server remains the authority.
function canManageTeamMember(actorRole,member,actorId){
 if(!member||member.role==='owner'||String(member.userId)===String(actorId||''))return false;
 if(actorRole==='owner')return true;
 return actorRole==='admin'&&member.role!=='admin';
}
function teamMemberRoleOptions(actorRole){
 const roles=[['accountant','רואה חשבון'],['bookkeeper','מנהל חשבונות'],['viewer','צפייה בלבד']];
 return actorRole==='owner'?[['admin','מנהל'],...roles]:roles;
}
const BUSINESS_INVITE_EMAIL_PENDING_KEY='moneytrace_pending_invitation_email_v1';
const GOOGLE_MAIL_ACCESS_TOKEN_KEY='moneytrace_google_mail_access_token_v1';
function invitationAuthRedirectUrl(){return 'https://solotzvi-commits.github.io/Moneytrace-/'}
async function requestGoogleMailPermission(invitationId){
 const userId=String(window.mtUser?.id||'');
 if(!userId||!window.mtSupabase)throw new Error('יש להתחבר לחשבון בעל העסק לפני שליחת הזמנה.');
 sessionStorage.setItem(BUSINESS_INVITE_EMAIL_PENDING_KEY,JSON.stringify({invitationId:String(invitationId),userId}));
 const {error}=await window.mtSupabase.auth.signInWithOAuth({provider:'google',options:{scopes:'openid email profile https://www.googleapis.com/auth/gmail.send',redirectTo:invitationAuthRedirectUrl(),queryParams:{prompt:'select_account'}}});
 if(error){sessionStorage.removeItem(BUSINESS_INVITE_EMAIL_PENDING_KEY);throw error}
}
function invitationEmailErrorMessage(error){
 if(error?.code==='invitation_rate_limited'){
  const seconds=Math.max(1,Number(error.retryAfterSeconds)||60);
  const wait=seconds<90?'דקה':seconds<3600?Math.ceil(seconds/60)+' דקות':Math.ceil(seconds/3600)+' שעות';
  return 'נשלחו יותר מדי הזמנות. נסה שוב בעוד '+wait+'.';
 }
 return error?.message||'לא ניתן לשלוח את דוא״ל ההזמנה.';
}
async function sendBusinessInvitationEmail(invitationId){
 const token=sessionStorage.getItem(GOOGLE_MAIL_ACCESS_TOKEN_KEY);
 if(!token){await requestGoogleMailPermission(invitationId);return {authorizationRequired:true}}
 try{
  await sharedWorkspaceSession.sendInvitationEmail(invitationId,token);
  return {sent:true};
 }finally{
  // The Gmail token is single-purpose: clear it after every send attempt,
  // success or failure, so it cannot be reused later in the tab session.
  sessionStorage.removeItem(GOOGLE_MAIL_ACCESS_TOKEN_KEY);
  sessionStorage.removeItem(BUSINESS_INVITE_EMAIL_PENDING_KEY);
 }
}
async function deliverPendingBusinessInvitationEmail(userId){
 let pending;
 try{pending=JSON.parse(sessionStorage.getItem(BUSINESS_INVITE_EMAIL_PENDING_KEY)||'null')}catch{return}
 if(!pending||pending.userId!==String(userId)||!pending.invitationId){
  // A pending invitation for another account can never be delivered by this
  // session; do not retain its Gmail token.
  if(pending){sessionStorage.removeItem(GOOGLE_MAIL_ACCESS_TOKEN_KEY);sessionStorage.removeItem(BUSINESS_INVITE_EMAIL_PENDING_KEY);}
  return;
 }
 if(!sessionStorage.getItem(GOOGLE_MAIL_ACCESS_TOKEN_KEY)){
  sessionStorage.removeItem(BUSINESS_INVITE_EMAIL_PENDING_KEY);
  toast('לא ניתן לשלוח בלי אישור Google. ההזמנה נשארה ממתינה.');return;
 }
 if(!['owner','admin'].includes(sharedBusinessRole())){
  sessionStorage.removeItem(GOOGLE_MAIL_ACCESS_TOKEN_KEY);
  sessionStorage.removeItem(BUSINESS_INVITE_EMAIL_PENDING_KEY);
  toast('לחשבון הזה אין הרשאה לשלוח הזמנות.');return;
 }
 try{
  await sendBusinessInvitationEmail(pending.invitationId);
  toast('נשלח דוא״ל הזמנה מ־solotzvi@gmail.com.');
 }catch(error){toast(error.message||'לא ניתן לשלוח את דוא״ל ההזמנה. ההזמנה נשארה ממתינה.')}
}
function clearTeamInvitationTokenFromUrl(){
 const url=new URL(window.location.href);
 if(!url.searchParams.has('mt_invite'))return;
 url.searchParams.delete('mt_invite');
 window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);
}
function renderTeamManagement(){
 if(!sharedWorkspaceModeActive||!sharedWorkspaceSession)return '';
 const role=sharedBusinessRole(),canSeeMembers=['owner','admin','accountant'].includes(role),canManage=['owner','admin'].includes(role);
 const inviteRoles=role==='owner'?[['admin','מנהל'],['accountant','רואה חשבון'],['bookkeeper','מנהל חשבונות'],['viewer','צפייה בלבד']]:[['accountant','רואה חשבון'],['bookkeeper','מנהל חשבונות'],['viewer','צפייה בלבד']];
 return '<section class="business-section business-team-section"><div class="business-team-heading"><div><h3>ניהול צוות והרשאות</h3><p>חברי צוות מקבלים גישה לאותה סביבת עסק לפי התפקיד שהוגדר להם.</p></div><button type="button" class="secondary" id="bizTeamRefresh">רענון</button></div>'+
 (canSeeMembers?'<div id="bizTeamMembers" class="business-team-list"><p class="business-muted">טוען חברי צוות…</p></div>':'<p class="business-muted">רשימת חברי הצוות זמינה לבעלים, למנהלים ולרואי חשבון.</p>')+
 (canManage?'<div class="business-team-invite"><h4>הזמנת חבר צוות</h4><form id="bizTeamInviteForm" class="business-team-form"><label>כתובת אימייל<input type="email" name="email" required maxlength="254" autocomplete="email" placeholder="name@example.com"></label><label>תפקיד<select name="role">'+inviteRoles.map(([value,label])=>'<option value="'+value+'">'+label+'</option>').join('')+'</select></label><button type="submit">יצירת הזמנה</button></form><div id="bizTeamInviteResult" aria-live="polite"></div><div id="bizTeamInvitations" class="business-team-list"><p class="business-muted">טוען הזמנות…</p></div></div>':'<p class="business-muted">רק בעלים ומנהלים יכולים ליצור ולבטל הזמנות.</p>')+
 '</section><section class="business-section business-team-accept"><h3>קבלת הזמנה לעסק</h3><p>אם קיבלת קוד הזמנה, התחבר לחשבון MONEYTRACE שאומת עם כתובת האימייל שאליה נשלחה ההזמנה והדבק כאן את הקוד.</p><form id="bizTeamAcceptForm" class="business-team-form"><label>קוד הזמנה<input name="token" required inputmode="text" autocomplete="off" value="'+esc(new URLSearchParams(window.location.search).get("mt_invite")||"")+'" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"></label><button type="submit">קבלת הזמנה</button></form></section>';
}
async function refreshTeamManagement(){
 const session=sharedWorkspaceSession,role=sharedBusinessRole(),generation=++teamRequestGeneration;
 if(!session||!sharedWorkspaceModeActive||currentModule!=='settings')return;
 const membersNode=$('#bizTeamMembers'),invitesNode=$('#bizTeamInvitations');
 try{
  const requests=[];
  if(['owner','admin','accountant'].includes(role))requests.push(session.listMembers());
  else requests.push(Promise.resolve(null));
  if(['owner','admin'].includes(role))requests.push(session.listInvitations());
  else requests.push(Promise.resolve(null));
  const [members,invitations]=await Promise.all(requests);
  if(generation!==teamRequestGeneration||session!==sharedWorkspaceSession)return;
  if(membersNode&&Array.isArray(members)){
   const canManageMembers=['owner','admin'].includes(role),actorId=window.mtUser?.id;
   membersNode.innerHTML='<h4>חברי העסק ('+members.length+')</h4>'+(members.length?'<div class="business-table-wrap"><table><thead><tr><th>אימייל</th><th>תפקיד</th><th>הצטרפות</th>'+(canManageMembers?'<th>פעולה</th>':'')+'</tr></thead><tbody>'+members.map(member=>{
    const manageable=canManageMembers&&canManageTeamMember(role,member,actorId);
    const roleCell=manageable?'<select data-biz-member-role="'+esc(member.userId)+'" aria-label="שינוי תפקיד">'+teamMemberRoleOptions(role).map(([value,label])=>'<option value="'+value+'"'+(member.role===value?' selected':'')+'>'+label+'</option>').join('')+'</select>':esc(teamRoleLabel(member.role));
    const actionCell=canManageMembers?'<td>'+(manageable?'<button type="button" class="secondary" data-biz-remove-member="'+esc(member.userId)+'" data-biz-member-email="'+esc(member.email||'')+'">הסרה מהעסק</button>':'')+'</td>':'';
    return '<tr><td>'+esc(member.email||'משתמש ללא אימייל')+'</td><td>'+roleCell+'</td><td>'+teamDate(member.joinedAt)+'</td>'+actionCell+'</tr>';
   }).join('')+'</tbody></table></div>':'<p class="business-muted">עדיין אין חברי צוות נוספים.</p>');
  }
  if(invitesNode&&Array.isArray(invitations)){
   const pending=invitations.filter(item=>!item.acceptedAt&&!item.revokedAt&&(!item.expiresAt||new Date(item.expiresAt)>new Date()));
   invitesNode.innerHTML='<h4>הזמנות ('+pending.length+' ממתינות)</h4>'+(pending.length?'<div class="business-table-wrap"><table><thead><tr><th>אימייל</th><th>תפקיד</th><th>תוקף עד</th><th>נשלח</th><th>פעולה</th></tr></thead><tbody>'+pending.map(item=>'<tr><td>'+esc(item.email)+'</td><td>'+esc(teamRoleLabel(item.role))+'</td><td>'+teamDate(item.expiresAt)+'</td><td>'+(item.emailSentCount?esc(item.emailSentCount+(item.lastEmailSentAt?' · '+teamDate(item.lastEmailSentAt):'')):'—')+'</td><td><button type="button" class="secondary" data-biz-send-invite="'+esc(item.invitationId)+'">שליחת דוא״ל</button> <button type="button" class="secondary" data-biz-revoke-invite="'+esc(item.invitationId)+'">ביטול</button></td></tr>').join('')+'</tbody></table></div>':'<p class="business-muted">אין הזמנות ממתינות.</p>');
  }
 }catch(error){
  if(generation!==teamRequestGeneration)return;
  if(membersNode)membersNode.innerHTML='<p class="business-error">'+esc(error.message||'לא ניתן לטעון את חברי הצוות.')+'</p>';
  if(invitesNode)invitesNode.innerHTML='<p class="business-error">'+esc(error.message||'לא ניתן לטעון את ההזמנות.')+'</p>';
 }
}

function renderSettings(){const business=sharedWorkspaceSession?.state?.activeBusiness;const canDelete=sharedWorkspaceModeActive&&business?.role==='owner';return `<section class="business-section"><h3>התאמת סביבת העסק</h3><p>בחר אילו כלים להציג. אפשר להפעיל או לכבות מודולים בכל עת.</p><div class="business-settings">${MODULES.map(([k,n])=>`<label><input type="checkbox" data-biz-module="${k}" ${active(k)?'checked':''}>${n}</label>`).join('')}</div><div class="business-actions" style="margin-top:14px"><button id="bizEditProfile">שינוי סוג העסק / פרטים</button><button id="bizReset">איפוס סביבת העסק</button></div><small class="business-muted">הנתונים העסקיים נשמרים בנפרד מהתנועות האישיות. מצב הסנכרון מוצג בראש סביבת העסק; שינויים שלא אושרו על ידי הענן נשארים מסומנים במכשיר.</small>${canDelete?`<section class="business-section business-danger-zone"><h3>מחיקת העסק</h3><p>המחיקה לצמיתות תסיר את סביבת העסק ואת הנתונים העסקיים בענן, כולל היומן והחשבונות, ותבטל את הגישה לכל חברי הצוות וההזמנות. נתונים אישיים לא יימחקו. לחברים ייתכן שכבר יש עותק מקומי במכשירים שלהם.</p><button type="button" class="danger" id="bizDeleteBusiness">מחיקת העסק לצמיתות</button><div id="bizDeleteConfirm" hidden><label for="bizDeleteNameConfirm">כדי לאשר, כתוב/כתבי את שם העסק: <strong>${esc(business.name)}</strong></label><input id="bizDeleteNameConfirm" type="text" autocomplete="off"><button type="button" class="danger" id="bizDeleteBusinessConfirm" disabled>כן, למחוק את העסק</button><button type="button" class="secondary" id="bizCancelDeleteBusiness">ביטול</button></div></section>`:''}</section>`+(sharedWorkspaceModeActive?renderTeamManagement():'')}
function render(){
 const root=$('#businessRoot');if(!root)return;
 if(sharedWorkspaceModeActive&&sharedWorkspaceError){
  root.innerHTML=renderSyncStatus()+renderSharedWorkspaceSwitcher()+'<section class="business-section"><h3>סביבת העסק המשותפת אינה זמינה</h3><p>'+esc(sharedWorkspaceError)+'</p><button type="button" class="secondary" id="bizRetrySync">ניסיון חיבור מחדש</button></section>';
  return;
 }
 if(sharedWorkspaceModeActive&&(!sharedWorkspaceSession||!sharedWorkspaceSession.state.initialized)){
  root.innerHTML=renderSyncStatus()+'<section class="business-section"><h3>מתחבר לסביבת העסק</h3><p>הנתונים העסקיים נטענים מהמרחב המשותף. אין לבצע שינויים עד לסיום הטעינה.</p></section>';
  return;
 }
 if(!profile){
  const emptyView=sharedViewer()?'<section class="business-section"><h3>סביבת העסק טרם הוגדרה</h3><p>לבעל העסק או למנהל יש הרשאה להגדיר את סביבת העבודה. לחשבון שלך יש הרשאת צפייה בלבד.</p></section>':onboarding();
  root.innerHTML=renderSyncStatus()+(sharedWorkspaceModeActive?renderSharedWorkspaceSwitcher():'')+emptyView;return;
 }
 const t=TYPES[profile.type]||TYPES.other;
 const available=MODULES.filter(([k])=>active(k));
 if(currentModule!=='settings'&&!available.some(([k])=>k===currentModule))currentModule=available[0]?.[0]||'dashboard';
 const nav=available.map(([k,n])=>'<button type="button" class="business-tab '+(currentModule===k?'active':'')+'" data-biz-view="'+k+'">'+n+'</button>').join('');
 const editButton=sharedViewer()?'':'<button class="secondary" id="bizEditProfile">⚙ פרטי העסק</button>';
 root.innerHTML=renderSyncStatus()+'<div class="business-hero"><div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap"><div><span class="business-chip">Business Mode</span><h2>'+userContent(profile.name)+' · '+t.name+'</h2><p>'+t.desc+'. סביבת העסק שלך מופרדת מהמרחב האישי.</p>'+renderSharedWorkspaceSwitcher()+'</div>'+editButton+'</div></div><nav class="business-tabs" aria-label="ניווט עסקי">'+nav+'<button type="button" class="business-tab '+(currentModule==='settings'?'active':'')+'" data-biz-view="settings">⚙ הגדרות</button></nav><div class="business-page">'+(currentModule==='settings'?renderSettings():moduleSection(currentModule))+'</div>';
 if(currentModule==='settings'&&sharedWorkspaceModeActive)refreshTeamManagement();
}
async function initialize(){
 if(!initialized){initialized=true;read();}
 if(window.mtUser?.id&&window.mtSupabase&&!cloudReady){
  await hydrateCloud();
 }
 render();
}
window.renderBusinessMode=()=>{initialize().catch(error=>{console.error(error);render()})};
window.addEventListener('mt:user-ready',()=>{
 // Invalidate all in-flight accounting reads and switch the relational view to the new user.
 relationalLedgerLoadGeneration++;relationalAccountingState={status:'idle',userId:null,businessId:null,accounts:[],activeAccounts:[],accountByCode:{},journal:[],error:null};
 manualLedgerPumpActive=false;reversalLedgerPumpActive=false;legacyAccountingImportCloudAcknowledged=false;
 sharedWorkspaceSession=null;sharedWorkspaceApi=null;sharedWorkspaceUserId=null;sharedWorkspaceLoad=null;sharedWorkspaceModeActive=false;sharedWorkspaceError=null;sharedWorkspaceLegacySnapshot=null;teamRequestGeneration++;
 // Invalidate any in-flight load from the previous account before switching namespaces.
 cloudGeneration++;cloudLoading=null;cloudLoadingUser=null;cloudReady=false;cloudRevision=0;cloudConflict=false;
 // Always switch to the current account's own local namespace before cloud hydration.
 read();initialized=true;
 if(window.mtUser?.id&&window.mtSupabase){
  cloudReady=false;cloudRevision=0;
  hydrateCloud().then(()=>{if(initialized)render()});
 }else{
  cloudReady=false;cloudRevision=0;cloudConflict=false;cloudStatus='Local device storage';
  render();
 }
});
document.addEventListener('submit',async e=>{const f=e.target;
 if(f.id==='bizTeamInviteForm'){
  e.preventDefault();
  if(!sharedWorkspaceSession||!['owner','admin'].includes(sharedBusinessRole())){toast('אין לך הרשאה להזמין חברי צוות.');return}
  const values=Object.fromEntries(new FormData(f)),email=String(values.email||'').trim().toLowerCase(),role=String(values.role||'');
  const allowed=sharedBusinessRole()==='owner'?['admin','accountant','bookkeeper','viewer']:['accountant','bookkeeper','viewer'];
  if(!email||!allowed.includes(role)){toast('כתובת האימייל או התפקיד אינם תקינים.');return}
  const submit=f.querySelector('button[type="submit"]');if(submit)submit.disabled=true;
  try{
   const invitation=await sharedWorkspaceSession.createInvitation(email,role);
   const inviteUrl=window.MTBusinessSharedWorkspaces.createInvitationUrl(window.location.origin+window.location.pathname,invitation.token);
   const result=$('#bizTeamInviteResult');
   let emailSent=false,authorizationRequired=false;
   try{const delivery=await sendBusinessInvitationEmail(invitation.invitationId);emailSent=delivery.sent===true;authorizationRequired=delivery.authorizationRequired===true}catch(error){console.error('MONEYTRACE invitation email failed',error)}
   if(result)result.innerHTML='<div class="business-invite-created"><b>'+(emailSent?'ההזמנה נשלחה בדוא״ל':authorizationRequired?'נדרש אישור Google לשליחת ההזמנה':'ההזמנה נוצרה, אך הדוא״ל לא נשלח')+'</b><p>'+(emailSent?'שלחנו הודעת הזמנה אל '+esc(email)+'. ההודעה נשלחה מ־solotzvi@gmail.com. בקישור שבהודעה, התחברות עם אותה כתובת תצרף את החשבון אוטומטית לעסק.':authorizationRequired?'אשר/י ל־MONEYTRACE לשלוח הזמנות דרך solotzvi@gmail.com. לאחר החזרה לאפליקציה, הדוא״ל יישלח אוטומטית.':'אפשר לשלוח למוזמן את הקישור המאובטח למטה. אפשר לאשר את שליחת ההזמנות בכניסה ל־Google.')+'</p><input aria-label="קישור הזמנה" readonly value="'+esc(inviteUrl)+'" onclick="this.select()"><small>הקישור תקף עד '+teamDate(invitation.expiresAt)+' וניתן להשתמש בו פעם אחת בלבד.</small></div>';
   f.reset();await refreshTeamManagement();if(emailSent)toast('נשלחה הזמנה אל '+email);else if(!authorizationRequired)toast('ההזמנה נוצרה, אך שליחת הדוא״ל נכשלה.');
  }catch(error){toast(error.message||'לא ניתן ליצור הזמנה')}
  finally{if(submit)submit.disabled=false}
  return;
 }
 if(f.id==='bizTeamAcceptForm'){
  e.preventDefault();
  if(!sharedWorkspaceSession){toast('יש להתחבר ולפתוח סביבת עסק לפני קבלת הזמנה.');return}
  const token=String(new FormData(f).get('token')||'').trim();
  if(!window.MTBusinessSharedWorkspaces?.isValidId(token)){toast('קוד ההזמנה אינו תקין.');return}
  const submit=f.querySelector('button[type="submit"]');if(submit)submit.disabled=true;
  try{
   const businessId=await sharedWorkspaceSession.acceptInvitation(token);clearTeamInvitationTokenFromUrl();
   await sharedWorkspaceSession.refreshBusinesses();
   const selected=await sharedWorkspaceSession.selectBusiness(String(businessId));
   if(selected.status==='stale')throw new Error('החלפת סביבת העסק לא הושלמה. נסה לרענן.');
   const state=sharedWorkspaceSession.state;
   applySharedWorkspaceSnapshot(state.payload);cloudRevision=state.revision;cloudConflict=state.conflict;cloudReady=!state.conflict;cloudStatus=cloudConflict?'Conflict — unsynced local copy preserved':'Synced to company';
   currentModule='dashboard';f.reset();render();toast('הצטרפת בהצלחה לסביבת העסק.');
  }catch(error){toast(error.message||'לא ניתן לקבל את ההזמנה')}
  finally{if(submit)submit.disabled=false}
  return;
 }
if(sharedViewer()&&f.id!=='bizAsk'){if(f.id!=='bizTeamAcceptForm'){e.preventDefault();toast('לחשבון הזה יש הרשאת צפייה בלבד.');return}}if(f.id==='bizSharedCreateForm'){e.preventDefault();await submitSharedBusinessCreation(Object.fromEntries(new FormData(f)),f);return}if(f.id==='bizSetup'){e.preventDefault();const values=Object.fromEntries(new FormData(f));if(sharedWorkspaceModeActive&&sharedWorkspaceSession){await submitSharedBusinessCreation(values,f);return}const old=profile;profile=defaultProfile(values);if(old&&old.type===profile.type)profile.modules=old.modules;save();render();toast('סביבת העסק נשמרה');return}if(!profile)return;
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
document.addEventListener('input',e=>{if(e.target.id!=='bizDeleteNameConfirm')return;const name=sharedWorkspaceSession?.state?.activeBusiness?.name||'';const button=$('#bizDeleteBusinessConfirm');if(button)button.disabled=e.target.value.trim()!==name});
document.addEventListener('click',async e=>{
 if(e.target.closest('#bizDeleteBusiness')){const section=$('#bizDeleteConfirm');if(section){section.hidden=false;$('#bizDeleteNameConfirm')?.focus()}return}
 if(e.target.closest('#bizCancelDeleteBusiness')){const section=$('#bizDeleteConfirm');if(section)section.hidden=true;const input=$('#bizDeleteNameConfirm');if(input)input.value='';const button=$('#bizDeleteBusinessConfirm');if(button)button.disabled=true;return}
 if(e.target.closest('#bizDeleteBusinessConfirm')){
  const session=sharedWorkspaceSession,business=session?.state?.activeBusiness,input=$('#bizDeleteNameConfirm');
  if(!business||business.role!=='owner'||input?.value.trim()!==business.name){toast('יש להזין את שם העסק במדויק כדי לאשר.');return}
  if(!cloudReady||session.state.conflict){toast('יש להמתין לסנכרון העסק ולפתור כל בעיית סנכרון לפני המחיקה.');return}
  const button=$('#bizDeleteBusinessConfirm');if(button){button.disabled=true;button.textContent='מוחק…'}
  try{
   await session.deleteActiveBusiness();
   const state=session.state;sharedWorkspaceError=null;cloudReady=true;cloudConflict=state.conflict;cloudRevision=state.revision;cloudStatus=state.activeBusiness?'Synced to company':'No business selected';
   relationalLedgerLoadGeneration++;relationalAccountingState={status:'idle',userId:window.mtUser?.id,businessId:null,accounts:[],activeAccounts:[],accountByCode:{},journal:[],error:null};
   if(state.activeBusiness){applySharedWorkspaceSnapshot(state.conflict?(state.pendingSnapshot||state.payload):state.payload);currentModule=active('settings')?'settings':'dashboard';}
   else{profile=null;data=blank();currentModule='dashboard'}
   render();toast('העסק נמחק לצמיתות וכל הגישה אליו בענן בוטלה.');
  }catch(error){
   if(!session?.state?.activeBusiness){profile=null;data=blank();cloudReady=false;sharedWorkspaceError='יש לרענן כדי לטעון מחדש את סביבת העסק.';render();}
   else{toast(error.message||'לא ניתן למחוק את העסק. הנתונים נשארו ללא שינוי.');if(button){button.disabled=false;button.textContent='כן, למחוק את העסק'}}
  }
  return;
 }

 if(e.target.closest('#bizTeamRefresh')){refreshTeamManagement();return}
 const sendInviteButton=e.target.closest('[data-biz-send-invite]');
 if(sendInviteButton){
  if(!sharedWorkspaceSession||!['owner','admin'].includes(sharedBusinessRole())){toast('אין לך הרשאה לשלוח הזמנות.');return}
  sendInviteButton.disabled=true;
  try{const delivery=await sendBusinessInvitationEmail(sendInviteButton.dataset.bizSendInvite);if(delivery.sent)toast('נשלח דוא״ל הזמנה מ־solotzvi@gmail.com.')}catch(error){toast(invitationEmailErrorMessage(error))}finally{sendInviteButton.disabled=false}
  return;
 }
 const revokeButton=e.target.closest('[data-biz-revoke-invite]');
 if(revokeButton){
  if(!sharedWorkspaceSession||!['owner','admin'].includes(sharedBusinessRole())){toast('אין לך הרשאה לבטל הזמנות.');return}
  if(!confirm('לבטל את ההזמנה הזו?'))return;
  revokeButton.disabled=true;
  sharedWorkspaceSession.revokeInvitation(revokeButton.dataset.bizRevokeInvite).then(()=>{toast('ההזמנה בוטלה.');refreshTeamManagement()}).catch(error=>{revokeButton.disabled=false;toast(error.message||'לא ניתן לבטל את ההזמנה')});
  return;
 }
 const removeMemberButton=e.target.closest('[data-biz-remove-member]');
 if(removeMemberButton){
  if(!sharedWorkspaceSession||!['owner','admin'].includes(sharedBusinessRole())){toast('אין לך הרשאה להסיר חברי צוות.');return}
  const email=removeMemberButton.dataset.bizMemberEmail||'חבר הצוות';
  if(!confirm('להסיר את '+email+' מהעסק? הגישה שלו לסביבת העסק תבוטל מיד.'))return;
  removeMemberButton.disabled=true;
  try{await sharedWorkspaceSession.removeMember(removeMemberButton.dataset.bizRemoveMember);toast('חבר הצוות הוסר מהעסק.');refreshTeamManagement()}catch(error){removeMemberButton.disabled=false;toast(error.message||'לא ניתן להסיר את חבר הצוות')}
  return;
 }
 if(e.target.closest('#bizCreateWorkspace')){createSharedBusiness();return}if(e.target.closest('#bizCancelCreateWorkspace')){$('#bizSharedBusinessDialog')?.remove();return}
 if(sharedViewer()&&e.target.closest('#bizStartLegacyImport,#bizRetryLegacyImport,#bizFinalizeLegacyImport,#bizRetryLedger,#bizRefreshLedger,#bizRetryAccountingQueue,#bizKeepLocalVersion')){toast('לחשבון הזה יש הרשאת צפייה בלבד.');return}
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
document.addEventListener('change',e=>{const memberRoleSelect=e.target.closest('[data-biz-member-role]');if(memberRoleSelect){if(!sharedWorkspaceSession||!['owner','admin'].includes(sharedBusinessRole())){toast('אין לך הרשאה לשנות תפקידים.');refreshTeamManagement();return}memberRoleSelect.disabled=true;sharedWorkspaceSession.setMemberRole(memberRoleSelect.dataset.bizMemberRole,memberRoleSelect.value).then(()=>{toast('התפקיד עודכן.');refreshTeamManagement()}).catch(error=>{toast(error.message||'לא ניתן לעדכן את התפקיד');refreshTeamManagement()});return}const workspaceSelect=e.target.closest('#bizWorkspaceSelect');if(workspaceSelect){switchSharedBusiness(workspaceSelect.value);return}const cb=e.target.closest('[data-biz-module]');if(!cb||!profile)return;if(sharedViewer()){render();return}const k=cb.dataset.bizModule;profile.modules=profile.modules||[];profile.modules=cb.checked?[...new Set([...profile.modules,k])]:profile.modules.filter(x=>x!==k);save();render()});
document.addEventListener('click',e=>{if(!profile)return;const historyBtn=e.target.closest('[data-biz-customer-history]');if(historyBtn){const panel=$('#bizCustomerHistory-'+historyBtn.dataset.bizCustomerHistory);if(panel){panel.classList.toggle('hidden');historyBtn.textContent=panel.classList.contains('hidden')?'היסטוריית תשלומים':'הסתרת היסטוריה'}return;}const tab=e.target.closest('[data-biz-view]');if(tab){if(tab.dataset.bizAction==='new-entry'){currentModule='dashboard';render();setTimeout(()=>$('#bizEntry')?.scrollIntoView({behavior:'smooth',block:'center'}),50);return;}currentModule=tab.dataset.bizView;render();return;}if(sharedViewer()&&!e.target.closest('#bizDownloadConflict,#bizAccountingExport,#bizExport')){toast('לחשבון הזה יש הרשאת צפייה בלבד.');return}const reverse=e.target.closest('[data-biz-reverse]');if(reverse){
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
