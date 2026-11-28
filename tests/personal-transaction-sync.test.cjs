const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../personal-transaction-sync.js');

class MemoryStorage{
 constructor(){this.values=new Map()}
 getItem(key){return this.values.has(key)?this.values.get(key):null}
 setItem(key,value){this.values.set(key,String(value))}
}

class FakeSupabase{
 constructor(rows=[]){this.rows=new Map(rows.map(row=>[row.id,{...row,user_id:'user-a'}]));this.failNext={};this.blockNext={}}
 from(){
  const db=this;
  const query={action:'select',filters:[],payload:null,one:false};
  query.select=()=>{if(query.action==='select')query.action='select';return query};
  query.insert=payload=>{query.action='insert';query.payload=payload;return query};
  query.update=payload=>{query.action='update';query.payload=payload;return query};
  query.delete=()=>{query.action='delete';return query};
  query.eq=(key,value)=>{query.filters.push([key,value]);return query};
  query.is=(key,value)=>{query.filters.push([key,value]);return query};
  query.maybeSingle=()=>{query.one=true;return Promise.resolve(query.run())};
  query.run=async()=>{
   const action=query.action;
   if(db.blockNext[action]){const block=db.blockNext[action];db.blockNext[action]=null;block.started();await block.gate}
   if(db.failNext[action]){const error=db.failNext[action];db.failNext[action]=null;return{data:null,error:{message:'temporary network error',code:error==='duplicate'?'23505':'NETWORK'}}}
   if(action==='insert'){
    if(db.rows.has(query.payload.id))return{data:null,error:{message:'duplicate key',code:'23505'}};
    const row={...query.payload};db.rows.set(row.id,row);return{data:query.one?{id:row.id}:[{id:row.id}],error:null};
   }
   const matches=[...db.rows.values()].filter(row=>query.filters.every(([key,value])=>row[key]===value));
   if(action==='select')return{data:query.one?(matches[0]||null):matches.map(row=>({...row})),error:null};
   if(action==='update'){
    for(const row of matches)Object.assign(row,query.payload);
    return{data:query.one?(matches[0]?{id:matches[0].id}:null):matches.map(row=>({id:row.id})),error:null};
   }
   if(action==='delete'){
    for(const row of matches)db.rows.delete(row.id);
    return{data:query.one?(matches[0]?{id:matches[0].id}:null):matches.map(row=>({id:row.id})),error:null};
   }
   throw new Error(`Unexpected action ${action}`);
  };
  query.then=(resolve,reject)=>Promise.resolve().then(query.run).then(resolve,reject);
  return query;
 }
}

const row=(id,description,amount=12)=>({id,description,category:'אוכל',date:'2026-11-28',type:'expense',amount});
const setup=rows=>{
 const client=new FakeSupabase(rows),storage=new MemoryStorage();
 const sync=create({client,userId:'user-a',storage});
 const transactions=sync.initialize(rows);
 return{client,storage,sync,transactions};
};

test('failed transaction uploads remain queued locally and retry safely',async()=>{
 const {client,storage,sync}=setup([]),local=[row('new-1','Market')];
 sync.captureChanges(local);client.failNext.insert='once';
 await assert.rejects(sync.sync(),{message:'temporary network error'});
 assert.deepEqual(sync.getTransactions(),local);
 const pending=JSON.parse(storage.getItem('moneytrace_transaction_sync_pending_v1_user_user-a'));
 assert.equal(pending['new-1'].kind,'upsert');
 const retried=await sync.sync();
 assert.deepEqual([...client.rows.values()].map(({user_id,...value})=>value),local);
 assert.equal(retried.hasPending,false);
});

