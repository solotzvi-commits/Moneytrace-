const test=require('node:test');
const assert=require('node:assert/strict');
const {create}=require('../business-shared-workspace-session.js');

const A='11111111-1111-4111-8111-111111111111';
const B='22222222-2222-4222-8222-222222222222';
const blank=()=>({profile:null,data:{entries:[]}});
function storageMock(initial={}){
 const values=new Map(Object.entries(initial));
 return {values,getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)};
}
function apiMock(){
 const calls=[],rows=new Map(),businesses=[];
 const api={
  calls,businesses,rows,
  listBusinesses:async()=>businesses.map(x=>({...x})),
  getOrCreateLegacyBusiness:async()=>{calls.push(['legacy']);if(!businesses.some(x=>x.businessId===A))businesses.push({businessId:A,name:'Legacy',currency:'ILS',role:'owner'});return A},
  initializeWorkspace:async id=>{calls.push(['initialize',id]);return{revision:0,migratedLegacy:false}},
  createBusiness:async name=>{calls.push(['create',name]);businesses.push({businessId:B,name,currency:'ILS',role:'owner'});return B},
  loadWorkspace:async id=>{calls.push(['load',id]);return rows.get(id)||{payload:null,revision:0}},
  saveWorkspace:async(id,payload,rev)=>{calls.push(['save',id,rev]);const current=rows.get(id)||{payload:null,revision:0};if(current.revision!==rev)throw Object.assign(new Error('Revision conflict'),{code:'40001'});const next={payload:JSON.parse(JSON.stringify(payload)),revision:rev+1};rows.set(id,next);return next.revision},
  listMembers:async()=>[],listInvitations:async()=>[],createInvitation:async()=>({}),revokeInvitation:async()=>{},acceptInvitation:async()=>{}
 };
 return api;
}
const membership=(businessId,role='owner',name='Acme')=>({businessId,role,name,currency:'ILS'});

test('first run creates the legacy bridge and copies only the original local snapshot into it',async()=>{
 const api=apiMock(),storage=storageMock(),session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 const legacy={profile:{name:'Legacy'},data:{entries:[{id:'old-1'}]}};
 const result=await session.initialize({legacySnapshot:legacy});
 assert.equal(result.status,'loaded');
 assert.equal(session.state.activeBusinessId,A);
 assert.deepEqual(session.state.payload,legacy);
 assert.deepEqual(api.calls.map(x=>x[0]),['legacy','initialize','load','save']);
 assert.notEqual(storage.getItem(session.cacheKey(A)),null);
 assert.equal(storage.getItem('moneytrace_business_legacy_handoff_v1_user_user-a'),'1');
});

test('existing memberships select the remembered business without creating a legacy company',async()=>{
 const api=apiMock(),storage=storageMock();
 api.businesses.push(membership(A),membership(B,'viewer','Other'));
 storage.setItem('moneytrace_business_selected_v1_user_user-a',B);
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 await session.initialize({legacySnapshot:{profile:{name:'Old'},data:{entries:[{id:'not-copy'}]}}});
 assert.equal(session.state.activeBusinessId,B);
 assert.equal(api.calls.some(x=>x[0]==='legacy'),false);
 assert.deepEqual(session.state.payload,blank());
});

test('new company creation saves an initial business-keyed snapshot',async()=>{
 const api=apiMock(),storage=storageMock();api.businesses.push(membership(A));
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 await session.initialize();
 const created=await session.createBusiness('Second Co','ILS',{profile:{name:'Second Co'},data:{entries:[]}});
 assert.equal(created.business.businessId,B);
 assert.equal(session.state.activeBusinessId,B);
 assert.equal(session.state.revision,1);
 assert.ok(api.calls.some(x=>x[0]==='save'&&x[1]===B&&x[2]===0));
});

test('switching businesses loads a separate snapshot for each business',async()=>{
 const api=apiMock(),storage=storageMock();api.businesses.push(membership(A),membership(B));
 api.rows.set(A,{payload:{profile:{name:'A'},data:{entries:[]}},revision:2});
 api.rows.set(B,{payload:{profile:{name:'B'},data:{entries:[]}},revision:7});
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 await session.initialize();
 assert.equal(session.state.payload.profile.name,'A');
 await session.selectBusiness(B);
 assert.equal(session.state.payload.profile.name,'B');
 assert.equal(session.state.revision,7);
});

