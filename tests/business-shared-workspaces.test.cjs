const test=require('node:test');
const assert=require('node:assert/strict');
const shared=require('../business-shared-workspaces.js');

const BUSINESS_A='11111111-1111-4111-8111-111111111111';
const BUSINESS_B='22222222-2222-4222-8222-222222222222';
const INVITE='33333333-3333-4333-8333-333333333333';

function clientWith(handler){
 const calls=[];
 return {calls,client:{rpc:async(name,args)=>{calls.push({name,args});return handler(name,args)}}};
}

test('business discovery normalizes membership rows and preserves role identity',async()=>{
 const mock=clientWith(()=>({data:[{business_id:BUSINESS_A,name:'Acme',currency:'ILS',role:'owner',created_at:'2026-01-01'}]}));
 const api=shared.create(mock.client);
 assert.deepEqual(await api.listBusinesses(),[{businessId:BUSINESS_A,name:'Acme',currency:'ILS',role:'owner',createdAt:'2026-01-01'}]);
 assert.deepEqual(mock.calls,[{name:'mt_list_my_businesses',args:undefined}]);
});

test('workspace load maps an empty row to revision zero',async()=>{
 const mock=clientWith(()=>({data:[]}));
 const result=await shared.create(mock.client).loadWorkspace(BUSINESS_A);
 assert.deepEqual(result,{payload:null,revision:0,updatedAt:null});
});

test('workspace initialization returns the compatibility migration marker',async()=>{
 const mock=clientWith(()=>({data:[{revision:4,migrated_legacy:true}]}));
 assert.deepEqual(await shared.create(mock.client).initializeWorkspace(BUSINESS_A),{revision:4,migratedLegacy:true});
 assert.deepEqual(mock.calls[0],{name:'mt_initialize_shared_business_workspace',args:{p_business_id:BUSINESS_A}});
});

test('workspace saves use the selected business ID and the caller revision',async()=>{
 const mock=clientWith(()=>({data:5}));
 const payload={profile:{name:'Acme'},data:{entries:[]}};
 assert.equal(await shared.create(mock.client).saveWorkspace(BUSINESS_B,payload,4),5);
 assert.deepEqual(mock.calls[0],{name:'mt_save_business_workspace',args:{p_business_id:BUSINESS_B,p_payload:payload,p_expected_revision:4}});
});

test('member and invitation lists never surface invitation bearer tokens',async()=>{
 const memberMock=clientWith(name=>name==='mt_list_business_members'
  ?{data:[{user_id:'user-1',email:'person@example.com',role:'bookkeeper',joined_at:'2026-01-01'}]}
  :{data:[{invitation_id:INVITE,email:'new@example.com',role:'viewer',expires_at:'2026-01-08'}]});
 const api=shared.create(memberMock.client);
 assert.equal((await api.listMembers(BUSINESS_A))[0].role,'bookkeeper');
 const invitations=await api.listInvitations(BUSINESS_A);
 assert.deepEqual(invitations,[{invitationId:INVITE,email:'new@example.com',role:'viewer',createdAt:null,expiresAt:'2026-01-08',acceptedAt:null,revokedAt:null,emailSentCount:0,lastEmailSentAt:null}]);
 assert.equal('token' in invitations[0],false);
});

test('invitation creation normalizes email and returns its one-time token only from create',async()=>{
 const mock=clientWith(()=>({data:[{invitation_id:INVITE,invite_token:BUSINESS_B,expires_at:'2026-01-08'}]}));
 const result=await shared.create(mock.client).createInvitation(BUSINESS_A,' NEW@EXAMPLE.COM ','viewer');
 assert.deepEqual(result,{invitationId:INVITE,token:BUSINESS_B,expiresAt:'2026-01-08'});
 assert.deepEqual(mock.calls[0],{name:'mt_create_business_invitation',args:{p_business_id:BUSINESS_A,p_email:'new@example.com',p_role:'viewer'}});
});

test('accept and revoke use the server-side single-use token and invitation ID',async()=>{
 const mock=clientWith(()=>({data:true}));
 const api=shared.create(mock.client);
 await api.acceptInvitation(INVITE);
 await api.revokeInvitation(BUSINESS_A);
 assert.deepEqual(mock.calls,[
  {name:'mt_accept_business_invitation',args:{p_invite_token:INVITE}},
  {name:'mt_revoke_business_invitation',args:{p_invitation_id:BUSINESS_A}}
 ]);
});

