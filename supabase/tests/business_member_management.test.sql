-- Member removal/role management and workspace payload validation tests.
-- Run only against the disposable local Supabase database.
begin;
select extensions.plan(24);

create temporary table mt_member_context (
  user_owner uuid not null,
  user_admin uuid not null,
  user_admin2 uuid not null,
  user_bookkeeper uuid not null,
  user_viewer uuid not null,
  business_id uuid
) on commit drop;

insert into mt_member_context
values (gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),null);

insert into auth.users(
  id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,
  email_confirmed_at,created_at,updated_at
)
select u.id,'authenticated','authenticated',u.email,'','{}'::jsonb,'{}'::jsonb,now(),now(),now()
from (
  select user_owner as id,'owner-member@example.test' as email from mt_member_context
  union all select user_admin,'admin-member@example.test' from mt_member_context
  union all select user_admin2,'admin2-member@example.test' from mt_member_context
  union all select user_bookkeeper,'bookkeeper-member@example.test' from mt_member_context
  union all select user_viewer,'viewer-member@example.test' from mt_member_context
) u;

select set_config('request.jwt.claim.sub',user_owner::text,true)
from mt_member_context;
update mt_member_context
set business_id=public.mt_get_or_create_workspace_business('Member management test','ILS');

select extensions.ok(
  (select business_id is not null from mt_member_context),
  'the owner workspace has a relational business'
);

insert into public.mt_business_members(business_id,user_id,role)
select business_id,user_admin,'admin' from mt_member_context
union all select business_id,user_admin2,'admin' from mt_member_context
union all select business_id,user_bookkeeper,'bookkeeper' from mt_member_context
union all select business_id,user_viewer,'viewer' from mt_member_context;

-- A still-pending invitation for the bookkeeper's email; removal must
-- revoke it so the removed member cannot rejoin through it.
insert into private.mt_business_invitations(business_id,email,role,created_by)
select business_id,'bookkeeper-member@example.test','viewer',user_owner
from mt_member_context;

-- Payload validation (S3), exercised as a writer-role member.
select set_config('request.jwt.claim.sub',user_bookkeeper::text,true)
from mt_member_context;
select extensions.is(
  public.mt_save_business_workspace(
    (select business_id from mt_member_context),
    '{"profile":{"name":"הקפה של צבי","type":"food","vat":18,"modules":["dashboard","inventory"]},"data":{"products":[{"id":"p1","name":"קפה","stock":5,"price":12.5}],"entries":[{"id":"e1","kind":"income","title":"מכירה","amount":100}],"staff":[{"id":"s1","name":"דנה","hours":8,"rate":50}]}}'::jsonb,
    0
  ),
  1,
  'a representative valid payload with Hebrew strings is accepted'
);
select extensions.throws_ok(
  $$select public.mt_save_business_workspace((select business_id from mt_member_context),'{"profile":{"name":"x"},"data":{"products":[{"id":"p1","stock":"<img src=x onerror=alert(1)>"}]}}'::jsonb,1)$$,
  '22023',
  'Invalid business workspace payload: products.stock must be a number',
  'a string in a numeric product field is rejected'
);
select extensions.throws_ok(
  $$select public.mt_save_business_workspace((select business_id from mt_member_context),'{"profile":{"name":"x","vat":"18"},"data":{}}'::jsonb,1)$$,
  '22023',
  'Invalid business workspace payload: profile.vat must be a number',
  'a string profile.vat is rejected'
);
select extensions.throws_ok(
  $$select public.mt_save_business_workspace((select business_id from mt_member_context),'{"profile":{"name":"x"},"data":{"entries":{"amount":1}}}'::jsonb,1)$$,
  '22023',
  'Invalid business workspace payload: entries must be an array of at most 10000 records',
  'a non-array collection is rejected'
);
select extensions.is(
  public.mt_save_business_workspace(
    (select business_id from mt_member_context),
    '{"profile":{"name":"הקפה"},"data":{"entries":[]},"futureSection":{"enabled":true}}'::jsonb,
    1
  ),
  2,
  'unknown top-level keys are allowed for forward compatibility'
);

-- Admin limits mirror the invitation rules.
select set_config('request.jwt.claim.sub',user_admin::text,true)
from mt_member_context;
select extensions.throws_ok(
  $$select public.mt_remove_business_member((select business_id from mt_member_context),(select user_admin2 from mt_member_context))$$,
  '42501',
  'Only the business owner can remove an administrator',
  'an admin cannot remove another admin'
);
select extensions.throws_ok(
  $$select public.mt_set_business_member_role((select business_id from mt_member_context),(select user_viewer from mt_member_context),'admin')$$,
  '42501',
  'Only the business owner can manage administrator roles',
  'an admin cannot grant the admin role'
);
select extensions.throws_ok(
  $$select public.mt_set_business_member_role((select business_id from mt_member_context),(select user_admin2 from mt_member_context),'viewer')$$,
  '42501',
  'Only the business owner can manage administrator roles',
  'an admin cannot demote another admin'
);
select extensions.throws_ok(
  $$select public.mt_remove_business_member((select business_id from mt_member_context),(select user_owner from mt_member_context))$$,
  '42501',
  'The business owner cannot be removed',
  'the owner cannot be removed'
);
select extensions.throws_ok(
  $$select public.mt_set_business_member_role((select business_id from mt_member_context),(select user_admin from mt_member_context),'viewer')$$,
  '42501',
  'You cannot change your own business role',
  'self-demotion is rejected'
);

