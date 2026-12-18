-- Invitation email send rate limiting and sent-tracking (review finding S4).
--
-- Depends on 20261130200000_shared_business_workspaces.sql (invitations,
-- membership) and 20261217120000_business_invitation_email.sql (the
-- edge-function delivery RPC). Like those migrations, this file must not be
-- applied to the hosted project until the live schema and migration history
-- have been reconciled (review item S1). The change is additive: new columns
-- with defaults, one new RPC, and two extra columns on the invitation list
-- RPC, so the previously deployed edge function and client keep working
-- until the updated function is deployed.
--
-- Limits (constants in mt_claim_business_invitation_email_send):
--   * at most 3 send attempts per invitation per rolling 24-hour window;
--   * at least 60 seconds between send attempts for the same invitation.
-- A claim counts the attempt even if the subsequent Gmail send fails. The
-- abuse this guards against is an authorized owner/admin spamming an invitee
-- or burning the app Gmail quota, so a release-on-failure path would be a
-- bypass. Gmail failures are rare, the cooldown is short, and the window
-- resets, so counting attempts is the safe trade-off.

alter table private.mt_business_invitations
  add column if not exists email_sent_count integer not null default 0
    check (email_sent_count >= 0),
  add column if not exists email_send_window_started_at timestamptz,
  add column if not exists last_email_sent_at timestamptz;

comment on column private.mt_business_invitations.email_sent_count is
  'Invitation email send attempts claimed in the current rolling 24-hour window.';
comment on column private.mt_business_invitations.last_email_sent_at is
  'When the most recent invitation email send was claimed.';

-- Atomically claim one invitation-email send slot for the caller.
-- The edge function calls this with the caller's JWT (anon key, no service
-- role) immediately before sending. Authorization mirrors
-- mt_get_business_invitation_email: only a pending invitation and an
-- owner/admin caller; every other case raises the same 42501 so invitation
-- existence is not leaked. Rate limiting is reported as a result row
-- (claimed=false) so the function can answer HTTP 429 with a retry delay.
create or replace function public.mt_claim_business_invitation_email_send(
  p_invitation_id uuid
)
returns table (
  claimed boolean,
  retry_after_seconds integer,
  sends_remaining integer,
  last_email_sent_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Rate-limit constants: 3 attempts per rolling 24 hours, 60s cooldown.
  c_max_sends constant integer := 3;
  c_window constant interval := interval '24 hours';
  c_cooldown constant interval := interval '60 seconds';
  v_actor uuid := auth.uid();
  v_invite private.mt_business_invitations%rowtype;
  v_actor_role text;
  v_now timestamptz := now();
  v_retry_after integer;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  -- Row lock serializes concurrent claims for the same invitation, so two
  -- simultaneous sends cannot both pass the cooldown/cap checks.
  select i.* into v_invite
  from private.mt_business_invitations i
  where i.invitation_id = p_invitation_id
  for update;

  if not found
     or v_invite.accepted_at is not null
     or v_invite.revoked_at is not null
     or v_invite.expires_at <= v_now then
    raise exception 'Invitation is unavailable' using errcode = '42501';
  end if;

  v_actor_role := private.mt_business_role(v_invite.business_id);
  if v_actor_role is null or v_actor_role not in ('owner','admin') then
    raise exception 'Insufficient business permission' using errcode = '42501';
  end if;

  -- Roll the window forward once it has fully elapsed.
  if v_invite.email_send_window_started_at is null
     or v_invite.email_send_window_started_at + c_window <= v_now then
    v_invite.email_sent_count := 0;
    v_invite.email_send_window_started_at := v_now;
  end if;

  if v_invite.last_email_sent_at is not null
     and v_invite.last_email_sent_at + c_cooldown > v_now then
    v_retry_after := ceil(extract(epoch from
      (v_invite.last_email_sent_at + c_cooldown - v_now)))::integer;
    return query select false, greatest(v_retry_after, 1),
      greatest(c_max_sends - v_invite.email_sent_count, 0),
      v_invite.last_email_sent_at;
    return;
  end if;

  if v_invite.email_sent_count >= c_max_sends then
    v_retry_after := ceil(extract(epoch from
      (v_invite.email_send_window_started_at + c_window - v_now)))::integer;
    return query select false, greatest(v_retry_after, 1), 0,
      v_invite.last_email_sent_at;
    return;
  end if;

  update private.mt_business_invitations i
  set email_sent_count = v_invite.email_sent_count + 1,
      email_send_window_started_at = v_invite.email_send_window_started_at,
      last_email_sent_at = v_now
  where i.invitation_id = p_invitation_id;

  insert into public.mt_audit_events(
    business_id,actor_id,event_type,entity_type,entity_id,details
  ) values (
    v_invite.business_id,v_actor,'business.invitation.email_send_claimed',
    'business_invitation',p_invitation_id,
    jsonb_build_object(
      'email',v_invite.email,
      'send_count',v_invite.email_sent_count + 1,
      'sends_remaining',c_max_sends - v_invite.email_sent_count - 1
    )
  );

  return query select true, 0,
    c_max_sends - v_invite.email_sent_count - 1, v_now;
end
$$;

revoke all on function public.mt_claim_business_invitation_email_send(uuid)
  from public,anon;
grant execute on function public.mt_claim_business_invitation_email_send(uuid)
  to authenticated;

-- Expose sent-tracking to owner/admin invitation lists (no token exposure).
-- The return type gains two columns, so the old function must be dropped
-- first; CREATE OR REPLACE cannot change a return type.
drop function if exists public.mt_list_business_invitations(uuid);
create function public.mt_list_business_invitations(p_business_id uuid)
returns table (
  invitation_id uuid,
  email text,
  role text,
  created_at timestamptz,
  expires_at timestamptz,
  accepted_at timestamptz,
  revoked_at timestamptz,
  email_sent_count integer,
  last_email_sent_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  v_role := private.mt_business_role(p_business_id);
  if v_role is null or v_role not in ('owner','admin') then
    raise exception 'Insufficient business permission' using errcode = '42501';
  end if;

  return query
  select i.invitation_id,i.email,i.role,i.created_at,i.expires_at,
         i.accepted_at,i.revoked_at,i.email_sent_count,i.last_email_sent_at
  from private.mt_business_invitations i
  where i.business_id=p_business_id
  order by i.created_at desc,i.invitation_id;
end
$$;

revoke all on function public.mt_list_business_invitations(uuid) from public,anon;
grant execute on function public.mt_list_business_invitations(uuid) to authenticated;
