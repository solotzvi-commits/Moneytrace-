const test=require('node:test');
const assert=require('node:assert/strict');
const Shared=require('../business-shared-workspace-client.js');
const BUSINESS='123e4567-e89b-42d3-a456-426614174000';
const INVITE='323e4567-e89b-42d3-a456-426614174000';
const MEMBER='423e4567-e89b-42d3-a456-426614174000';
function client(handlers={}){
 const calls=[];
 return {calls,async rpc(name,args){
  calls.push({name,args});
  if(handlers[name])return handlers[name](args);
  return {data:[],error:null};
 }};
}
test('business discovery validates IDs and membership roles',async()=>{
 const db=client({'mt_list_my_businesses':()=>({data:[{business_id:BUSINESS,name:'Acme',role:'owner',currency:'ILS'}],error:null})});
 const businesses=await Shared.listBusinesses(db);
 assert.equal(businesses[0].business_id,BUSINESS);
 assert.equal(businesses[0].role,'owner');
 assert.deepEqual(db.calls[0],{name:'mt_list_my_businesses',args:{}});
});
test('business discovery rejects an unknown role or malformed business ID',async()=>{
 const badRole=client({'mt_list_my_businesses':()=>({data:[{business_id:BUSINESS,role:'superuser'}],error:null})});
 await assert.rejects(Shared.listBusinesses(badRole),/unsupported membership role/);
 const badId=client({'mt_list_my_businesses':()=>({data:[{business_id:'not-a-uuid',role:'owner'}],error:null})});
 await assert.rejects(Shared.listBusinesses(badId),/valid UUID/);
});
test('member directory is exposed only to owner, admin and accountant roles',async()=>{
 await assert.rejects(Shared.listMembers(client(),BUSINESS,'bookkeeper'),/cannot view/);
 const db=client({'mt_list_business_members':()=>({data:[{user_id:MEMBER,email:'member@example.test',role:'viewer'}],error:null})});
 const rows=await Shared.listMembers(db,BUSINESS,'accountant');
 assert.equal(rows[0].user_id,MEMBER);
 assert.equal(db.calls[0].args.p_business_id,BUSINESS);
});
test('owners can invite administrators; administrators cannot',async()=>{
 const db=client({'mt_create_business_invitation':()=>({data:[{invitation_id:INVITE,invite_token:'523e4567-e89b-42d3-a456-426614174000',expires_at:'2026-12-07T00:00:00Z'}],error:null})});
 const invite=await Shared.createInvitation(db,{businessId:BUSINESS,email:' Member@Example.test ',role:'admin',actorRole:'owner'});
 assert.equal(invite.invitation_id,INVITE);
 assert.equal(db.calls[0].args.p_email,'member@example.test');
 await assert.rejects(Shared.createInvitation(db,{businessId:BUSINESS,email:'member@example.test',role:'admin',actorRole:'admin'}),/Only the business owner/);
});
test('bookkeepers, accountants and viewers cannot create invitations',async()=>{
 for(const actorRole of ['accountant','bookkeeper','viewer']){
  await assert.rejects(Shared.createInvitation(client(),{businessId:BUSINESS,email:'member@example.test',role:'viewer',actorRole}),/owner or administrator/);
 }
});
test('invitation lists never require or expose a token, and only managers may list them',async()=>{
 await assert.rejects(Shared.listInvitations(client(),BUSINESS,'accountant'),/cannot view/);
 const db=client({'mt_list_business_invitations':()=>({data:[{invitation_id:INVITE,email:'member@example.test',role:'viewer'}],error:null})});
 const rows=await Shared.listInvitations(db,BUSINESS,'admin');
 assert.equal(rows[0].invitation_id,INVITE);
 assert.equal(Object.hasOwn(rows[0],'invite_token'),false);
});
test('invitation acceptance and revocation use narrow RPC arguments',async()=>{
 const db=client({
  mt_accept_business_invitation:()=>({data:BUSINESS,error:null}),
  mt_revoke_business_invitation:()=>({data:null,error:null})
 });
 assert.equal(await Shared.acceptInvitation(db,INVITE),BUSINESS);
 assert.deepEqual(await Shared.revokeInvitation(db,INVITE),{revoked:true});
 assert.deepEqual(db.calls.map(x=>x.name),['mt_accept_business_invitation','mt_revoke_business_invitation']);
 assert.deepEqual(db.calls[0].args,{p_invite_token:INVITE});
 assert.deepEqual(db.calls[1].args,{p_invitation_id:INVITE});
});
test('workspace load handles a missing row and validates payload/revision',async()=>{
 const empty=client({'mt_load_business_workspace':()=>({data:[],error:null})});
 assert.equal(await Shared.loadWorkspace(empty,BUSINESS,'owner'),null);
 const loaded=client({'mt_load_business_workspace':()=>({data:[{payload:{profile:{name:'Acme'},data:{entries:[]}},revision:4,updated_at:'2026-11-30T00:00:00Z'}],error:null})});
 const result=await Shared.loadWorkspace(loaded,BUSINESS,'viewer');
 assert.equal(result.revision,4);
 assert.equal(result.payload.profile.name,'Acme');
 const invalid=client({'mt_load_business_workspace':()=>({data:[{payload:[],revision:4}],error:null})});
 await assert.rejects(Shared.loadWorkspace(invalid,BUSINESS,'owner'),/payload is invalid/);
});
test('only writer roles may save and writes require a valid expected revision',async()=>{
 const db=client({'mt_save_business_workspace':()=>({data:5,error:null})});
 assert.equal(await Shared.saveWorkspace(db,BUSINESS,{profile:null,data:{}},4,'bookkeeper'),5);
 assert.deepEqual(db.calls[0].args,{p_business_id:BUSINESS,p_payload:{profile:null,data:{}},p_expected_revision:4});
 await assert.rejects(Shared.saveWorkspace(db,BUSINESS,{data:{}},4,'viewer'),/read-only/);
 await assert.rejects(Shared.saveWorkspace(db,BUSINESS,[],4,'owner'),/workspace object/);
 await assert.rejects(Shared.saveWorkspace(db,BUSINESS,{data:{}},-1,'owner'),/expected workspace revision/);
});
test('legacy snapshot initialization is owner-only and idempotency is returned by RPC result',async()=>{
 await assert.rejects(Shared.initializeLegacyWorkspace(client(),BUSINESS,'admin'),/Only the original business owner/);
 const db=client({'mt_initialize_shared_business_workspace':()=>({data:[{revision:4,migrated_legacy:true}],error:null})});
 assert.deepEqual(await Shared.initializeLegacyWorkspace(db,BUSINESS,'owner'),{revision:4,migratedLegacy:true});
 assert.deepEqual(db.calls[0].args,{p_business_id:BUSINESS});
});
test('RPC service errors remain visible to callers, including revision conflicts',async()=>{
 const conflict={code:'40001',message:'Workspace changed on another device.'};
 const db=client({'mt_save_business_workspace':()=>({data:null,error:conflict})});
 await assert.rejects(Shared.saveWorkspace(db,BUSINESS,{data:{}},4,'owner'),error=>error===conflict);
});
