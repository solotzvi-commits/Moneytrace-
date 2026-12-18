/* MONEYTRACE shared Business Mode RPC client.
   The server remains the authority for membership, role checks and revisions.
   This adapter deliberately never accesses private tables or service-role credentials. */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.MTBusinessSharedWorkspaces=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
 'use strict';

 const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 const ROLES=new Set(['owner','admin','accountant','bookkeeper','viewer']);
 const asRows=value=>Array.isArray(value)?value:value==null?[]:[value];
 const requiredId=value=>{
  const id=String(value||'').trim();
  if(!UUID.test(id))throw new TypeError('A valid business or invitation ID is required.');
  return id;
 };
 const revision=value=>{
  const number=Number(value);
  if(!Number.isSafeInteger(number)||number<0)throw new TypeError('A non-negative workspace revision is required.');
  return number;
 };
 const throwRpcError=(error,name)=>{
  if(!error)return;
  const wrapped=new Error(error.message||('MONEYTRACE RPC failed: '+name));
  wrapped.name='BusinessWorkspaceRpcError';
  wrapped.code=error.code||null;
  wrapped.details=error.details||null;
  wrapped.hint=error.hint||null;
  throw wrapped;
 };

 function create(client){
  if(!client||typeof client.rpc!=='function')throw new TypeError('An authenticated Supabase client is required.');
  async function rpc(name,args){
   const result=await client.rpc(name,args);
   throwRpcError(result?.error,name);
   return result?.data??null;
  }
  const businessInput=(name,currency)=>{
   const normalizedName=String(name||'').trim();
   const normalizedCurrency=String(currency||'ILS').trim().toUpperCase();
   if(normalizedName.length<1||normalizedName.length>160)throw new TypeError('Business name must contain 1 to 160 characters.');
   if(!/^[A-Z]{3}$/.test(normalizedCurrency))throw new TypeError('A three-letter currency code is required.');
   return {name:normalizedName,currency:normalizedCurrency};
  };
  return Object.freeze({
   async createBusiness(name,currency='ILS'){
    const input=businessInput(name,currency);
    return requiredId(await rpc('mt_create_business',{p_name:input.name,p_currency:input.currency}));
   },
   async deleteBusiness(businessId){
    return rpc('mt_delete_business',{p_business_id:requiredId(businessId)});
   },
   async getOrCreateLegacyBusiness(name,currency='ILS'){
    // One-time bridge for the original user-keyed workspace; the server makes this idempotent per user.
    const input=businessInput(name,currency);
    return requiredId(await rpc('mt_get_or_create_workspace_business',{p_name:input.name,p_currency:input.currency}));
   },
   async listBusinesses(){
    return asRows(await rpc('mt_list_my_businesses')).map(row=>({
     businessId:requiredId(row.business_id),
     name:String(row.name||''),
     currency:String(row.currency||'ILS').trim(),
     role:ROLES.has(row.role)?row.role:null,
     createdAt:row.created_at||null
    }));
   },
   async loadWorkspace(businessId){
    const rows=asRows(await rpc('mt_load_business_workspace',{p_business_id:requiredId(businessId)}));
    const row=rows[0]||null;
    return {
     payload:row?.payload&&typeof row.payload==='object'?row.payload:null,
     revision:row?revision(row.revision):0,
     updatedAt:row?.updated_at||null
    };
   },
   async initializeWorkspace(businessId){
    const rows=asRows(await rpc('mt_initialize_shared_business_workspace',{p_business_id:requiredId(businessId)}));
    const row=rows[0]||{};
    return {revision:revision(row.revision),migratedLegacy:row.migrated_legacy===true};
   },
   async saveWorkspace(businessId,payload,expectedRevision){
    if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new TypeError('A workspace snapshot object is required.');
    const saved=await rpc('mt_save_business_workspace',{
     p_business_id:requiredId(businessId),
     p_payload:payload,
     p_expected_revision:revision(expectedRevision)
    });
    const value=Array.isArray(saved)?saved[0]:saved;
    return revision(value);
   },
   async listMembers(businessId){
    return asRows(await rpc('mt_list_business_members',{p_business_id:requiredId(businessId)})).map(row=>({
     userId:String(row.user_id||''),
     email:String(row.email||''),
     role:ROLES.has(row.role)?row.role:null,
     joinedAt:row.joined_at||null
    }));
   },
   async listInvitations(businessId){
    // The server intentionally does not return invite_token from this RPC.
    return asRows(await rpc('mt_list_business_invitations',{p_business_id:requiredId(businessId)})).map(row=>({
     invitationId:requiredId(row.invitation_id),
     email:String(row.email||''),
     role:ROLES.has(row.role)?row.role:null,
     createdAt:row.created_at||null,
     expiresAt:row.expires_at||null,
     acceptedAt:row.accepted_at||null,
     revokedAt:row.revoked_at||null,
     emailSentCount:Number(row.email_sent_count)||0,
     lastEmailSentAt:row.last_email_sent_at||null
    }));
   },
   async createInvitation(businessId,email,role){
    const normalizedEmail=String(email||'').trim().toLowerCase();
    if(!normalizedEmail||!ROLES.has(role)||role==='owner')throw new TypeError('A valid invite email and non-owner role are required.');
    const rows=asRows(await rpc('mt_create_business_invitation',{
     p_business_id:requiredId(businessId),
     p_email:normalizedEmail,
     p_role:role
    }));
    const row=rows[0]||{};
    const token=requiredId(row.invite_token);
    return {invitationId:requiredId(row.invitation_id),token,expiresAt:row.expires_at||null};
   },
   async sendInvitationEmail(invitationId,googleAccessToken){
    const id=requiredId(invitationId);
    const token=String(googleAccessToken||'').trim();
    if(!token)throw new TypeError('Google email authorization is required.');
    const result=await client.functions.invoke('send-business-invitation',{body:{invitation_id:id},headers:{'x-google-access-token':token}});
    if(result?.error){
     // functions.invoke wraps non-2xx responses; the JSON body (including
     // the rate-limit code and retry delay) is on error.context.
     let payload=null;
     try{payload=await result.error.context?.clone?.().json()}catch{payload=null}
     const error=new Error(payload?.error||result.error.message||'Invitation email could not be sent.');
     error.name='BusinessInvitationEmailError';
     if(payload?.code){error.code=payload.code;}
     if(Number(payload?.retry_after_seconds)>0)error.retryAfterSeconds=Number(payload.retry_after_seconds);
     throw error;
    }
    return result?.data||null;
   },
   async acceptInvitation(token){
    return rpc('mt_accept_business_invitation',{p_invite_token:requiredId(token)});
   },
   async revokeInvitation(invitationId){
    return rpc('mt_revoke_business_invitation',{p_invitation_id:requiredId(invitationId)});
   },
   async removeMember(businessId,userId){
    return rpc('mt_remove_business_member',{
     p_business_id:requiredId(businessId),
     p_user_id:requiredId(userId)
    });
   },
   async setMemberRole(businessId,userId,role){
    if(!ROLES.has(role)||role==='owner')throw new TypeError('A valid non-owner role is required.');
    return rpc('mt_set_business_member_role',{
     p_business_id:requiredId(businessId),
     p_user_id:requiredId(userId),
     p_role:role
    });
   }
  });
 }

 function createInvitationUrl(baseUrl,token){
  const inviteToken=requiredId(token);
  let url;
  try{url=new URL(String(baseUrl||''));}catch{throw new TypeError('A valid app URL is required.');}
  if(url.protocol!=='https:'&&!(url.protocol==='http:'&&url.hostname==='localhost'))throw new TypeError('Invitation links must use HTTPS.');
  url.searchParams.set('mt_invite',inviteToken);
  return url.toString();
 }

 return Object.freeze({create,createInvitationUrl,isValidId:value=>UUID.test(String(value||''))});
});
