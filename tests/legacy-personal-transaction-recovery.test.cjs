const assert=require('node:assert/strict');
const test=require('node:test');
const Recovery=require('../legacy-personal-transaction-recovery.js');
const Backup=require('../backup-restore.js');
const Sync=require('../personal-transaction-sync.js');

class MemoryStorage{
 constructor(){this.values=new Map()}
 getItem(key){return this.values.has(key)?this.values.get(key):null}
 setItem(key,value){this.values.set(key,String(value))}
 removeItem(key){this.values.delete(key)}
}
const row=(id,description,amount=10,overrides={})=>({id,description,category:'Food',date:'2026-12-01',type:'expense',amount,...overrides});
const fixture=()=>{
 const storage=new MemoryStorage(),legacy=[row('old-1','Groceries',30),row('old-2','Salary',100,{type:'income'})];
 const raw=JSON.stringify(legacy);storage.setItem(Recovery.LEGACY_KEY,raw);
 return{storage,legacy,raw,userId:'account-a'};
};

test('signed-in recovery preview validates legacy rows without changing the original local key',()=>{
 const{storage,legacy,raw,userId}=fixture();
 const preview=Recovery.inspect({storage,userId,validateTransactions:Backup.validateTransactions});
 assert.equal(preview.status,'ready');assert.deepEqual(preview.rows,legacy);assert.equal(preview.sourceRaw,raw);
 assert.equal(storage.getItem(Recovery.LEGACY_KEY),raw);
 assert.equal(storage.getItem(Recovery.markerKey(userId)),null);
 assert.throws(()=>Recovery.inspect({storage,userId:'',validateTransactions:Backup.validateTransactions}),/Signed-in storage/);
});

test('failed cloud import leaves legacy source untouched and can be retried explicitly',async()=>{
 const{storage,legacy,raw,userId}=fixture();
 await assert.rejects(Recovery.importIntoAccount({storage,userId,legacyRows:legacy,currentRows:[],validateTransactions:Backup.validateTransactions,saveAndSync:async()=>{throw new Error('upload failed')}}),/upload failed/);
 assert.equal(storage.getItem(Recovery.LEGACY_KEY),raw);
 assert.equal(JSON.parse(storage.getItem(Recovery.markerKey(userId))).status,'pending');
 assert.equal(Recovery.inspect({storage,userId,validateTransactions:Backup.validateTransactions}).status,'ready');
 const result=await Recovery.importIntoAccount({storage,userId,legacyRows:legacy,currentRows:[],validateTransactions:Backup.validateTransactions,saveAndSync:async(merged,imported)=>{
  assert.equal(merged.length,2);assert.equal(imported.length,2);
 }});
 assert.equal(result.status,'imported');assert.equal(result.importedCount,2);
 assert.equal(storage.getItem(Recovery.LEGACY_KEY),raw);
 assert.ok(JSON.parse(storage.getItem(Recovery.markerKey(userId))).completedAt);
});

test('malformed legacy data is previewed as invalid and is not modified',()=>{
 const storage=new MemoryStorage(),raw='[{"id":';storage.setItem(Recovery.LEGACY_KEY,raw);
 const preview=Recovery.inspect({storage,userId:'account-a',validateTransactions:Backup.validateTransactions});
 assert.equal(preview.status,'invalid');assert.ok(preview.error);
 assert.equal(storage.getItem(Recovery.LEGACY_KEY),raw);
});

test('import refuses to proceed if the legacy snapshot changed after preview',async()=>{
 const{storage,legacy,raw,userId}=fixture(),preview=Recovery.inspect({storage,userId,validateTransactions:Backup.validateTransactions});
 storage.setItem(Recovery.LEGACY_KEY,JSON.stringify([row('newer','Added in another tab')]));
 let called=false;
 await assert.rejects(Recovery.importIntoAccount({storage,userId,legacyRows:legacy,sourceRaw:preview.sourceRaw,currentRows:[],validateTransactions:Backup.validateTransactions,saveAndSync:async()=>{called=true}}),/changed after preview/);
 assert.equal(called,false);assert.notEqual(storage.getItem(Recovery.LEGACY_KEY),raw);
});