select set_config('request.jwt.claim.sub',user_owner::text,true)
from mt_member_context;
select extensions.throws_ok(
  $$select public.mt_remove_business_member((select business_id from mt_member_context),(select user_owner from mt_member_context))$$,
  '42501',
  'You cannot remove yourself from the business',
  'owner self-removal is rejected'
);

select set_config('request.jwt.claim.sub',user_bookkeeper::text,true)
from mt_member_context;
select extensions.throws_ok(
  $$select public.mt_remove_business_member((select business_id from mt_member_context),(select user_viewer from mt_member_context))$$,
  '42501',
  'Insufficient business permission',
  'a bookkeeper cannot remove members'
);

-- Permitted role changes.
select set_config('request.jwt.claim.sub',user_admin::text,true)
from mt_member_context;
select public.mt_set_business_member_role(
  (select business_id from mt_member_context),
  (select user_viewer from mt_member_context),
  'bookkeeper'
);
select extensions.is(
  (select role from public.mt_business_members
   where business_id=(select business_id from mt_member_context)
     and user_id=(select user_viewer from mt_member_context)),
  'bookkeeper',
  'an admin can promote a viewer to bookkeeper'
);
select extensions.ok(
  exists(
    select 1 from public.mt_audit_events
    where business_id=(select business_id from mt_member_context)
      and event_type='business.member.role_changed'
      and entity_id=(select user_viewer from mt_member_context)
      and details->>'from_role'='viewer'
      and details->>'to_role'='bookkeeper'
  ),
  'a role change writes an audit event'
);

select set_config('request.jwt.claim.sub',user_owner::text,true)
from mt_member_context;
select public.mt_set_business_member_role(
  (select business_id from mt_member_context),
  (select user_admin2 from mt_member_context),
  'viewer'
);
select extensions.is(
  (select role from public.mt_business_members
   where business_id=(select business_id from mt_member_context)
     and user_id=(select user_admin2 from mt_member_context)),
  'viewer',
  'the owner can demote an admin'
);

-- Removal and its consequences.
select public.mt_remove_business_member(
  (select business_id from mt_member_context),
  (select user_bookkeeper from mt_member_context)
);
select extensions.is(
  (select count(*)::integer from public.mt_business_members
   where business_id=(select business_id from mt_member_context)
     and user_id=(select user_bookkeeper from mt_member_context)),
  0,
  'the owner can remove a member'
);
select extensions.ok(
  exists(
    select 1 from private.mt_business_invitations
    where business_id=(select business_id from mt_member_context)
      and email='bookkeeper-member@example.test'
      and revoked_at is not null
  ),
  'removal revokes pending invitations for the removed member email'
);
select extensions.ok(
  exists(
    select 1 from public.mt_audit_events
    where business_id=(select business_id from mt_member_context)
      and event_type='business.member.removed'
      and entity_id=(select user_bookkeeper from mt_member_context)
  ),
  'a removal writes an audit event'
);

select set_config('request.jwt.claim.sub',user_bookkeeper::text,true)
from mt_member_context;
select extensions.throws_ok(
  $$select * from public.mt_load_business_workspace((select business_id from mt_member_context))$$,
  '42501',
  'Insufficient business permission',
  'a removed member can no longer load the workspace'
);
select extensions.is(
  (select count(*)::integer from public.mt_list_my_businesses()),
  0,
  'a removed member no longer lists the business'
);

select set_config('request.jwt.claim.sub',user_owner::text,true)
from mt_member_context;
select extensions.throws_ok(
  $$select public.mt_remove_business_member((select business_id from mt_member_context),(select user_bookkeeper from mt_member_context))$$,
  'P0002',
  'Business member not found',
  'removing a non-member is rejected'
);
select extensions.throws_ok(
  $$select public.mt_set_business_member_role((select business_id from mt_member_context),(select user_viewer from mt_member_context),'owner')$$,
  '22023',
  'Invalid business member role',
  'the owner role cannot be granted through role change'
);
select extensions.ok(
  not has_function_privilege('anon','public.mt_remove_business_member(uuid,uuid)','EXECUTE')
  and not has_function_privilege('anon','public.mt_set_business_member_role(uuid,uuid,text)','EXECUTE'),
  'anonymous users cannot execute member management RPCs'
);

select * from extensions.finish();
rollback;