test('viewer role can load but cannot save local workspace changes',async()=>{
 const api=apiMock(),storage=storageMock();api.businesses.push(membership(A,'viewer'));
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 await session.initialize();
 await assert.rejects(session.save({profile:null,data:{entries:[{id:'x'}]}}),error=>error.code==='42501');
 assert.equal(api.calls.some(x=>x[0]==='save'),false);
});

test('matching pending snapshot is retried against the unchanged remote revision',async()=>{
 const api=apiMock(),storage=storageMock(),session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 api.businesses.push(membership(A));
 storage.setItem(session.pendingKey(A),JSON.stringify({version:1,baseRevision:0,snapshot:{profile:{name:'Pending'},data:{entries:[]}}}));
 const result=await session.initialize();
 assert.equal(result.status,'recovered');
 assert.equal(session.state.revision,1);
 assert.equal(session.state.payload.profile.name,'Pending');
});

test('stale pending snapshot enters conflict and cannot silently overwrite remote workspace',async()=>{
 const api=apiMock(),storage=storageMock();api.businesses.push(membership(A));
 api.rows.set(A,{payload:{profile:{name:'Cloud'},data:{entries:[]}},revision:3});
 const pendingKey='moneytrace_business_pending_v2_business_'+A;
 storage.setItem(pendingKey,JSON.stringify({version:1,baseRevision:2,snapshot:{profile:{name:'Local'},data:{entries:[]}}}));
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 const result=await session.initialize();
 assert.equal(result.status,'conflict');
 assert.equal(session.state.payload.profile.name,'Cloud');
 assert.equal(session.state.pendingSnapshot.profile.name,'Local');
 assert.equal(api.calls.some(x=>x[0]==='save'),false);
});

test('user explicitly choosing cloud discards only that business pending copy',async()=>{
 const api=apiMock(),storage=storageMock();api.businesses.push(membership(A));
 api.rows.set(A,{payload:{profile:{name:'Cloud'},data:{entries:[]}},revision:3});
 storage.setItem('moneytrace_business_pending_v2_business_'+A,JSON.stringify({version:1,baseRevision:1,snapshot:{profile:{name:'Local'},data:{entries:[]}}}));
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 await session.initialize();
 const result=await session.resolveConflict('cloud');
 assert.equal(result.status,'cloud');
 assert.equal(session.state.payload.profile.name,'Cloud');
 assert.equal(storage.getItem(session.pendingKey(A)),null);
});

test('user explicitly choosing local rebases onto the current cloud revision only after selection',async()=>{
 const api=apiMock(),storage=storageMock();api.businesses.push(membership(A));
 api.rows.set(A,{payload:{profile:{name:'Cloud'},data:{entries:[]}},revision:3});
 storage.setItem('moneytrace_business_pending_v2_business_'+A,JSON.stringify({version:1,baseRevision:1,snapshot:{profile:{name:'Local'},data:{entries:[]}}}));
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 await session.initialize();
 const result=await session.resolveConflict('local');
 assert.equal(result.status,'local');
 assert.equal(session.state.payload.profile.name,'Local');
 assert.equal(session.state.revision,4);
});

test('save writes a business-keyed pending snapshot and updates revision after acknowledgement',async()=>{
 const api=apiMock(),storage=storageMock();api.businesses.push(membership(A));
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 await session.initialize();
 const next={profile:{name:'Updated'},data:{entries:[]}};
 await session.save(next);
 assert.equal(session.state.revision,2);
 assert.equal(session.state.payload.profile.name,'Updated');
 assert.equal(storage.getItem(session.pendingKey(A)),null);
 assert.ok(storage.getItem(session.cacheKey(A)));
});