test('legacy ID conflicts are imported under a separate stable ID without replacing account data',()=>{
 const current=[row('same-id','Signed-in account value',50)],legacy=[row('same-id','Device-only value',20)];
 const first=Recovery.merge(current,legacy,'account-a'),second=Recovery.merge(current,legacy,'account-a');
 assert.equal(first.transactions.length,2);assert.equal(first.transactions[0].description,'Signed-in account value');
 assert.notEqual(first.imported[0].id,'same-id');assert.equal(first.imported[0].id,second.imported[0].id);
});

test('legacy recovery does not undo a signed-in user’s pending deletion',()=>{
 const legacy=[row('deleted-id','Old transaction')];
 const result=Recovery.merge([],legacy,'account-a',{'deleted-id':{kind:'delete',row:null}});
 assert.deepEqual(result.transactions,[]);
 assert.deepEqual(result.imported,[]);
 assert.deepEqual(result.preservedDeletes,['deleted-id']);
});

test('a retry after a deletion sync acknowledgement still preserves its tombstone',async()=>{
 const{storage,legacy,raw,userId}=fixture();
 await assert.rejects(Recovery.importIntoAccount({storage,userId,legacyRows:legacy,currentRows:[],pendingOperations:{'old-1':{kind:'delete'}},validateTransactions:Backup.validateTransactions,saveAndSync:async(merged,imported,preservedDeletes)=>{
  assert.ok(preservedDeletes.includes('old-1'));assert.ok(!merged.some(item=>item.id==='old-1'));throw new Error('simulated interruption after delete acknowledgement');
 }}),/simulated interruption/);
 const result=await Recovery.importIntoAccount({storage,userId,legacyRows:legacy,currentRows:[],pendingOperations:{},validateTransactions:Backup.validateTransactions,saveAndSync:async(merged,imported,preservedDeletes)=>{
  assert.ok(preservedDeletes.includes('old-1'));assert.ok(!merged.some(item=>item.id==='old-1'));
 }});
 assert.equal(result.status,'imported');assert.equal(result.preservedDeleteCount,1);
 assert.equal(storage.getItem(Recovery.LEGACY_KEY),raw);
});

test('startup captures a legacy-matching delete before initialize acknowledges it, and reload retry never restores it',async()=>{
 const storage=new MemoryStorage(),deleted=row('gone-before-startup','Previously deleted',40),kept=row('still-local','Still local',18);
 const legacy=[deleted,kept],raw=JSON.stringify(legacy),userId='account-delete-recovery';
 storage.setItem(Recovery.LEGACY_KEY,raw);
 storage.setItem(`moneytrace_transaction_sync_pending_v1_user_${userId}`,JSON.stringify({
  [deleted.id]:{kind:'delete',row:null,base:deleted}
 }));

 // Startup must snapshot the matching tombstone before initialize([]) clears it.
 const captured=Recovery.preservePendingDeletions({storage,userId,validateTransactions:Backup.validateTransactions});
 assert.deepEqual(captured.newlyPreservedIds,[deleted.id]);
 const sync=Sync.create({client:{},userId,storage});
 let transactions=sync.initialize([]); // cloud row is already absent; deletion is acknowledged
 assert.equal(sync.hasPending(deleted.id),false);
 assert.equal(transactions.some(item=>item.id===deleted.id),false);
 const preview=Recovery.inspect({storage,userId,validateTransactions:Backup.validateTransactions});
 assert.ok(preview.preservedDeleteIds.includes(deleted.id));

 await assert.rejects(Recovery.importIntoAccount({storage,userId,legacyRows:preview.rows,sourceRaw:preview.sourceRaw,currentRows:transactions,pendingOperations:sync.getPendingOperations(),validateTransactions:Backup.validateTransactions,saveAndSync:async(merged)=>{
  assert.equal(merged.some(item=>item.id===deleted.id),false);
  assert.equal(merged.some(item=>item.id===kept.id),true);
  throw new Error('simulated failed recovery upload');
 }}),/simulated failed recovery upload/);
 assert.equal(storage.getItem(Recovery.LEGACY_KEY),raw);
 assert.equal(JSON.parse(storage.getItem(Recovery.markerKey(userId))).status,'pending');

 // Reload: no sync tombstone remains, so the durable recovery tombstone must do the work.
 const afterReload=Recovery.preservePendingDeletions({storage,userId,validateTransactions:Backup.validateTransactions});
 assert.ok(afterReload.preservedDeleteIds.includes(deleted.id));
 const reloadedSync=Sync.create({client:{},userId,storage});
 transactions=reloadedSync.initialize([]);
 assert.equal(transactions.some(item=>item.id===deleted.id),false);
 const retryPreview=Recovery.inspect({storage,userId,validateTransactions:Backup.validateTransactions});
 const result=await Recovery.importIntoAccount({storage,userId,legacyRows:retryPreview.rows,sourceRaw:retryPreview.sourceRaw,currentRows:transactions,pendingOperations:reloadedSync.getPendingOperations(),validateTransactions:Backup.validateTransactions,saveAndSync:async(merged)=>{
  assert.equal(merged.some(item=>item.id===deleted.id),false);
  assert.equal(merged.some(item=>item.id===kept.id),true);
 }});
 assert.equal(result.status,'imported');
 assert.equal(result.transactions.some(item=>item.id===deleted.id),false);
 assert.equal(storage.getItem(Recovery.LEGACY_KEY),raw);
 assert.equal(JSON.parse(storage.getItem(Recovery.markerKey(userId))).status,'completed');
});

