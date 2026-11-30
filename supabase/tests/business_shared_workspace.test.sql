-- Shared business workspaces: membership, invitation, role and CAS tests.
-- Run only against the disposable local Supabase database.
begin;
select extensions.plan(26);

create temporary table mt_shared_workspace_context (
  user_owner uuid not null,
  user_bookkeeper uuid not null,
  user_viewer uuid not null,
  user_admin uuid not null,
  user_other uuid not null,
  user_revoked uuid not null,
  user_expired uuid not null,
  business_id uuid,
  other_business_id uuid
) on commit drop;

insert into mt_shared_workspace_context
values (
  gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),
  gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),null,null
);

insert into auth.users(
  id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,
  email_confirmed_at,created_at,updated_at
)
select user_owner,'authenticated','authenticated','owner-shared@example.test','','{}'::jsonb,'{}'::jsonb,now(),now(),now()
from mt_shared_workspace_context;
insert into auth.users(
  id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,
  email_confirmed_at,created_at,updated_at
)
select user_bookkeeper,'authenticated','authenticated','bookkeeper-shared@example.test','','{}'::jsonb,'{}'::jsonb,now(),now(),now()
from mt_shared_workspace_context;
insert into auth.users(
  id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,
  email_confirmed_at,created_at,updated_at
)
select user_viewer,'authenticated','authenticated','viewer-shared@example.test','','{}'::jsonb,'{}'::jsonb,now(),now(),now()
from mt_shared_workspace_context;
insert into auth.users(
  id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,
  email_confirmed_at,created_at,updated_at
)
select user_admin,'authenticated','authenticated','admin-shared@example.test','','{}'::jsonb,'{}'::jsonb,now(),now(),now()
from mt_shared_workspace_context;
insert into auth.users(
  id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,
  email_confirmed_at,created_at,updated_at
)
select user_other,'authenticated','authenticated','other-shared@example.test','','{}'::jsonb,'{}'::jsonb,now(),now(),now()
from mt_shared_workspace_context;
insert into auth.users(
  id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,
  email_confirmed_at,created_at,updated_at
)
select user_revoked,'authenticated','authenticated','revoked-shared@example.test','','{}'::jsonb,'{}'::jsonb,now(),now(),now()
from mt_shared_workspace_context;
insert into auth.users(
  id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,
  email_confirmed_at,created_at,updated_at
)
select user_expired,'authenticated','authenticated','expired-shared@example.test','','{}'::jsonb,'{}'::jsonb,now(),now(),now()
from mt_shared_workspace_context;

select set_config('request.jwt.claim.sub',user_owner::text,true)
from mt_shared_workspace_context;
update mt_shared_workspace_context
set business_id=public.mt_get_or_create_workspace_business('Shared business test','ILS');

select extensions.ok(
  (select business_id is not null from mt_shared_workspace_context),
  'the owner workspace has a relational business'
);
select extensions.is(
  public.mt_get_or_create_workspace_business('Ignored rename','ILS')::text,
  (select business_id::text from mt_shared_workspace_context),
  'the existing owner workspace link remains idempotent'
);

insert into public.mt_business_workspace_data(user_id,payload,revision,updated_at)
select user_owner,
  '{"profile":{"name":"Legacy owner business"},"data":{"entries":[]}}'::jsonb,
  4,now()-interval '1 day'
from mt_shared_workspace_context;
select extensions.ok(
  exists(
    select 1 from public.mt_initialize_shared_business_workspace(
      (select business_id from mt_shared_workspace_context)
    ) x where x.revision=4 and x.migrated_legacy
  ),
  'the verified owner can initialize the shared snapshot from their legacy cloud data'
);
select extensions.is(
  (select count(*)::integer from public.mt_list_my_businesses()),
  1,
  'the owner can list the businesses they belong to'
);

select set_config(
  'test.bookkeeper_token',
  (select invite_token::text
   from public.mt_create_business_invitation(
     (select business_id from mt_shared_workspace_context),
     'bookkeeper-shared@example.test','bookkeeper'
   )),
  true
);
select extensions.ok(
  current_setting('test.bookkeeper_token') is not null,
  'an owner can create a bookkeeper invitation'
);
select extensions.throws_ok(
  $$select * from public.mt_create_business_invitation((select business_id from mt_shared_workspace_context),'bookkeeper-shared@example.test','bookkeeper')$$,
  '23505',
  'A pending invitation already exists for this email',
  'a duplicate pending invitation is rejected'
);