test('polling preserves a pending local edit and merges unrelated cloud rows',async()=>{
 const original=row('edit-1','Old name',10),{client,sync}=setup([original]);
 const local=row('edit-1','Edited locally',14);
 sync.captureChanges([local]);client.failNext.update='once';
 await assert.rejects(sync.sync(),{message:'temporary network error'});
 const other=row('cloud-2','Added on another device',7);client.rows.set(other.id,{...other,user_id:'user-a'});
 client.failNext.update='once';
 await assert.rejects(sync.sync(),{message:'temporary network error'});
 assert.deepEqual(sync.getTransactions().sort((a,b)=>a.id.localeCompare(b.id)),[local,other].sort((a,b)=>a.id.localeCompare(b.id)));
 const polled=await sync.sync();
 assert.equal(client.rows.get('edit-1').description,'Edited locally');
 assert.deepEqual(polled.transactions.sort((a,b)=>a.id.localeCompare(b.id)),[local,other].sort((a,b)=>a.id.localeCompare(b.id)));
});

test('failed deletes keep a tombstone through polling and retry',async()=>{
 const existing=row('delete-1','Remove me'),{client,storage,sync}=setup([existing]);
 sync.captureChanges([]);client.failNext.delete='once';
 await assert.rejects(sync.sync(),{message:'temporary network error'});
 assert.deepEqual(sync.getTransactions(),[]);
 const pending=JSON.parse(storage.getItem('moneytrace_transaction_sync_pending_v1_user_user-a'));
 assert.equal(pending['delete-1'].kind,'delete');
 assert.equal(client.rows.has('delete-1'),true);
 await sync.sync();
 assert.equal(client.rows.has('delete-1'),false);
 assert.deepEqual(sync.getTransactions(),[]);
 assert.equal(sync.hasPending(),false);
});

test('an edit made during an upload stays queued and is sent after the in-flight write',async()=>{
 const original=row('racing-edit','Original',10),{client,sync}=setup([original]);
 sync.captureChanges([row('racing-edit','First edit',11)]);
 let release;const gate=new Promise(resolve=>{release=resolve});let started;
 const requestStarted=new Promise(resolve=>{started=resolve});
 client.blockNext.update={gate,started};
 const upload=sync.sync();await requestStarted;
 sync.captureChanges([row('racing-edit','Second edit',12)]);
 release();
 const result=await upload;
 assert.equal(client.rows.get('racing-edit').description,'Second edit');
 assert.equal(result.hasPending,false);
});

test('concurrent cloud edits create a conflict and can be resolved either way',async()=>{
 const original=row('conflict-1','Original',10),{client,sync}=setup([original]);
 const local=row('conflict-1','Local edit',11);sync.captureChanges([local]);
 const remote={...original,description:'Cloud edit',user_id:'user-a'};client.rows.set(remote.id,remote);
 const result=await sync.sync();
 assert.equal(result.conflicts.length,1);
 assert.equal(result.transactions[0].description,'Local edit');
 assert.equal(client.rows.get(remote.id).description,'Cloud edit');
 const cloud=sync.resolveConflict(remote.id,'cloud');
 assert.equal(cloud.transactions[0].description,'Cloud edit');
 assert.equal(cloud.hasPending,false);

 sync.captureChanges([row('conflict-1','Another local edit',15)]);
 client.rows.set(remote.id,{...client.rows.get(remote.id),description:'Newer cloud edit'});
 await sync.sync();
 const localChoice=sync.resolveConflict(remote.id,'local');
 assert.equal(localChoice.transactions[0].description,'Another local edit');
 const saved=await sync.sync();
 assert.equal(client.rows.get(remote.id).description,'Another local edit');
 assert.equal(saved.conflicts.length,0);
});

test('delete conflicts preserve the cloud row until explicitly resolved',async()=>{
 const original=row('delete-conflict','Keep or remove',10),{client,sync}=setup([original]);
 sync.captureChanges([]);
 client.rows.set(original.id,{...original,description:'Edited elsewhere',user_id:'user-a'});
 const result=await sync.sync();
 assert.equal(result.conflicts[0].kind,'delete');
 assert.deepEqual(result.transactions,[]);
 assert.equal(client.rows.has(original.id),true);
 const useCloud=sync.resolveConflict(original.id,'cloud');
 assert.equal(useCloud.transactions[0].description,'Edited elsewhere');
});
