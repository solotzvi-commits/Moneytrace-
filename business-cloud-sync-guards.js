/* Testable account-scoped guards for Business Mode cloud persistence. */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.MTBusinessCloudSyncGuards=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
 'use strict';
 function pendingKey(userId){
  return 'moneytrace_business_pending_sync_v1_user_'+(userId||'local');
 }
 function sameAccount(operation,active){
  return !!operation&&!!active&&!!operation.userId&&operation.userId===active.userId;
 }
 function isCurrent(operation,active){
  return sameAccount(operation,active)&&operation.generation===active.generation;
 }
 function parsePending(raw){
  if(!raw)return null;
  try{
   const parsed=JSON.parse(raw);
   if(parsed?.version===1&&parsed.snapshot&&typeof parsed.snapshot==='object')return parsed;
   if(parsed&&typeof parsed==='object'&&('profile'in parsed||'data'in parsed))return{version:0,baseRevision:null,snapshot:parsed};
  }catch{}
  return null;
 }
 function createPending(snapshot,baseRevision){return{version:1,baseRevision:baseRevision!==null&&baseRevision!==undefined&&Number.isInteger(Number(baseRevision))?Number(baseRevision):null,snapshot:JSON.parse(JSON.stringify(snapshot))}}
 function pendingMatches(pending,snapshot){return !!pending&&JSON.stringify(pending.snapshot)===JSON.stringify(snapshot)}
 function canRetryPending(pending,remoteRevision){return !!pending&&pending.baseRevision!==null&&Number(pending.baseRevision)===Number(remoteRevision)}
 return Object.freeze({pendingKey,sameAccount,isCurrent,parsePending,createPending,pendingMatches,canRetryPending});
});