select set_config('request.jwt.claim.sub',user_viewer::text,true)
from mt_shared_workspace_context;
select extensions.throws_ok(
  $$select public.mt_accept_business_invitation(current_setting('test.bookkeeper_token')::uuid)$$,
  '42501',
  'Invitation email does not match the signed-in account',
  'an invitation cannot be accepted by a different verified email'
);

select set_config('request.jwt.claim.sub',user_bookkeeper::text,true)
from mt_shared_workspace_context;
select extensions.is(
  public.mt_accept_business_invitation(current_setting('test.bookkeeper_token')::uuid)::text,
  (select business_id::text from mt_shared_workspace_context),
  'the invited user joins the business after matching the verified email'
);
select extensions.is(
  (select role from public.mt_business_members
   where business_id=(select business_id from mt_shared_workspace_context)
     and user_id=(select user_bookkeeper from mt_shared_workspace_context)),
  'bookkeeper',
  'the invitation assigns only the approved role'
);
select set_config('request.jwt.claim.sub',user_owner::text,true)
from mt_shared_workspace_context;
select extensions.ok(
  exists(
    select 1 from public.mt_list_business_members(
      (select business_id from mt_shared_workspace_context)
    ) m where m.user_id=(select user_bookkeeper from mt_shared_workspace_context)
      and m.email='bookkeeper-shared@example.test' and m.role='bookkeeper'
  ),
  'authorized owners can view the member directory'
);
select set_config('request.jwt.claim.sub',user_bookkeeper::text,true)
from mt_shared_workspace_context;
select extensions.is(
  (select count(*)::integer from public.mt_list_my_businesses()),
  1,
  'a newly invited member can list their shared business'
);

select extensions.is(
  public.mt_save_business_workspace(
    (select business_id from mt_shared_workspace_context),
    '{"profile":{"name":"Shared Company"},"data":{"entries":[]}}'::jsonb,
    4
  ),
  5,
  'a bookkeeper can create the shared workspace snapshot'
);
select extensions.ok(
  exists(
    select 1 from public.mt_load_business_workspace(
      (select business_id from mt_shared_workspace_context)
    ) s
    where s.revision=5 and s.payload->'profile'->>'name'='Shared Company'
  ),
  'a bookkeeper can read the shared workspace snapshot'
);
select extensions.throws_ok(
  $$select * from public.mt_create_business_invitation((select business_id from mt_shared_workspace_context),'no-invite@example.test','viewer')$$,
  '42501',
  'Insufficient business permission',
  'a bookkeeper cannot invite other employees'
);
select extensions.throws_ok(
  $$select public.mt_save_business_workspace((select business_id from mt_shared_workspace_context),'{"profile":{"name":"stale"}}'::jsonb,4)$$,
  '40001',
  'Workspace changed on another device. Reload before saving again.',
  'a stale snapshot revision cannot overwrite another member update'
);

select set_config('request.jwt.claim.sub',user_owner::text,true)
from mt_shared_workspace_context;
select set_config(
  'test.viewer_token',
  (select invite_token::text
   from public.mt_create_business_invitation(
     (select business_id from mt_shared_workspace_context),
     'viewer-shared@example.test','viewer'
   )),
  true
);

select set_config('request.jwt.claim.sub',user_viewer::text,true)
from mt_shared_workspace_context;
select extensions.is(
  public.mt_accept_business_invitation(current_setting('test.viewer_token')::uuid)::text,
  (select business_id::text from mt_shared_workspace_context),
  'the invited viewer joins the shared business'
);
select extensions.ok(
  exists(
    select 1 from public.mt_load_business_workspace(
      (select business_id from mt_shared_workspace_context)
    ) s where s.revision=5
  ),
  'a viewer can read the shared workspace'
);
select extensions.throws_ok(
  $$select public.mt_save_business_workspace((select business_id from mt_shared_workspace_context),'{"profile":{"name":"viewer write"}}'::jsonb,1)$$,
  '42501',
  'Insufficient business permission',
  'a viewer cannot modify shared business data'
);

