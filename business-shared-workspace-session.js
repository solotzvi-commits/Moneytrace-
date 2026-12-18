/* MONEYTRACE business-scoped workspace session.
   Local caches are keyed by business ID; the server remains authoritative.
   Legacy user-scoped data is copied only through the owner-only migration path. */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.MTBusinessWorkspaceSession=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
 'use strict';
 const clone=value=>JSON.parse(JSON.stringify(value));
 const emptySnapshot=()=>({profile:null,data:{}});
 const safeParse=value=>{try{return value?JSON.parse(value):null}catch{return null}};
 const writerRoles=new Set(['owner','admin','accountant','bookkeeper']);

 function create(options={}){
  const api=options.api,storage=options.storage,userId=String(options.userId||'');
  if(!api||!storage||!userId)throw new TypeError('An API, storage provider and signed-in user ID are required.');
  const blank=typeof options.blankSnapshot==='function'?options.blankSnapshot:emptySnapshot;
  const selectedKey='moneytrace_business_selected_v1_user_'+userId;
  const legacyResolvedKey='moneytrace_business_legacy_handoff_v1_user_'+userId;
  const cacheKey=id=>'moneytrace_business_snapshot_v2_business_'+id;
  const pendingKey=id=>'moneytrace_business_pending_v2_business_'+id;
  const state={businesses:[],activeBusinessId:null,activeBusiness:null,payload:null,revision:0,conflict:false,pendingSnapshot:null,initialized:false,legacyBusinessId:null};
  let queue=Promise.resolve(),selectionGeneration=0,legacySnapshotForBridge=null;

  function persistSnapshot(id,snapshot){storage.setItem(cacheKey(id),JSON.stringify(snapshot))}
  function markLegacyHandoffResolved(id){
   if(id===state.legacyBusinessId)storage.setItem(legacyResolvedKey,'1');
  }
  function readSnapshot(id){return safeParse(storage.getItem(cacheKey(id)))}
  function readPending(id){return safeParse(storage.getItem(pendingKey(id)))}
  function persistPending(id,snapshot,baseRevision){
   const pending={version:1,baseRevision,snapshot:clone(snapshot)};
   storage.setItem(pendingKey(id),JSON.stringify(pending));
   return pending;
  }
  function normalizedSnapshot(snapshot){
   const base=blank()||{};
   return {profile:snapshot?.profile||null,data:{...(base.data||{}),...(snapshot?.data||{})}};
  }
  function sameSnapshot(left,right){return JSON.stringify(normalizedSnapshot(left))===JSON.stringify(normalizedSnapshot(right))}
  function updatePendingBase(id,pending,baseRevision){
   const updated={...pending,baseRevision,snapshot:clone(pending.snapshot)};
   storage.setItem(pendingKey(id),JSON.stringify(updated));
   return updated;
  }
  function useBusiness(id){
   const found=state.businesses.find(item=>item.businessId===id);
   if(!found)throw new Error('The selected business is not in the signed-in user’s membership list.');
   selectionGeneration++;state.activeBusiness=found;state.activeBusinessId=id;state.payload=null;state.revision=0;state.conflict=false;state.pendingSnapshot=null;
   storage.setItem(selectedKey,id);
   return found;
  }
  async function refreshBusinesses(){
   state.businesses=await api.listBusinesses();
   return state.businesses;
  }
  async function loadSelected(options={}){
   const business=state.activeBusiness;
   if(!business)throw new Error('No business is selected.');
   const id=business.businessId,generation=++selectionGeneration;
   const isCurrent=()=>generation===selectionGeneration&&state.activeBusinessId===id;
   const remote=await api.loadWorkspace(id);
   if(!isCurrent())return {status:'stale',business,revision:remote.revision};
   const remotePayload=remote.payload?clone(remote.payload):null;
   const pendingRaw=storage.getItem(pendingKey(id));
   const pending=readPending(id);
   state.revision=remote.revision;
   if(pendingRaw&&!pending){
    state.payload=remotePayload||clone(blank());state.conflict=true;state.pendingSnapshot=null;
    return {status:'conflict',business,revision:remote.revision,error:new Error('A local pending workspace snapshot is unreadable and was preserved.')};
   }
   if(pending){
    state.pendingSnapshot=pending.snapshot;
    if(pending.version!==1||!Number.isInteger(pending.baseRevision)||pending.baseRevision!==remote.revision){
     state.payload=remotePayload||clone(blank());state.conflict=true;
     return {status:'conflict',business,revision:remote.revision};
    }
    if(!writerRoles.has(business.role)){
     state.payload=remotePayload||clone(blank());state.conflict=true;
     return {status:'conflict',business,revision:remote.revision};
    }
    try{
     const nextRevision=await api.saveWorkspace(id,pending.snapshot,remote.revision);
     storage.removeItem(pendingKey(id));persistSnapshot(id,pending.snapshot);
     if(!isCurrent())return {status:'stale',business,revision:nextRevision};
     state.revision=nextRevision;state.payload=clone(pending.snapshot);state.pendingSnapshot=null;markLegacyHandoffResolved(id);
     return {status:'recovered',business,revision:nextRevision};
    }catch(error){
     if(!isCurrent())return {status:'stale',business,revision:remote.revision,error};
     state.payload=remotePayload||clone(blank());state.conflict=true;
     return {status:'conflict',business,revision:remote.revision,error};
    }
   }
   if(remotePayload){
    if(options.initialSnapshot&&writerRoles.has(business.role)&&!sameSnapshot(remotePayload,options.initialSnapshot)){
     state.pendingSnapshot=clone(options.initialSnapshot);
     persistPending(id,state.pendingSnapshot,null);
     state.payload=remotePayload;state.conflict=true;
     return {status:'conflict',business,revision:remote.revision};
    }
    state.payload=remotePayload;persistSnapshot(id,remotePayload);markLegacyHandoffResolved(id);
   }else{
    const initial=options.initialSnapshot&&writerRoles.has(business.role)?options.initialSnapshot:blank();
    const initialSnapshot=clone(initial);
    state.payload=initialSnapshot;
    if(writerRoles.has(business.role)){
     persistPending(id,initialSnapshot,remote.revision);
     const nextRevision=await api.saveWorkspace(id,initialSnapshot,remote.revision);
     storage.removeItem(pendingKey(id));persistSnapshot(id,initialSnapshot);
     if(!isCurrent())return {status:'stale',business,revision:nextRevision};
     state.revision=nextRevision;markLegacyHandoffResolved(id);
    }
   }
   if(!isCurrent())return {status:'stale',business,revision:state.revision};
   return {status:'loaded',business,revision:state.revision};
  }
  async function selectBusiness(id,options={}){
   useBusiness(id);
   const initialSnapshot=options.initialSnapshot||(id===state.legacyBusinessId?legacySnapshotForBridge:null);
   return loadSelected({initialSnapshot});
  }
  async function initialize(options={}){
   await refreshBusinesses();
   const legacy=options.legacySnapshot||null;
   const hasLegacyData=!!legacy?.profile||Object.values(legacy?.data||{}).some(value=>Array.isArray(value)&&value.length>0);
   const legacyHandoffResolved=storage.getItem(legacyResolvedKey)==='1';
   const needsLegacyBridge=!state.businesses.length||(!legacyHandoffResolved&&options.importLegacySnapshot===true&&hasLegacyData);
   if(needsLegacyBridge){
    const name=legacy?.profile?.name||options.legacyName||'MONEYTRACE Business';
    const id=await api.getOrCreateLegacyBusiness(name,options.currency||'ILS');
    state.legacyBusinessId=id;legacySnapshotForBridge=legacy;
    await api.initializeWorkspace(id);
    await refreshBusinesses();
    if(!state.businesses.some(item=>item.businessId===id))throw new Error('The legacy business bridge did not create an active membership.');
   }
   const remembered=storage.getItem(selectedKey);
   const chosen=state.businesses.find(item=>item.businessId===remembered)||state.businesses[0];
   const result=await selectBusiness(chosen.businessId);
   state.initialized=true;
   return result;
  }
  async function createBusiness(name,currency,snapshot){
   const id=await api.createBusiness(name,currency||'ILS');
   await refreshBusinesses();
   const business=state.businesses.find(item=>item.businessId===id);
   if(!business)throw new Error('The new business was created, but membership refresh did not return it.');
   useBusiness(id);
   state.payload=clone(snapshot||blank());state.revision=0;state.conflict=false;
   persistPending(id,state.payload,0);
   const revision=await api.saveWorkspace(id,state.payload,0);
   state.revision=revision;storage.removeItem(pendingKey(id));persistSnapshot(id,state.payload);
   return {business,revision};
  }
  async function deleteActiveBusiness(){
   const business=state.activeBusiness,id=state.activeBusinessId;
   if(!business||!id)throw new Error('No business is selected.');
   if(business.role!=='owner')throw Object.assign(new Error('Only the business owner can delete this business.'),{code:'42501'});
   if(storage.getItem(pendingKey(id)))throw new Error('Wait until the latest business changes finish syncing, then try again.');
   await api.deleteBusiness(id);
   selectionGeneration++;
   storage.removeItem(cacheKey(id));storage.removeItem(pendingKey(id));
   if(id===state.legacyBusinessId)storage.setItem(legacyResolvedKey,'1');
   state.businesses=state.businesses.filter(item=>item.businessId!==id);
   state.activeBusiness=null;state.activeBusinessId=null;state.payload=clone(blank());
   state.revision=0;state.conflict=false;state.pendingSnapshot=null;
   storage.removeItem(selectedKey);
   await refreshBusinesses();
   if(state.businesses.length)await selectBusiness(state.businesses[0].businessId);
   return {deletedBusinessId:id,activeBusiness:state.activeBusiness};
  }
  async function save(snapshot){
   if(!state.activeBusiness||!state.activeBusinessId)throw new Error('No business is selected.');
   if(!writerRoles.has(state.activeBusiness.role))throw Object.assign(new Error('This role has read-only access to the business workspace.'),{code:'42501'});
   if(state.conflict)throw Object.assign(new Error('Resolve the business workspace conflict before saving.'),{code:'40001'});
   const id=state.activeBusinessId,next=clone(snapshot),existing=readPending(id);
   const queuedBaseRevision=state.revision;
   persistSnapshot(id,next);
   persistPending(id,next,existing?.baseRevision??state.revision);
   queue=queue.catch(()=>{}).then(async()=>{
    const latest=readPending(id);
    // A newer edit superseded this queued snapshot before its request began.
    if(!latest||!sameSnapshot(latest.snapshot,next))return state.activeBusinessId===id?state.revision:queuedBaseRevision;
    if(state.activeBusinessId!==id)return queuedBaseRevision;
    const baseRevision=state.revision;
    const savedRevision=await api.saveWorkspace(id,next,baseRevision);
    const pendingAfter=readPending(id);
    if(pendingAfter&&sameSnapshot(pendingAfter.snapshot,next)){
     storage.removeItem(pendingKey(id));persistSnapshot(id,next);
    }else if(pendingAfter){
     // A newer edit was queued while this request was in flight. It now builds
     // on the acknowledged revision rather than racing the older revision.
     updatePendingBase(id,pendingAfter,savedRevision);
    }
    if(state.activeBusinessId===id){
     state.revision=savedRevision;
     if(pendingAfter&&!sameSnapshot(pendingAfter.snapshot,next)){
      state.pendingSnapshot=clone(pendingAfter.snapshot);state.payload=clone(pendingAfter.snapshot);
     }else{
      state.payload=clone(next);state.pendingSnapshot=null;
     }
    }
    return savedRevision;
   });
   return queue.catch(error=>{
    if(state.activeBusinessId===id){
     state.pendingSnapshot=readPending(id)?.snapshot||next;
     if(error?.code==='40001')state.conflict=true;
    }
    throw error;
   });
  }
  async function resolveConflict(choice){
   if(!state.conflict||!state.activeBusiness)throw new Error('There is no unresolved workspace conflict.');
   const id=state.activeBusinessId,generation=selectionGeneration;
   const isCurrent=()=>generation===selectionGeneration&&state.activeBusinessId===id;
   if(choice==='cloud'){
    const remote=await api.loadWorkspace(id);
    if(!isCurrent())return {status:'stale',revision:remote.revision};
    state.revision=remote.revision;state.payload=remote.payload?clone(remote.payload):clone(blank());
    state.pendingSnapshot=null;state.conflict=false;storage.removeItem(pendingKey(id));persistSnapshot(id,state.payload);markLegacyHandoffResolved(id);
    return {status:'cloud',revision:state.revision};
   }
   if(choice==='local'){
    const business=state.activeBusiness,pendingSnapshot=state.pendingSnapshot;
    if(!writerRoles.has(business.role)||!pendingSnapshot)throw new Error('The local pending snapshot cannot be restored with this role.');
    const remote=await api.loadWorkspace(id);
    if(!isCurrent())return {status:'stale',revision:remote.revision};
    const local=clone(pendingSnapshot);
    const revision=await api.saveWorkspace(id,local,remote.revision);
    storage.removeItem(pendingKey(id));persistSnapshot(id,local);
    if(!isCurrent())return {status:'stale',revision};
    state.revision=revision;state.payload=local;state.pendingSnapshot=null;state.conflict=false;markLegacyHandoffResolved(id);
    return {status:'local',revision};
   }
   throw new TypeError('Conflict choice must be cloud or local.');
  }
  return Object.freeze({
   state,initialize,refreshBusinesses,selectBusiness,createBusiness,deleteActiveBusiness,save,resolveConflict,
   listMembers:()=>state.activeBusiness?api.listMembers(state.activeBusinessId):Promise.resolve([]),
   listInvitations:()=>state.activeBusiness?api.listInvitations(state.activeBusinessId):Promise.resolve([]),
   createInvitation:(email,role)=>state.activeBusiness?api.createInvitation(state.activeBusinessId,email,role):Promise.reject(new Error('No business is selected.')),
   sendInvitationEmail:(invitationId,googleAccessToken)=>api.sendInvitationEmail(invitationId,googleAccessToken),
   revokeInvitation:id=>api.revokeInvitation(id),
   removeMember:userId=>state.activeBusiness?api.removeMember(state.activeBusinessId,userId):Promise.reject(new Error('No business is selected.')),
   setMemberRole:(userId,role)=>state.activeBusiness?api.setMemberRole(state.activeBusinessId,userId,role):Promise.reject(new Error('No business is selected.')),
   acceptInvitation:token=>api.acceptInvitation(token),
   cacheKey,pendingKey
  });
 }
 return Object.freeze({create,writerRoles:Object.freeze([...writerRoles])});
});