test('invalid identifiers, roles, revisions and payloads fail before making RPC calls',async()=>{
 const mock=clientWith(()=>({data:[]}));
 const api=shared.create(mock.client);
 await assert.rejects(api.loadWorkspace('not-a-uuid'),/valid business or invitation ID/);
 await assert.rejects(api.saveWorkspace(BUSINESS_A,[],0),/snapshot object/);
 await assert.rejects(api.saveWorkspace(BUSINESS_A,{},-1),/workspace revision/);
 await assert.rejects(api.createInvitation(BUSINESS_A,'person@example.com','owner'),/non-owner role/);
 await assert.rejects(api.acceptInvitation('bad-token'),/valid business or invitation ID/);
 assert.equal(mock.calls.length,0);
});

test('RPC authorization and conflict errors are propagated with database codes',async()=>{
 const mock=clientWith(()=>({data:null,error:{code:'40001',message:'Workspace changed on another device.'}}));
 await assert.rejects(shared.create(mock.client).loadWorkspace(BUSINESS_A),error=>{
  assert.equal(error.name,'BusinessWorkspaceRpcError');
  assert.equal(error.code,'40001');
  assert.match(error.message,/Workspace changed/);
  return true;
 });
});

test('invitation links require HTTPS and preserve other URL query parameters',()=>{
 const url=shared.createInvitationUrl('https://moneytrace.app/?lang=he',INVITE);
 assert.equal(url,'https://moneytrace.app/?lang=he&mt_invite='+INVITE);
 assert.throws(()=>shared.createInvitationUrl('http://moneytrace.app/',INVITE),/HTTPS/);
 assert.throws(()=>shared.createInvitationUrl('https://moneytrace.app/','bad'),/valid business or invitation ID/);
});

test('new businesses and the legacy one-business bridge use separate server RPCs',async()=>{
 const mock=clientWith(()=>({data:BUSINESS_A}));
 const api=shared.create(mock.client);
 assert.equal(await api.createBusiness('  NewCo  ','ils'),BUSINESS_A);
 assert.equal(await api.getOrCreateLegacyBusiness(' LegacyCo '),BUSINESS_A);
 assert.deepEqual(mock.calls,[
  {name:'mt_create_business',args:{p_name:'NewCo',p_currency:'ILS'}},
  {name:'mt_get_or_create_workspace_business',args:{p_name:'LegacyCo',p_currency:'ILS'}}
 ]);
});

test('business creation validates name and currency before RPC',async()=>{
 const mock=clientWith(()=>({data:BUSINESS_A}));
 const api=shared.create(mock.client);
 await assert.rejects(api.createBusiness('  '),/Business name/);
 await assert.rejects(api.createBusiness('Valid','US dollars'),/currency code/);
 assert.equal(mock.calls.length,0);
});

test('member removal and role change call the member management RPCs',async()=>{
 const mock=clientWith(()=>({data:null}));
 const api=shared.create(mock.client);
 await api.removeMember(BUSINESS_A,BUSINESS_B);
 await api.setMemberRole(BUSINESS_A,BUSINESS_B,'viewer');
 assert.deepEqual(mock.calls,[
  {name:'mt_remove_business_member',args:{p_business_id:BUSINESS_A,p_user_id:BUSINESS_B}},
  {name:'mt_set_business_member_role',args:{p_business_id:BUSINESS_A,p_user_id:BUSINESS_B,p_role:'viewer'}}
 ]);
 await assert.rejects(api.setMemberRole(BUSINESS_A,BUSINESS_B,'owner'),/non-owner role/);
 await assert.rejects(api.removeMember(BUSINESS_A,'not-a-uuid'),/valid business or invitation ID/);
 assert.equal(mock.calls.length,2);
});

test('invitation email rate limiting surfaces code and retry delay from the function response',async()=>{
 const client={rpc:async()=>({data:null}),functions:{invoke:async()=>({data:null,error:{
  message:'Edge Function returned a non-2xx status code',
  context:{clone:()=>({json:async()=>({error:'Too many invitation emails were sent. Please try again later.',code:'invitation_rate_limited',retry_after_seconds:3600,sends_remaining:0})})}
 }})}};
 await assert.rejects(shared.create(client).sendInvitationEmail(INVITE,'google-token'),error=>{
  assert.equal(error.name,'BusinessInvitationEmailError');
  assert.equal(error.code,'invitation_rate_limited');
  assert.equal(error.retryAfterSeconds,3600);
  assert.match(error.message,/Too many invitation emails/);
  return true;
 });
});

test('invitation email send passes the Google token header and returns the result',async()=>{
 let seen=null;
 const client={rpc:async()=>({data:null}),functions:{invoke:async(name,options)=>{seen={name,options};return {data:{sent:true},error:null}}}};
 const result=await shared.create(client).sendInvitationEmail(INVITE,'google-token');
 assert.deepEqual(result,{sent:true});
 assert.equal(seen.name,'send-business-invitation');
 assert.deepEqual(seen.options.body,{invitation_id:INVITE});
 assert.equal(seen.options.headers['x-google-access-token'],'google-token');
});
