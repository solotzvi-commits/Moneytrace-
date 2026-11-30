-- Shared Business Mode workspace foundation.
--
-- This migration is intentionally local/branch-only. It depends on the unreleased
-- Stage A/Stage B relational accounting schema and must not be pushed to the hosted
-- Moneytrace project without a separate migration-history reconciliation and rollout.
--
-- The current one-user JSON workspace remains available for compatibility. For each
-- existing one-user business link, copy its acknowledged snapshot into the new
-- business-keyed store. New clients will use the RPCs below for shared data access.
--
-- Roles:
--   owner: full control, including inviting administrators
--   admin: manage ordinary membership and business operations
--   accountant: read the member directory and post/review accounting
--   bookkeeper: update operational workspace and post ordinary journal entries
--   viewer: read-only access
--
-- This slice provisions membership and shared storage only. The browser account
-- chooser and invitation delivery UI are a separate integration slice.

create table if not exists private.mt_business_workspace_snapshots (
  business_id uuid primary key
    references public.mt_businesses(id) on delete restrict,
  payload jsonb not null
    check (jsonb_typeof(payload) = 'object'),
  revision integer not null default 1
    check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mt_business_workspace_snapshot_size
    check (pg_column_size(payload) <= 1048576)
);

alter table private.mt_business_workspace_snapshots enable row level security;
revoke all on private.mt_business_workspace_snapshots from public, anon, authenticated;

comment on table private.mt_business_workspace_snapshots is
  'Canonical shared operational workspace snapshot keyed by business, accessed only through membership-checked RPCs.';

-- Preserve already-linked one-user workspaces when the shared store is introduced.
insert into private.mt_business_workspace_snapshots(
  business_id,payload,revision,created_at,updated_at
)
select
  l.business_id,
  w.payload,
  greatest(w.revision,1),
  w.updated_at,
  w.updated_at
from private.mt_workspace_business_links l
join public.mt_business_workspace_data w on w.user_id=l.user_id
on conflict (business_id) do nothing;

create table if not exists private.mt_business_invitations (
  invitation_id uuid primary key default pg_catalog.gen_random_uuid(),
  business_id uuid not null
    references public.mt_businesses(id) on delete restrict,
  email text not null
    check (email = lower(trim(email)) and length(email) between 3 and 254),
  role text not null
    check (role in ('admin','accountant','bookkeeper','viewer')),
  invite_token uuid not null unique default pg_catalog.gen_random_uuid(),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_by uuid references auth.users(id) on delete restrict,
  accepted_at timestamptz,
  revoked_by uuid references auth.users(id) on delete restrict,
  revoked_at timestamptz,
  constraint mt_business_invitation_final_state
    check (accepted_at is null or revoked_at is null),
  constraint mt_business_invitation_expiry
    check (expires_at > created_at)
);

create unique index if not exists mt_business_invitation_one_pending_email_idx
  on private.mt_business_invitations(business_id,email)
  where accepted_at is null and revoked_at is null;

create index if not exists mt_business_invitation_expiry_idx
  on private.mt_business_invitations(expires_at)
  where accepted_at is null and revoked_at is null;

alter table private.mt_business_invitations enable row level security;
revoke all on private.mt_business_invitations from public, anon, authenticated;

comment on table private.mt_business_invitations is
  'Private, expiring invitation tokens. Token values are returned only once to authorized business managers and never appear in list RPCs.';