test('recovery merges around an existing signed-in pending edit and leaves both pending on failed upload',async()=>{
 const{storage,legacy,raw,userId}=fixture();
 const remote=row('pending-1','Cloud original',12),edited=row('pending-1','Unsynced local edit',15);
 storage.setItem(`moneytrace_transaction_sync_pending_v1_user_${userId}`,JSON.stringify({
  'pending-1':{kind:'upsert',row:edited,base:remote}
 }));
 const sync=Sync.create({client:{},userId,storage});
 const pendingRows=sync.initialize([remote]);
 assert.equal(pendingRows.find(item=>item.id==='pending-1').description,'Unsynced local edit');
 await assert.rejects(Recovery.importIntoAccount({storage,userId,legacyRows:legacy,currentRows:pendingRows,pendingOperations:sync.getPendingOperations(),validateTransactions:Backup.validateTransactions,saveAndSync:async(merged)=>{
  sync.captureChanges(merged);
  const pending=JSON.parse(storage.getItem(`moneytrace_transaction_sync_pending_v1_user_${userId}`));
  assert.equal(pending['pending-1'].row.description,'Unsynced local edit');
  assert.ok(pending['old-1']);assert.ok(pending['old-2']);
  throw new Error('cloud unavailable');
 }}),/cloud unavailable/);
 assert.equal(sync.getTransactions().find(item=>item.id==='pending-1').description,'Unsynced local edit');
 assert.ok(sync.getTransactions().some(item=>item.id==='old-1'));
 assert.equal(storage.getItem(Recovery.LEGACY_KEY),raw);
 assert.equal(JSON.parse(storage.getItem(Recovery.markerKey(userId))).status,'pending');
});

test('one user’s completed recovery marker does not hide the legacy preview from another account',()=>{
 const{storage,userId}=fixture();storage.setItem(Recovery.markerKey(userId),JSON.stringify({version:1,status:'completed',preservedDeleteIds:[]}));
 assert.equal(Recovery.inspect({storage,userId,validateTransactions:Backup.validateTransactions}).status,'already-imported');
 assert.equal(Recovery.inspect({storage,userId:'account-b',validateTransactions:Backup.validateTransactions}).status,'ready');
});

test('the recovery module is loaded and offered only from the authenticated cloud-load path',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 const app=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');
 const worker=fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8');
 assert.ok(html.indexOf('legacy-personal-transaction-recovery.js')<html.indexOf('app.js'));
 assert.match(app,/if\(!window\.mtCloudSyncEnabled\|\|window\.mtUser\?\.id!==user\.id\|\|generation!==cloudLoadGeneration\)/);
 assert.match(app,/showLegacyTransactionRecovery\(user,generation\)/);
 assert.ok(app.indexOf('preservePendingDeletions({storage:localStorage')<app.indexOf('transactions=transactionSync.initialize(remote||[])'));
 assert.match(worker,/\.\/legacy-personal-transaction-recovery\.js/);
});