test('a save acknowledged after switching workspaces clears only its original pending marker',async()=>{
 const api=apiMock(),storage=storageMock();api.businesses.push(membership(A),membership(B));
 api.rows.set(A,{payload:{profile:{name:'A'},data:{entries:[]}},revision:1});
 api.rows.set(B,{payload:{profile:{name:'B'},data:{entries:[]}},revision:1});
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 await session.initialize();
 let release;
 const originalSave=api.saveWorkspace;
 api.saveWorkspace=(id,payload,revision)=>id===A?new Promise(resolve=>{release=async()=>resolve(await originalSave(id,payload,revision))}):originalSave(id,payload,revision);
 const pendingSave=session.save({profile:{name:'A updated'},data:{entries:[]}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(typeof release,'function');
 await session.selectBusiness(B);
 await release();
 await pendingSave;
 assert.equal(session.state.activeBusinessId,B);
 assert.equal(storage.getItem(session.pendingKey(A)),null);
 assert.equal(JSON.parse(storage.getItem(session.cacheKey(A))).profile.name,'A updated');
});

test('unreadable pending snapshots are preserved and block silent cloud replacement',async()=>{
 const api=apiMock(),storage=storageMock();api.businesses.push(membership(A));
 api.rows.set(A,{payload:{profile:{name:'Cloud'},data:{entries:[]}},revision:3});
 const key='moneytrace_business_pending_v2_business_'+A;
 storage.setItem(key,'{not valid json');
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 const result=await session.initialize();
 assert.equal(result.status,'conflict');
 assert.equal(session.state.payload.profile.name,'Cloud');
 assert.equal(storage.getItem(key),'{not valid json');
 await assert.rejects(session.resolveConflict('local'),/cannot be restored/);
});

test('a slow load from the previously selected business cannot replace the newly selected business',async()=>{
 const api=apiMock(),storage=storageMock();api.businesses.push(membership(A),membership(B));
 api.rows.set(B,{payload:{profile:{name:'Business B'},data:{entries:[]}},revision:5});
 let releaseA;
 api.loadWorkspace=id=>id===A?new Promise(resolve=>{releaseA=()=>resolve({payload:{profile:{name:'Business A'},data:{entries:[]}},revision:2})}):Promise.resolve(api.rows.get(id));
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 const firstLoad=session.initialize();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(typeof releaseA,'function');
 await session.selectBusiness(B);
 assert.equal(session.state.payload.profile.name,'Business B');
 releaseA();
 await firstLoad;
 assert.equal(session.state.activeBusinessId,B);
 assert.equal(session.state.payload.profile.name,'Business B');
 assert.equal(session.state.revision,5);
});

test('rapid saves serialize through successive revisions and never clear the latest pending snapshot early',async()=>{
 const api=apiMock(),storage=storageMock();api.businesses.push(membership(A));
 api.rows.set(A,{payload:{profile:{name:'Start'},data:{entries:[]}},revision:1});
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 await session.initialize();
 const originalSave=api.saveWorkspace;
 let releaseFirst;
 let calls=0;
 api.saveWorkspace=(id,payload,revision)=>{
  calls++;
  if(calls===1)return new Promise(resolve=>{releaseFirst=async()=>resolve(await originalSave(id,payload,revision))});
  return originalSave(id,payload,revision);
 };
 const first=session.save({profile:{name:'First edit'},data:{entries:[]}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(typeof releaseFirst,'function');
 const second=session.save({profile:{name:'Second edit'},data:{entries:[]}});
 releaseFirst();
 const [firstRevision,secondRevision]=await Promise.all([first,second]);
 assert.equal(Number.isSafeInteger(firstRevision),true);
 assert.equal(secondRevision,3);
 assert.equal(session.state.revision,3);
 assert.equal(session.state.payload.profile.name,'Second edit');
 assert.equal(api.rows.get(A).payload.profile.name,'Second edit');
 assert.equal(storage.getItem(session.pendingKey(A)),null);
});

test('legacy business data is retained as its own company when the user also has invited memberships',async()=>{
 const api=apiMock(),storage=storageMock();
 api.businesses.push(membership(B,'viewer','Invited company'));
 storage.setItem('moneytrace_business_selected_v1_user_user-a',B);
 const legacy={profile:{name:'My original business'},data:{entries:[{id:'legacy-entry'}]}};
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 await session.initialize({legacySnapshot:legacy,importLegacySnapshot:true});
 assert.equal(session.state.activeBusinessId,B);
 assert.equal(api.businesses.some(x=>x.businessId===A),true);
 assert.equal(api.calls.some(x=>x[0]==='legacy'),true);
 await session.selectBusiness(A);
 assert.deepEqual(session.state.payload,legacy);
 assert.equal(session.state.revision,1);
});

test('a legacy local snapshot that differs from the migrated cloud snapshot becomes an explicit conflict',async()=>{
 const api=apiMock(),storage=storageMock();api.businesses.push(membership(A));
 api.rows.set(A,{payload:{profile:{name:'Cloud copy'},data:{entries:[{id:'cloud'}]}},revision:5});
 const local={profile:{name:'Local copy'},data:{entries:[{id:'local'}]}};
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 const result=await session.initialize({legacySnapshot:local,importLegacySnapshot:true});
 assert.equal(result.status,'conflict');
 assert.equal(session.state.conflict,true);
 assert.equal(session.state.payload.profile.name,'Cloud copy');
 assert.equal(session.state.pendingSnapshot.profile.name,'Local copy');
 assert.equal(JSON.parse(storage.getItem(session.pendingKey(A))).baseRevision,null);
 const resolved=await session.resolveConflict('local');
 assert.equal(resolved.revision,6);
 assert.equal(session.state.payload.profile.name,'Local copy');
});

test('a completed legacy handoff is not re-imported from stale user-keyed storage on later sessions',async()=>{
 const api=apiMock(),storage=storageMock();
 api.businesses.push(membership(A));
 api.rows.set(A,{payload:{profile:{name:'Current shared company'},data:{entries:[{id:'new'}]}},revision:9});
 storage.setItem('moneytrace_business_selected_v1_user_user-a',A);
 storage.setItem('moneytrace_business_legacy_handoff_v1_user_user-a','1');
 const staleLegacy={profile:{name:'Old device copy'},data:{entries:[{id:'old'}]}};
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 const result=await session.initialize({legacySnapshot:staleLegacy,importLegacySnapshot:true});
 assert.equal(result.status,'loaded');
 assert.equal(session.state.payload.profile.name,'Current shared company');
 assert.equal(session.state.revision,9);
 assert.equal(api.calls.some(call=>call[0]==='legacy'),false);
});

test('queued snapshots superseded before the first request starts resolve with numeric revisions',async()=>{
 const api=apiMock(),storage=storageMock();api.businesses.push(membership(A));
 api.rows.set(A,{payload:{profile:{name:'Start'},data:{entries:[]}},revision:1});
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 await session.initialize();
 const first=session.save({profile:{name:'First edit'},data:{entries:[]}});
 const second=session.save({profile:{name:'Second edit'},data:{entries:[]}});
 const [firstRevision,secondRevision]=await Promise.all([first,second]);
 assert.equal(firstRevision,1);
 assert.equal(secondRevision,2);
 assert.equal(api.rows.get(A).payload.profile.name,'Second edit');
 assert.equal(session.state.revision,2);
});

test('a queued save skipped after switching businesses returns its queued revision and preserves the pending snapshot',async()=>{
 const api=apiMock(),storage=storageMock();
 api.businesses.push(membership(A),membership(B));
 api.rows.set(A,{payload:{profile:{name:'A'},data:{entries:[]}},revision:4});
 api.rows.set(B,{payload:{profile:{name:'B'},data:{entries:[]}},revision:9});
 const session=create({api,storage,userId:'user-a',blankSnapshot:blank});
 await session.initialize();
 const pending=session.save({profile:{name:'Queued A edit'},data:{entries:[]}});
 // selectBusiness changes the active ID synchronously before the queued save callback runs.
 await session.selectBusiness(B);
 const acknowledgement=await pending;
 assert.equal(acknowledgement,4);
 assert.equal(session.state.activeBusinessId,B);
 assert.equal(session.state.revision,9);
 assert.equal(api.rows.get(A).revision,4);
 assert.equal(api.calls.some(call=>call[0]==='save'&&call[1]===A),false);
 assert.deepEqual(
  JSON.parse(storage.getItem(session.pendingKey(A))).snapshot,
  {profile:{name:'Queued A edit'},data:{entries:[]}}
 );
});