create or replace function public.mt_initialize_shared_business_workspace(p_business_id uuid)
returns table (
  revision integer,
  migrated_legacy boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_link_business uuid;
  v_payload jsonb;
  v_legacy_revision integer;
  v_legacy_updated_at timestamptz;
  v_revision integer;
  v_migrated boolean := false;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  v_role := private.mt_business_role(p_business_id);
  if v_role<>'owner' then
    raise exception 'Only the original workspace owner can initialize legacy workspace data'
      using errcode = '42501';
  end if;

  select l.business_id into v_link_business
  from private.mt_workspace_business_links l
  where l.user_id=v_actor and l.business_id=p_business_id;
  if not found then
    raise exception 'Business does not match the signed-in owner workspace'
      using errcode = '42501';
  end if;

  select s.revision into v_revision
  from private.mt_business_workspace_snapshots s
  where s.business_id=p_business_id;
  if found then
    return query select v_revision,false;
    return;
  end if;

  select w.payload,w.revision,w.updated_at
    into v_payload,v_legacy_revision,v_legacy_updated_at
  from public.mt_business_workspace_data w
  where w.user_id=v_actor;

  if not found then
    return query select 0,false;
    return;
  end if;

  insert into private.mt_business_workspace_snapshots as shared_snapshot(
    business_id,payload,revision,created_at,updated_at
  ) values (
    p_business_id,v_payload,greatest(v_legacy_revision,1),
    v_legacy_updated_at,v_legacy_updated_at
  )
  on conflict (business_id) do nothing
  returning shared_snapshot.revision into v_revision;

  if v_revision is null then
    select s.revision into v_revision
    from private.mt_business_workspace_snapshots s
    where s.business_id=p_business_id;
  else
    v_migrated := true;
  end if;

  return query select v_revision,v_migrated;
end
$$;

create or replace function public.mt_list_my_businesses()
returns table (
  business_id uuid,
  name text,
  currency char(3),
  role text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  return query
  select b.id,b.name,b.currency,m.role,b.created_at
  from public.mt_business_members m
  join public.mt_businesses b on b.id=m.business_id
  where m.user_id=v_actor
  order by b.created_at,b.id;
end
$$;

create or replace function public.mt_list_business_members(p_business_id uuid)
returns table (
  user_id uuid,
  email text,
  role text,
  joined_at timestamptz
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
  if v_role is null or v_role not in ('owner','admin','accountant') then
    raise exception 'Insufficient business permission' using errcode = '42501';
  end if;

  return query
  select m.user_id,u.email::text,m.role,m.created_at
  from public.mt_business_members m
  join auth.users u on u.id=m.user_id
  where m.business_id=p_business_id
  order by case m.role
    when 'owner' then 1 when 'admin' then 2 when 'accountant' then 3
    when 'bookkeeper' then 4 else 5 end,
    m.created_at,m.user_id;
end
$$;

create or replace function public.mt_create_business_invitation(
  p_business_id uuid,
  p_email text,
  p_role text
)
returns table (
  invitation_id uuid,
  invite_token uuid,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_actor_email text;
  v_email text := lower(trim(coalesce(p_email,'')));
  v_invitation_id uuid;
  v_token uuid;
  v_expires_at timestamptz;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  v_actor_role := private.mt_business_role(p_business_id);
  if v_actor_role is null or v_actor_role not in ('owner','admin') then
    raise exception 'Insufficient business permission' using errcode = '42501';
  end if;

  if p_business_id is null
     or length(v_email) not between 3 and 254
     or v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or p_role is null
     or p_role not in ('admin','accountant','bookkeeper','viewer') then
    raise exception 'Invalid business invitation' using errcode = '22023';
  end if;

  if p_role='admin' and v_actor_role<>'owner' then
    raise exception 'Only the business owner can invite an administrator'
      using errcode = '42501';
  end if;

  select lower(u.email) into v_actor_email
  from auth.users u
  where u.id=v_actor and u.email_confirmed_at is not null;

  if v_actor_email is null then
    raise exception 'A verified account email is required' using errcode = '42501';
  end if;
  if v_actor_email=v_email then
    raise exception 'You are already a member of this business'
      using errcode = '23505';
  end if;
  if exists (
    select 1 from public.mt_business_members m
    join auth.users u on u.id=m.user_id
    where m.business_id=p_business_id and lower(u.email)=v_email
  ) then
    raise exception 'This user is already a member of the business'
      using errcode = '23505';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'moneytrace:invite:'||p_business_id::text||':'||v_email,0
    )
  );

  -- Expired outstanding invites no longer block a new invitation.
  update private.mt_business_invitations i
  set revoked_at=now(),revoked_by=v_actor
  where i.business_id=p_business_id
    and i.email=v_email
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at<=now();

  if exists (
    select 1 from private.mt_business_invitations i
    where i.business_id=p_business_id
      and i.email=v_email
      and i.accepted_at is null
      and i.revoked_at is null
      and i.expires_at>now()
  ) then
    raise exception 'A pending invitation already exists for this email'
      using errcode = '23505';
  end if;

  insert into private.mt_business_invitations as new_invite(
    business_id,email,role,created_by
  ) values (
    p_business_id,v_email,p_role,v_actor
  )
  returning new_invite.invitation_id,new_invite.invite_token,new_invite.expires_at
  into v_invitation_id,v_token,v_expires_at;

  insert into public.mt_audit_events(
    business_id,actor_id,event_type,entity_type,entity_id,details
  ) values (
    p_business_id,v_actor,'business.invitation.created','business_invitation',
    v_invitation_id,jsonb_build_object('email',v_email,'role',p_role,'expires_at',v_expires_at)
  );

  return query select v_invitation_id,v_token,v_expires_at;
end
$$;

create or replace function public.mt_accept_business_invitation(p_invite_token uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_email text;
  v_invite private.mt_business_invitations%rowtype;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_invite_token is null then
    raise exception 'Invitation token is required' using errcode = '22023';
  end if;

  select lower(u.email) into v_actor_email
  from auth.users u
  where u.id=v_actor and u.email_confirmed_at is not null;
  if v_actor_email is null then
    raise exception 'A verified account email is required' using errcode = '42501';
  end if;

  select i.* into v_invite
  from private.mt_business_invitations i
  where i.invite_token=p_invite_token
  for update;

  if not found or v_invite.accepted_at is not null or v_invite.revoked_at is not null then
    raise exception 'Invitation is unavailable' using errcode = '42501';
  end if;
  if v_invite.expires_at<=now() then
    raise exception 'Invitation has expired' using errcode = '22023';
  end if;
  if v_invite.email<>v_actor_email then
    raise exception 'Invitation email does not match the signed-in account'
      using errcode = '42501';
  end if;
  if exists (
    select 1 from public.mt_business_members m
    where m.business_id=v_invite.business_id and m.user_id=v_actor
  ) then
    raise exception 'You are already a member of this business'
      using errcode = '23505';
  end if;

  insert into public.mt_business_members(business_id,user_id,role)
  values(v_invite.business_id,v_actor,v_invite.role);

  update private.mt_business_invitations
  set accepted_by=v_actor,accepted_at=now()
  where invitation_id=v_invite.invitation_id;

  insert into public.mt_audit_events(
    business_id,actor_id,event_type,entity_type,entity_id,details
  ) values (
    v_invite.business_id,v_actor,'business.invitation.accepted','business_invitation',
    v_invite.invitation_id,jsonb_build_object('email',v_actor_email,'role',v_invite.role)
  );

  return v_invite.business_id;
end
$$;

create or replace function public.mt_revoke_business_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_invite private.mt_business_invitations%rowtype;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select i.* into v_invite
  from private.mt_business_invitations i
  where i.invitation_id=p_invitation_id
  for update;
  if not found then
    raise exception 'Invitation not found' using errcode = 'P0002';
  end if;

  v_actor_role := private.mt_business_role(v_invite.business_id);
  if v_actor_role is null or v_actor_role not in ('owner','admin') then
    raise exception 'Insufficient business permission' using errcode = '42501';
  end if;
  if v_invite.role='admin' and v_actor_role<>'owner' then
    raise exception 'Only the business owner can revoke an administrator invitation'
      using errcode = '42501';
  end if;
  if v_invite.accepted_at is not null or v_invite.revoked_at is not null then
    raise exception 'Invitation is no longer pending' using errcode = '22023';
  end if;

  update private.mt_business_invitations
  set revoked_by=v_actor,revoked_at=now()
  where invitation_id=p_invitation_id;

  insert into public.mt_audit_events(
    business_id,actor_id,event_type,entity_type,entity_id,details
  ) values (
    v_invite.business_id,v_actor,'business.invitation.revoked','business_invitation',
    v_invite.invitation_id,jsonb_build_object('email',v_invite.email,'role',v_invite.role)
  );
end
$$;

create or replace function public.mt_list_business_invitations(p_business_id uuid)
returns table (
  invitation_id uuid,
  email text,
  role text,
  created_at timestamptz,
  expires_at timestamptz,
  accepted_at timestamptz,
  revoked_at timestamptz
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
  select i.invitation_id,i.email,i.role,i.created_at,i.expires_at,i.accepted_at,i.revoked_at
  from private.mt_business_invitations i
  where i.business_id=p_business_id
  order by i.created_at desc,i.invitation_id;
end
$$;

create or replace function public.mt_load_business_workspace(p_business_id uuid)
returns table (
  payload jsonb,
  revision integer,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if private.mt_business_role(p_business_id) is null then
    raise exception 'Insufficient business permission' using errcode = '42501';
  end if;

  return query
  select s.payload,s.revision,s.updated_at
  from private.mt_business_workspace_snapshots s
  where s.business_id=p_business_id;
end
$$;

create or replace function public.mt_save_business_workspace(
  p_business_id uuid,
  p_payload jsonb,
  p_expected_revision integer
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_revision integer;
begin
  v_role := private.mt_business_role(p_business_id);
  if v_role is null or v_role not in ('owner','admin','accountant','bookkeeper') then
    raise exception 'Insufficient business permission' using errcode = '42501';
  end if;
  if p_business_id is null
     or p_payload is null
     or jsonb_typeof(p_payload)<>'object'
     or pg_column_size(p_payload)>1048576
     or p_expected_revision is null
     or p_expected_revision<0 then
    raise exception 'Invalid business workspace payload or revision'
      using errcode = '22023';
  end if;

  if p_expected_revision<>0 and not exists (
    select 1 from private.mt_business_workspace_snapshots s
    where s.business_id=p_business_id
  ) then
    raise exception 'Workspace changed on another device. Reload before saving again.'
      using errcode = '40001';
  end if;

  insert into private.mt_business_workspace_snapshots(
    business_id,payload,revision,updated_at
  ) values (
    p_business_id,p_payload,1,now()
  )
  on conflict (business_id) do update
    set payload=excluded.payload,
        revision=private.mt_business_workspace_snapshots.revision+1,
        updated_at=now()
    where private.mt_business_workspace_snapshots.revision=p_expected_revision
  returning revision into v_revision;

  if v_revision is null then
    raise exception 'Workspace changed on another device. Reload before saving again.'
      using errcode = '40001';
  end if;
  return v_revision;
end
$$;

revoke all on function public.mt_initialize_shared_business_workspace(uuid) from public,anon;
revoke all on function public.mt_list_my_businesses() from public,anon;
revoke all on function public.mt_list_business_members(uuid) from public,anon;
revoke all on function public.mt_create_business_invitation(uuid,text,text) from public,anon;
revoke all on function public.mt_accept_business_invitation(uuid) from public,anon;
revoke all on function public.mt_revoke_business_invitation(uuid) from public,anon;
revoke all on function public.mt_list_business_invitations(uuid) from public,anon;
revoke all on function public.mt_load_business_workspace(uuid) from public,anon;
revoke all on function public.mt_save_business_workspace(uuid,jsonb,integer) from public,anon;

grant execute on function public.mt_initialize_shared_business_workspace(uuid) to authenticated;
grant execute on function public.mt_list_my_businesses() to authenticated;
grant execute on function public.mt_list_business_members(uuid) to authenticated;
grant execute on function public.mt_create_business_invitation(uuid,text,text) to authenticated;
grant execute on function public.mt_accept_business_invitation(uuid) to authenticated;
grant execute on function public.mt_revoke_business_invitation(uuid) to authenticated;
grant execute on function public.mt_list_business_invitations(uuid) to authenticated;
grant execute on function public.mt_load_business_workspace(uuid) to authenticated;
grant execute on function public.mt_save_business_workspace(uuid,jsonb,integer) to authenticated;
