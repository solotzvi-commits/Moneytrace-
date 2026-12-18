-- Invitation email send rate limiting and sent-tracking tests (S4).
-- Run only against the disposable local Supabase database.
begin;
select extensions.plan(16);

create temporary table mt_rate_context (
  user_owner uuid not null,
  user_admin uuid not null,
  user_bookkeeper uuid not null,
  user_outsider uuid not null,
  business_id uuid,
  invite_pending uuid,
  invite_accepted uuid,
  invite_revoked uuid,
  invite_expired uuid
) on commit drop;

insert into mt_rate_context
values (gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),
        null,null,null,null,null);

insert into auth.users(
  id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,
  email_confirmed_at,created_at,updated_at
)
select u.id,'authenticated','authenticated',u.email,'','{}'::jsonb,'{}'::jsonb,now(),now(),now()
from (
  select user_owner as id,'owner-rate@example.test' as email from mt_rate_context
  union all select user_admin,'admin-rate@example.test' from mt_rate_context
  union all select user_bookkeeper,'bookkeeper-rate@example.test' from mt_rate_context
  union all select user_outsider,'outsider-rate@example.test' from mt_rate_context
) u;

select set_config('request.jwt.claim.sub',user_owner::text,true)
from mt_rate_context;
update mt_rate_context
set business_id=public.mt_get_or_create_workspace_business('Rate limit test','ILS');

insert into public.mt_business_members(business_id,user_id,role)
select business_id,user_admin,'admin' from mt_rate_context
union all select business_id,user_bookkeeper,'bookkeeper' from mt_rate_context;

with ins as (
  insert into private.mt_business_invitations(business_id,email,role,created_by)
  select business_id,'pending-rate@example.test','viewer',user_owner
  from mt_rate_context
  returning invitation_id
)
update mt_rate_context set invite_pending=(select invitation_id from ins);

with ins as (
  insert into private.mt_business_invitations(
    business_id,email,role,created_by,accepted_by,accepted_at
  )
  select business_id,'accepted-rate@example.test','viewer',user_owner,user_bookkeeper,now()
  from mt_rate_context
  returning invitation_id
)
update mt_rate_context set invite_accepted=(select invitation_id from ins);

with ins as (
  insert into private.mt_business_invitations(
    business_id,email,role,created_by,revoked_by,revoked_at
  )
  select business_id,'revoked-rate@example.test','viewer',user_owner,user_owner,now()
  from mt_rate_context
  returning invitation_id
)
update mt_rate_context set invite_revoked=(select invitation_id from ins);

with ins as (
  insert into private.mt_business_invitations(
    business_id,email,role,created_by,created_at,expires_at
  )
  select business_id,'expired-rate@example.test','viewer',user_owner,
         now()-interval '8 days',now()-interval '1 day'
  from mt_rate_context
  returning invitation_id
)
update mt_rate_context set invite_expired=(select invitation_id from ins);

-- First claim succeeds and reports the remaining quota.
select extensions.is(
  (select claimed from public.mt_claim_business_invitation_email_send(
     (select invite_pending from mt_rate_context))),
  true,
  'the first send claim succeeds'
);
select extensions.is(
  (select email_sent_count from private.mt_business_invitations
   where invitation_id=(select invite_pending from mt_rate_context)),
  1,
  'the claim is recorded as sent-tracking'
);

-- Immediate resend is blocked by the 60-second cooldown.
select extensions.is(
  (select claimed from public.mt_claim_business_invitation_email_send(
     (select invite_pending from mt_rate_context))),
  false,
  'an immediate resend is blocked by the cooldown'
);
select extensions.ok(
  (select retry_after_seconds between 1 and 60
   from public.mt_claim_business_invitation_email_send(
     (select invite_pending from mt_rate_context))),
  'the cooldown reports a retry delay of at most 60 seconds'
);

