/* Account-scoped, conflict-aware sync for personal transactions. */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.MoneytraceTransactionSync=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
 'use strict';
 const FIELDS=['description','category','date','type','amount'];
 const SELECT='id,description,category,date,type,amount';
 const normalize=row=>row?{id:String(row.id),description:String(row.description??''),category:String(row.category||'אחר'),date:String(row.date||''),type:String(row.type||''),amount:Number(row.amount)}:null;
 const same=(a,b)=>{
  if(a==null||b==null)return a===b;
  const x=normalize(a),y=normalize(b);
  return x.id===y.id&&FIELDS.every(key=>x[key]===y[key]);
 };

 function create({client,userId,storage}){
  if(!client||!userId||!storage)throw new Error('A client, user ID, and storage are required.');
  const pendingKey=`moneytrace_transaction_sync_pending_v1_user_${userId}`;
  let base=new Map(),pending=readPending(),latestLocal=new Map(),running=null;

  function readPending(){
   try{
    const parsed=JSON.parse(storage.getItem(pendingKey)||'{}');
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return{};
    const clean={};
    for(const [id,op] of Object.entries(parsed)){
     if(!op||!['upsert','delete'].includes(op.kind))continue;
     clean[id]={kind:op.kind,row:normalize(op.row),base:normalize(op.base)};
     if(op.conflict)clean[id].conflict={remote:normalize(op.conflict.remote)};
    }
    return clean;
   }catch{return{}}
  }
  function persist(){storage.setItem(pendingKey,JSON.stringify(pending))}
  function rowsMap(rows){return new Map((rows||[]).map(normalize).filter(Boolean).map(row=>[row.id,row]))}
  function mergedRows(){
   const result=new Map(base);
   for(const [id,op] of Object.entries(pending)){
    if(op.kind==='delete')result.delete(id);
    else result.set(id,op.row);
   }
   return [...result.values()];
  }
  function rebasePendingForId(id){
   const desired=latestLocal.get(id)||null,remote=base.get(id)||null;
   if(same(desired,remote))delete pending[id];
   else if(desired)pending[id]={kind:'upsert',row:desired,base:remote};
   else if(remote)pending[id]={kind:'delete',row:null,base:remote};
   else delete pending[id];
   persist();
  }
  function initialize(remoteRows){
   base=rowsMap(remoteRows);
   for(const [id,op] of Object.entries(pending)){
    const remote=base.get(id)||null;
    if((op.kind==='delete'&&!remote)||(op.kind==='upsert'&&same(remote,op.row))){delete pending[id];continue}
    if(op.conflict)op.conflict.remote=remote;
   }
   persist();
   const merged=mergedRows();latestLocal=rowsMap(merged);return merged;
  }
  function captureChanges(localRows){
   const local=rowsMap(localRows);
   latestLocal=local;
   for(const [id,row] of local){
    const op=pending[id],old=base.get(id)||null;
    if(op){
     if(op.kind==='upsert')op.row=row;
     else if(op.base===null)pending[id]={kind:'upsert',row,base:null};
     else pending[id]={...op,kind:'upsert',row};
     continue;
    }
    if(!same(row,old))pending[id]={kind:'upsert',row,base:old};
   }
   for(const [id,old] of base){
    if(local.has(id))continue;
    const op=pending[id];
    if(op){
     if(op.conflict)pending[id]={...op,kind:'delete',row:null};
     else if(op.base===null)delete pending[id];
     else pending[id]={...op,kind:'delete',row:null};
    }else pending[id]={kind:'delete',row:null,base:old};
   }
   for(const [id,op] of Object.entries(pending)){
    if(local.has(id)||base.has(id))continue;
    if(op.kind==='upsert'&&!op.conflict)delete pending[id];
   }
   persist();
  }
  async function fetchRemote(){
   const {data,error}=await client.from('transactions').select(SELECT).eq('user_id',userId);
   if(error)throw error;
   return rowsMap(data||[]);
  }
  function markConflicts(remote){
   base=remote;
   for(const [id,op] of Object.entries(pending)){
    const current=base.get(id)||null;
    if((op.kind==='delete'&&!current)||(op.kind==='upsert'&&same(current,op.row))){delete pending[id];continue}
    if(op.conflict){op.conflict.remote=current;continue}
    if(!same(current,op.base))op.conflict={remote:current};
   }
   persist();
  }
  function addExpectedFilters(query,row){
   let result=query;
   for(const field of FIELDS)result=row[field]===null?result.is(field,null):result.eq(field,row[field]);
   return result;
  }
  async function saveOperation(id,op){
   const payload={...op.row,user_id:userId};
   if(op.base===null){
    const result=await client.from('transactions').insert(payload).select('id').maybeSingle();
    return result;
   }
   let query=client.from('transactions');
   if(op.kind==='delete')query=query.delete();
   else query=query.update(payload);
   query=query.eq('user_id',userId).eq('id',id);
   query=addExpectedFilters(query,op.base);
   return query.select('id').maybeSingle();
  }
  async function sync(){
   if(running)return running;
   running=(async()=>{
    markConflicts(await fetchRemote());
    const attempted=new Map();
    while(true){
     const next=Object.entries(pending).find(([id,op])=>op&&!op.conflict&&attempted.get(id)!==JSON.stringify(op));
     if(!next)break;
     const [id,liveOp]=next;
     const op={kind:liveOp.kind,row:normalize(liveOp.row),base:normalize(liveOp.base)};
     attempted.set(id,JSON.stringify(liveOp));
     const current=base.get(id)||null;
     if((op.kind==='delete'&&!current)||(op.kind==='upsert'&&same(current,op.row))){delete pending[id];persist();continue}
     if(!same(current,op.base)){
      op.conflict={remote:current};persist();continue;
     }
     const result=await saveOperation(id,op);
     if(result.error){
      if(op.kind==='upsert'&&op.base===null&&result.error.code==='23505'){
       markConflicts(await fetchRemote());
       continue;
      }
      throw result.error;
     }
     if(result.data){
      if(op.kind==='delete')base.delete(id);
      else base.set(id,op.row);
      rebasePendingForId(id);
     }else{
      markConflicts(await fetchRemote());
     }
    }
    return{transactions:mergedRows(),conflicts:getConflicts(),hasPending:Object.keys(pending).length>0};
   })();
   try{return await running}finally{running=null}
  }
  function getConflicts(){
   return Object.entries(pending).filter(([,op])=>!!op.conflict).map(([id,op])=>({id,kind:op.kind,row:op.row,base:op.base,remote:op.conflict.remote}));
  }
  function resolveConflict(id,choice){
   const op=pending[id];if(!op?.conflict)throw new Error('Transaction conflict is no longer available.');
   const remote=normalize(op.conflict.remote);
   if(choice==='cloud'){
    delete pending[id];
    if(remote)base.set(id,remote);else base.delete(id);
   }else if(choice==='local'){
    op.base=remote;delete op.conflict;
   }else throw new Error('Choose the local or cloud transaction.');
   latestLocal=rowsMap(mergedRows());
   persist();
   return{transactions:mergedRows(),conflicts:getConflicts(),hasPending:Object.keys(pending).length>0};
  }
  function getPendingOperations(){return Object.fromEntries(Object.entries(pending).map(([id,op])=>[id,{kind:op.kind,row:normalize(op.row),base:normalize(op.base),conflict:op.conflict?{remote:normalize(op.conflict.remote)}:undefined}]));}
  return Object.freeze({initialize,captureChanges,sync,getConflicts,resolveConflict,getTransactions:mergedRows,hasPending:id=>id===undefined?Object.keys(pending).length>0:!!pending[String(id)],getPendingOperations});
 }
 return Object.freeze({create,normalize,same});
});
