/* MONEYTRACE shared Business Mode RPC client.
   This adapter contains no direct table access; callers must gate it behind the shared-workspace release flag. */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.MTBusinessSharedWorkspace=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
 'use strict';
 const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 const ROLES=new Set(['owner','admin','accountant','bookkeeper','viewer']);
 const INVITABLE=new Set(['admin','accountant','bookkeeper','viewer']);
 const WRITERS=new Set(['owner','admin','accountant','bookkeeper']);
 function assertUuid(value,label){
  const id=String(value||'');
  if(!UUID.test(id))throw new TypeError((label||'ID')+' must be a valid UUID.');
  return id;
 }
 function assertClient(client){
  if(!client||typeof client.rpc!=='function')throw new TypeError('Supabase RPC client is unavailable.');
 }
 async function call(client,name,args){
  assertClient(client);
  const result=await client.rpc(name,args);
  if(result?.error)throw result.error;
  return result?.data;
 }
 function rows(value){
  if(value==null)return [];
  if(Array.isArray(value))return value;
  if(typeof value==='object')return [value];
  throw new Error('The shared business service returned an invalid row set.');
 }
 function requiredRow(value,label){
  const result=rows(value)[0];
  if(!result||typeof result!=='object')throw new Error(label+' was not returned by the shared business service.');
  return result;
 }
 function listBusinesses(client){
  return call(client,'mt_list_my_businesses',{}).then(value=>rows(value).map(row=>{
   const businessId=assertUuid(row.business_id,'Business ID');
   const role=String(row.role||'');
   if(!ROLES.has(role))throw new Error('The shared business service returned an unsupported membership role.');
   return {...row,business_id:businessId,role};
  }));
 }
 async function listMembers(client,businessId,role){
  assertUuid(businessId,'Business ID');
  if(!['owner','admin','accountant'].includes(String(role||'')))throw new Error('Your business role cannot view the member directory.');
  return rows(await call(client,'mt_list_business_members',{p_business_id:businessId})).map(row=>{
   const userId=assertUuid(row.user_id,'Member user ID');
   const memberRole=String(row.role||'');
   if(!ROLES.has(memberRole))throw new Error('The member directory contains an unsupported role.');
   return {...row,user_id:userId,role:memberRole};
  });
 }
 async function createInvitation(client,{businessId,email,role,actorRole}={}){
  assertUuid(businessId,'Business ID');
  const inviter=String(actorRole||'');
  if(!['owner','admin'].includes(inviter))throw new Error('Only a business owner or administrator can invite members.');
  const targetRole=String(role||'');
  if(!INVITABLE.has(targetRole))throw new TypeError('Choose a valid business invitation role.');
  if(inviter==='admin'&&targetRole==='admin')throw new Error('Only the business owner can invite an administrator.');
  const address=String(email||'').trim().toLowerCase();
  if(address.length<3||address.length>254||!/^\S+@\S+\.\S+$/.test(address))throw new TypeError('Enter a valid email address.');
  const row=requiredRow(await call(client,'mt_create_business_invitation',{
   p_business_id:businessId,p_email:address,p_role:targetRole
  }),'Invitation');
  return {
   invitation_id:assertUuid(row.invitation_id,'Invitation ID'),
   invite_token:assertUuid(row.invite_token,'Invitation token'),
   expires_at:String(row.expires_at||'')
  };
 }
 async function listInvitations(client,businessId,role){
  assertUuid(businessId,'Business ID');
  if(!['owner','admin'].includes(String(role||'')))throw new Error('Your business role cannot view invitations.');
  return rows(await call(client,'mt_list_business_invitations',{p_business_id:businessId})).map(row=>({
   ...row,
   invitation_id:assertUuid(row.invitation_id,'Invitation ID')
  }));
 }
 async function acceptInvitation(client,token){
  const result=await call(client,'mt_accept_business_invitation',{p_invite_token:assertUuid(token,'Invitation token')});
  return assertUuid(result,'Business ID');
 }
 async function revokeInvitation(client,invitationId){
  assertUuid(invitationId,'Invitation ID');
  await call(client,'mt_revoke_business_invitation',{p_invitation_id:invitationId});
  return {revoked:true};
 }
 async function loadWorkspace(client,businessId,role){
  assertUuid(businessId,'Business ID');
  if(!ROLES.has(String(role||'')))throw new Error('A valid business membership is required to load shared workspace data.');
  const row=rows(await call(client,'mt_load_business_workspace',{p_business_id:businessId}))[0];
  if(!row)return null;
  if(!row.payload||typeof row.payload!=='object'||Array.isArray(row.payload))throw new Error('The shared business workspace payload is invalid.');
  const revision=Number(row.revision);
  if(!Number.isSafeInteger(revision)||revision<1)throw new Error('The shared business workspace revision is invalid.');
  return {payload:row.payload,revision,updatedAt:row.updated_at||null};
 }
 async function saveWorkspace(client,businessId,payload,expectedRevision,role){
  assertUuid(businessId,'Business ID');
  if(!WRITERS.has(String(role||'')))throw new Error('Your business role is read-only.');
  if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new TypeError('A shared workspace object is required.');
  if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0)throw new TypeError('A valid expected workspace revision is required.');
  const result=await call(client,'mt_save_business_workspace',{
   p_business_id:businessId,p_payload:payload,p_expected_revision:expectedRevision
  });
  const revision=Number(result);
  if(!Number.isSafeInteger(revision)||revision<1)throw new Error('The shared business service did not acknowledge the saved revision.');
  return revision;
 }
 async function initializeLegacyWorkspace(client,businessId,role){
  assertUuid(businessId,'Business ID');
  if(String(role||'')!=='owner')throw new Error('Only the original business owner can initialize legacy workspace data.');
  const row=requiredRow(await call(client,'mt_initialize_shared_business_workspace',{p_business_id:businessId}),'Legacy workspace initialization');
  const revision=Number(row.revision);
  if(!Number.isSafeInteger(revision)||revision<0)throw new Error('The legacy workspace initializer returned an invalid revision.');
  return {revision,migratedLegacy:row.migrated_legacy===true};
 }
 return {
  ROLES:[...ROLES],WRITERS:[...WRITERS],
  listBusinesses,listMembers,createInvitation,listInvitations,acceptInvitation,revokeInvitation,
  loadWorkspace,saveWorkspace,initializeLegacyWorkspace
 };
});
