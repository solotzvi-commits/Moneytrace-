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
  const cacheKey=id=>'moneytrace_business_snapshot_v2_business_'+id;
  const pendingKey=id=>'moneytrace_business_pending_v2_business_'+id;
  const state={businesses:[],activeBusinessId:null,activeBusiness:null,payload:null,revision:0,conflict:false,pendingSnapshot:null,initialized:false,legacyBusinessId:null};
  let queue=Promise.resolve();

  function persistSnapshot(id,snapshot){storage.setItem(cacheKey(id),JSON.stringify(snapshot))}
  function readSnapshot(id){return safeParse(storage.getItem(cacheKey(id)))}
  function readPending(id){return safeParse(storage.getItem(pendingKey(id)))}
  function persistPending(id,snapshot,baseRevision){
   const pending={version:1,baseRevision,snapshot:clone(snapshot)};
   storage.setItem(pendingKey(id),JSON.stringify(pending));
   return pending;
  }
  function useBusiness(id){
   const found=state.businesses.find(item=>item.businessId===id);
   if(!found)throw new Error('The selected business is not in the signed-in user’s membership list.');
   state.activeBusiness=found;state.activeBusinessId=id;state.conflict=false;state.pendingSnapshot=null;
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
   const id=business.businessId;
   const remote=await api.loadWorkspace(id);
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
     state.revision=nextRevision;state.payload=clone(pending.snapshot);state.pendingSnapshot=null;
     storage.removeItem(pendingKey(id));persistSnapshot(id,state.payload);
     return {status:'recovered',business,revision:nextRevision};
    }catch(error){
     state.payload=remotePayload||clone(blank());state.conflict=true;
     return {status:'conflict',business,revision:remote.revision,error};
    }
   }
   if(remotePayload){
    state.payload=remotePayload;persistSnapshot(id,remotePayload);
   }else{
    const initial=options.initialSnapshot&&writerRoles.has(business.role)?options.initialSnapshot:blank();
    state.payload=clone(initial);
    if(writerRoles.has(business.role)){
     persistPending(id,state.payload,remote.revision);
     const nextRevision=await api.saveWorkspace(id,state.payload,remote.revision);
     state.revision=nextRevision;storage.removeItem(pendingKey(id));persistSnapshot(id,state.payload);
    }
   }
   return {status:'loaded',business,revision:state.revision};
  }
  async function selectBusiness(id,options={}){
   useBusiness(id);
   return loadSelected(options);
  }
  async function initialize(options={}){
   await refreshBusinesses();
   let createdLegacy=false;
   if(!state.businesses.length){
    const legacy=options.legacySnapshot||null;
    const name=legacy?.profile?.name||options.legacyName||'MONEYTRACE Business';
    const id=await api.getOrCreateLegacyBusiness(name,options.currency||'ILS');
    state.legacyBusinessId=id;createdLegacy=true;
    await api.initializeWorkspace(id);
    await refreshBusinesses();
    if(!state.businesses.some(item=>item.businessId===id))throw new Error('The legacy business bridge did not create an active membership.');
   }
   const remembered=storage.getItem(selectedKey);
   const chosen=state.businesses.find(item=>item.businessId===remembered)||state.businesses[0];
   const initialSnapshot=createdLegacy&&options.legacySnapshot?options.legacySnapshot:null;
   const result=await selectBusiness(chosen.businessId,{initialSnapshot});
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
  async function save(snapshot){
   if(!state.activeBusiness||!state.activeBusinessId)throw new Error('No business is selected.');
   if(!writerRoles.has(state.activeBusiness.role))throw Object.assign(new Error('This role has read-only access to the business workspace.'),{code:'42501'});
   if(state.conflict)throw Object.assign(new Error('Resolve the business workspace conflict before saving.'),{code:'40001'});
   const id=state.activeBusinessId,next=clone(snapshot),baseRevision=state.revision;
   persistSnapshot(id,next);
   persistPending(id,next,baseRevision);
   queue=queue.catch(()=>{}).then(async()=>{
    if(state.activeBusinessId!==id)throw Object.assign(new Error('Business selection changed before the save was sent.'),{code:'STALE'});
    const savedRevision=await api.saveWorkspace(id,next,baseRevision);
    // The server accepted this business snapshot even if the user switched workspaces
    // while the request was in flight. Clear only that business's pending marker.
    storage.removeItem(pendingKey(id));persistSnapshot(id,next);
    if(state.activeBusinessId===id){
     state.revision=savedRevision;state.payload=clone(next);state.pendingSnapshot=null;
    }
    return savedRevision;
   });
   return queue.catch(error=>{
    if(state.activeBusinessId===id){
     state.pendingSnapshot=next;
     if(error?.code==='40001')state.conflict=true;
    }
    throw error;
   });
  }
  async function resolveConflict(choice){
   if(!state.conflict||!state.activeBusiness)throw new Error('There is no unresolved workspace conflict.');
   const id=state.activeBusinessId;
   if(choice==='cloud'){
    const remote=await api.loadWorkspace(id);
    state.revision=remote.revision;state.payload=remote.payload?clone(remote.payload):clone(blank());
    state.pendingSnapshot=null;state.conflict=false;storage.removeItem(pendingKey(id));persistSnapshot(id,state.payload);
    return {status:'cloud',revision:state.revision};
   }
   if(choice==='local'){
    if(!writerRoles.has(state.activeBusiness.role)||!state.pendingSnapshot)throw new Error('The local pending snapshot cannot be restored with this role.');
    const remote=await api.loadWorkspace(id);
    const local=clone(state.pendingSnapshot);
    const revision=await api.saveWorkspace(id,local,remote.revision);
    state.revision=revision;state.payload=local;state.pendingSnapshot=null;state.conflict=false;
    storage.removeItem(pendingKey(id));persistSnapshot(id,local);
    return {status:'local',revision};
   }
   throw new TypeError('Conflict choice must be cloud or local.');
  }
  return Object.freeze({
   state,initialize,refreshBusinesses,selectBusiness,createBusiness,save,resolveConflict,
   listMembers:()=>state.activeBusiness?api.listMembers(state.activeBusinessId):Promise.resolve([]),
   listInvitations:()=>state.activeBusiness?api.listInvitations(state.activeBusinessId):Promise.resolve([]),
   createInvitation:(email,role)=>state.activeBusiness?api.createInvitation(state.activeBusinessId,email,role):Promise.reject(new Error('No business is selected.')),
   revokeInvitation:id=>api.revokeInvitation(id),
   acceptInvitation:token=>api.acceptInvitation(token),
   cacheKey,pendingKey
  });
 }
 return Object.freeze({create,writerRoles:Object.freeze([...writerRoles])});
});