-- Backdating the last send past the cooldown lets claims proceed until the
-- 3-per-24-hours cap is reached.
update private.mt_business_invitations
set last_email_sent_at=now()-interval '61 seconds'
where invitation_id=(select invite_pending from mt_rate_context);
select extensions.is(
  (select sends_remaining from public.mt_claim_business_invitation_email_send(
     (select invite_pending from mt_rate_context))),
  1,
  'a claim after the cooldown succeeds with one send remaining'
);
update private.mt_business_invitations
set last_email_sent_at=now()-interval '61 seconds'
where invitation_id=(select invite_pending from mt_rate_context);
select extensions.is(
  (select sends_remaining from public.mt_claim_business_invitation_email_send(
     (select invite_pending from mt_rate_context))),
  0,
  'the third claim in the window succeeds with none remaining'
);
update private.mt_business_invitations
set last_email_sent_at=now()-interval '61 seconds'
where invitation_id=(select invite_pending from mt_rate_context);
select extensions.is(
  (select claimed from public.mt_claim_business_invitation_email_send(
     (select invite_pending from mt_rate_context))),
  false,
  'a fourth claim inside 24 hours is blocked by the cap'
);

-- Once the rolling window elapses, the quota resets.
update private.mt_business_invitations
set email_send_window_started_at=now()-interval '25 hours',
    last_email_sent_at=now()-interval '61 seconds'
where invitation_id=(select invite_pending from mt_rate_context);
select extensions.is(
  (select sends_remaining from public.mt_claim_business_invitation_email_send(
     (select invite_pending from mt_rate_context))),
  2,
  'the quota resets after the rolling 24-hour window'
);

-- Admins may claim; bookkeepers and outsiders may not.
update private.mt_business_invitations
set last_email_sent_at=now()-interval '61 seconds'
where invitation_id=(select invite_pending from mt_rate_context);
select set_config('request.jwt.claim.sub',user_admin::text,true)
from mt_rate_context;
select extensions.is(
  (select claimed from public.mt_claim_business_invitation_email_send(
     (select invite_pending from mt_rate_context))),
  true,
  'an admin can claim a send'
);
select set_config('request.jwt.claim.sub',user_bookkeeper::text,true)
from mt_rate_context;
select extensions.throws_ok(
  $$select public.mt_claim_business_invitation_email_send(
      (select invite_pending from mt_rate_context))$$,
  '42501',
  'Insufficient business permission',
  'a bookkeeper cannot claim a send'
);
select set_config('request.jwt.claim.sub',user_outsider::text,true)
from mt_rate_context;
select extensions.throws_ok(
  $$select public.mt_claim_business_invitation_email_send(
      (select invite_pending from mt_rate_context))$$,
  '42501',
  'Insufficient business permission',
  'an outsider cannot claim a send'
);

-- Final-state and unknown invitations are indistinguishable from forbidden.
select set_config('request.jwt.claim.sub',user_owner::text,true)
from mt_rate_context;
select extensions.throws_ok(
  $$select public.mt_claim_business_invitation_email_send(
      (select invite_accepted from mt_rate_context))$$,
  '42501',
  'Invitation is unavailable',
  'an accepted invitation cannot be sent again'
);
select extensions.throws_ok(
  $$select public.mt_claim_business_invitation_email_send(
      (select invite_revoked from mt_rate_context))$$,
  '42501',
  'Invitation is unavailable',
  'a revoked invitation cannot be sent'
);
select extensions.throws_ok(
  $$select public.mt_claim_business_invitation_email_send(
      (select invite_expired from mt_rate_context))$$,
  '42501',
  'Invitation is unavailable',
  'an expired invitation cannot be sent'
);

-- Sent-tracking is visible to managers through the list RPC, and the claim
-- RPC is not executable by anon.
select extensions.ok(
  (select email_sent_count > 0 and last_email_sent_at is not null
   from public.mt_list_business_invitations(
     (select business_id from mt_rate_context))
   where invitation_id=(select invite_pending from mt_rate_context)),
  'the invitation list exposes sent count and last sent time'
);
select extensions.ok(
  not has_function_privilege(
    'anon',
    'public.mt_claim_business_invitation_email_send(uuid)',
    'execute'
  )
  and has_function_privilege(
    'authenticated',
    'public.mt_claim_business_invitation_email_send(uuid)',
    'execute'
  ),
  'only authenticated callers can execute the claim RPC'
);

select * from extensions.finish();
rollback;