select set_config('request.jwt.claim.sub',user_owner::text,true)
from mt_shared_workspace_context;
select set_config(
  'test.admin_token',
  (select invite_token::text
   from public.mt_create_business_invitation(
     (select business_id from mt_shared_workspace_context),
     'admin-shared@example.test','admin'
   )),
  true
);
select set_config('request.jwt.claim.sub',user_admin::text,true)
from mt_shared_workspace_context;
select extensions.is(
  public.mt_accept_business_invitation(current_setting('test.admin_token')::uuid)::text,
  (select business_id::text from mt_shared_workspace_context),
  'the owner can explicitly invite an administrator'
);
select extensions.is(
  (select role from public.mt_business_members
   where business_id=(select business_id from mt_shared_workspace_context)
     and user_id=(select user_admin from mt_shared_workspace_context)),
  'admin',
  'the administrator role is assigned only through an owner invitation'
);
select extensions.throws_ok(
  $$select * from public.mt_create_business_invitation((select business_id from mt_shared_workspace_context),'another-admin@example.test','admin')$$,
  '42501',
  'Only the business owner can invite an administrator',
  'an administrator cannot grant the administrator role'
);

select set_config('request.jwt.claim.sub',user_other::text,true)
from mt_shared_workspace_context;
update mt_shared_workspace_context
set other_business_id=public.mt_get_or_create_workspace_business('Other private business','ILS');
select extensions.throws_ok(
  $$select * from public.mt_load_business_workspace((select business_id from mt_shared_workspace_context))$$,
  '42501',
  'Insufficient business permission',
  'a member of another business cannot read this shared workspace'
);

select set_config('request.jwt.claim.sub',user_owner::text,true)
from mt_shared_workspace_context;
select set_config(
  'test.revoked_invite',
  (select invitation_id::text||'|'||invite_token::text
   from public.mt_create_business_invitation(
     (select business_id from mt_shared_workspace_context),
     'revoked-shared@example.test','viewer'
   )),
  true
);
select public.mt_revoke_business_invitation(split_part(current_setting('test.revoked_invite'),'|',1)::uuid);
select set_config('request.jwt.claim.sub',user_revoked::text,true)
from mt_shared_workspace_context;
select extensions.throws_ok(
  $$select public.mt_accept_business_invitation(split_part(current_setting('test.revoked_invite'),'|',2)::uuid)$$,
  '42501',
  'Invitation is unavailable',
  'a revoked invitation cannot be accepted'
);

select set_config('request.jwt.claim.sub',user_owner::text,true)
from mt_shared_workspace_context;
select set_config(
  'test.expired_invite',
  (select invitation_id::text||'|'||invite_token::text
   from public.mt_create_business_invitation(
     (select business_id from mt_shared_workspace_context),
     'expired-shared@example.test','viewer'
   )),
  true
);
update private.mt_business_invitations
set created_at=now()-interval '8 days',
    expires_at=now()-interval '1 minute'
where invitation_id=split_part(current_setting('test.expired_invite'),'|',1)::uuid;
select set_config('request.jwt.claim.sub',user_expired::text,true)
from mt_shared_workspace_context;
select extensions.throws_ok(
  $$select public.mt_accept_business_invitation(split_part(current_setting('test.expired_invite'),'|',2)::uuid)$$,
  '22023',
  'Invitation has expired',
  'an expired invitation cannot be accepted'
);

select extensions.ok(
  not has_table_privilege('authenticated','private.mt_business_workspace_snapshots','SELECT')
  and not has_table_privilege('authenticated','private.mt_business_workspace_snapshots','INSERT')
  and not has_table_privilege('authenticated','private.mt_business_invitations','SELECT'),
  'authenticated users cannot directly access private shared workspace or invitation tables'
);
select extensions.ok(
  not has_function_privilege('anon','public.mt_create_business_invitation(uuid,text,text)','EXECUTE')
  and not has_function_privilege('anon','public.mt_accept_business_invitation(uuid)','EXECUTE')
  and not has_function_privilege('anon','public.mt_save_business_workspace(uuid,jsonb,integer)','EXECUTE'),
  'anonymous users cannot execute invitation or shared workspace RPCs'
);

select * from extensions.finish();
rollback;
