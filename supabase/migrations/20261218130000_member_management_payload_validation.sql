-- Member offboarding/role management (S2) and server-side workspace
-- payload validation (S3) from the 2026-12-18 code/security review.
--
-- Depends on 20261130200000_shared_business_workspaces.sql (membership,
-- invitations, shared snapshots, mt_save_business_workspace). Like that
-- migration, this file must not be applied to the hosted project until the
-- live schema and migration history have been reconciled (review item S1:
-- key migrations state they are not in the verified production history).
--
-- Member management mirrors the invitation authorization rules:
--   owner: may remove or re-role any non-owner member, including admins
--   admin: may remove or re-role accountant/bookkeeper/viewer members only,
--          and may not grant the admin role
--   nobody may remove or demote the owner, and self-removal/self-demotion
--   through these RPCs is rejected to avoid accidental lockout.
--
-- Payload validation: the client snapshot shape is {profile, data:{...}}.
-- Known sections/collections must have the right types and known numeric
-- fields must be JSON numbers, not strings (a writer-role member calling
-- the save RPC directly could otherwise plant string payloads in numeric
-- fields that render in other members' browsers). Unknown top-level keys
-- and unknown record fields are allowed for forward compatibility.

create or replace function private.mt_validate_business_workspace_payload(p_payload jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_profile jsonb := p_payload->'profile';
  v_data jsonb := p_payload->'data';
  v_collection text;
  v_items jsonb;
  v_item jsonb;
  v_field text;
  v_key text;
  v_value jsonb;
  v_line jsonb;
begin
  if p_payload is null or pg_catalog.jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Invalid business workspace payload' using errcode = '22023';
  end if;

  if v_profile is not null and pg_catalog.jsonb_typeof(v_profile) not in ('object','null') then
    raise exception 'Invalid business workspace payload: profile must be an object'
      using errcode = '22023';
  end if;
  if pg_catalog.jsonb_typeof(v_profile) = 'object' then
    if (v_profile ? 'name' and pg_catalog.jsonb_typeof(v_profile->'name') not in ('string','null'))
       or (v_profile ? 'type' and pg_catalog.jsonb_typeof(v_profile->'type') not in ('string','null')) then
      raise exception 'Invalid business workspace payload: profile name/type must be strings'
        using errcode = '22023';
    end if;
    if pg_catalog.length(coalesce(v_profile->>'name','')) > 200
       or pg_catalog.length(coalesce(v_profile->>'type','')) > 100 then
      raise exception 'Invalid business workspace payload: profile name/type too long'
        using errcode = '22023';
    end if;
    if v_profile ? 'vat' and pg_catalog.jsonb_typeof(v_profile->'vat') not in ('number','null') then
      raise exception 'Invalid business workspace payload: profile.vat must be a number'
        using errcode = '22023';
    end if;
    if v_profile ? 'modules' and pg_catalog.jsonb_typeof(v_profile->'modules') not in ('array','null') then
      raise exception 'Invalid business workspace payload: profile.modules must be an array'
        using errcode = '22023';
    end if;
    if pg_catalog.jsonb_typeof(v_profile->'modules') = 'array' then
      if pg_catalog.jsonb_array_length(v_profile->'modules') > 50
         or exists (
           select 1 from pg_catalog.jsonb_array_elements(v_profile->'modules') m
           where pg_catalog.jsonb_typeof(m) <> 'string' or pg_catalog.length(m#>>'{}') > 50
         ) then
        raise exception 'Invalid business workspace payload: profile.modules must be short strings'
          using errcode = '22023';
      end if;
    end if;
  end if;

  if v_data is not null and pg_catalog.jsonb_typeof(v_data) not in ('object','null') then
    raise exception 'Invalid business workspace payload: data must be an object'
      using errcode = '22023';
  end if;
  if pg_catalog.jsonb_typeof(v_data) <> 'object' then
    return;
  end if;

  if v_data ? 'accountingLegacyImport'
     and pg_catalog.jsonb_typeof(v_data->'accountingLegacyImport') not in ('object','null') then
    raise exception 'Invalid business workspace payload: accountingLegacyImport must be an object'
      using errcode = '22023';
  end if;

  foreach v_collection in array array[
    'customers','suppliers','supplierBills','products','invoices','entries',
    'staff','special','accountingOutbox','accountingManualOutbox',
    'accountingReversalOutbox','accountingJournal'
  ] loop
    v_items := v_data->v_collection;
    if v_items is null or pg_catalog.jsonb_typeof(v_items) = 'null' then
      continue;
    end if;
    if pg_catalog.jsonb_typeof(v_items) <> 'array'
       or pg_catalog.jsonb_array_length(v_items) > 10000 then
      raise exception 'Invalid business workspace payload: % must be an array of at most 10000 records',
        v_collection using errcode = '22023';
    end if;

    for v_item in select value from pg_catalog.jsonb_array_elements(v_items) loop
      if pg_catalog.jsonb_typeof(v_item) <> 'object' then
        raise exception 'Invalid business workspace payload: % records must be objects',
          v_collection using errcode = '22023';
      end if;

      -- Known numeric fields must be JSON numbers when present. The client
      -- always coerces these with Number()/unary plus before saving.
      foreach v_field in array array[
        'amount','amountCents','cost','price','stock','reorder','hours','rate',
        'vat','debit','credit','balance','quantity'
      ] loop
        if v_item ? v_field
           and pg_catalog.jsonb_typeof(v_item->v_field) not in ('number','null') then
          raise exception 'Invalid business workspace payload: %.% must be a number',
            v_collection, v_field using errcode = '22023';
        end if;
        if pg_catalog.jsonb_typeof(v_item->v_field) = 'number'
           and pg_catalog.abs((v_item->>v_field)::numeric) > 1000000000000000 then
          raise exception 'Invalid business workspace payload: %.% is out of range',
            v_collection, v_field using errcode = '22023';
        end if;
      end loop;

      if v_item ? 'id'
         and pg_catalog.jsonb_typeof(v_item->'id') not in ('string','number','null') then
        raise exception 'Invalid business workspace payload: %.id must be a string',
          v_collection using errcode = '22023';
      end if;

      for v_key, v_value in select key, value from pg_catalog.jsonb_each(v_item) loop
        if pg_catalog.jsonb_typeof(v_value) = 'string'
           and pg_catalog.length(v_value#>>'{}') > 5000 then
          raise exception 'Invalid business workspace payload: %.% is too long',
            v_collection, v_key using errcode = '22023';
        end if;
      end loop;

      -- Legacy journal lines carry the debit/credit numbers that render in
      -- accounting views.
      if v_item ? 'lines' and pg_catalog.jsonb_typeof(v_item->'lines') not in ('array','null') then
        raise exception 'Invalid business workspace payload: %.lines must be an array',
          v_collection using errcode = '22023';
      end if;
      if pg_catalog.jsonb_typeof(v_item->'lines') = 'array' then
        if pg_catalog.jsonb_array_length(v_item->'lines') > 1000 then
          raise exception 'Invalid business workspace payload: %.lines is too large',
            v_collection using errcode = '22023';
        end if;
        for v_line in select value from pg_catalog.jsonb_array_elements(v_item->'lines') loop
          if pg_catalog.jsonb_typeof(v_line) <> 'object' then
            raise exception 'Invalid business workspace payload: %.lines records must be objects',
              v_collection using errcode = '22023';
          end if;
          foreach v_field in array array['debit','credit','amount'] loop
            if v_line ? v_field
               and pg_catalog.jsonb_typeof(v_line->v_field) not in ('number','null') then
              raise exception 'Invalid business workspace payload: %.lines.% must be a number',
                v_collection, v_field using errcode = '22023';
            end if;
          end loop;
        end loop;
      end if;
    end loop;
  end loop;
end
$$;

revoke all on function private.mt_validate_business_workspace_payload(jsonb) from public, anon;
grant execute on function private.mt_validate_business_workspace_payload(jsonb) to authenticated;

comment on function private.mt_validate_business_workspace_payload(jsonb) is
  'Validates known sections/collections/numeric fields of a business workspace snapshot; unknown keys are allowed.';

-- Defense in depth: validate at the storage layer too, so the legacy
-- snapshot copied by mt_initialize_shared_business_workspace and direct
-- legacy-table writes cannot bypass the RPC validation.
create or replace function private.mt_validate_workspace_payload_trigger()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform private.mt_validate_business_workspace_payload(new.payload);
  return new;
end
$$;

revoke all on function private.mt_validate_workspace_payload_trigger() from public, anon, authenticated;

drop trigger if exists mt_business_workspace_snapshot_validate
  on private.mt_business_workspace_snapshots;
create trigger mt_business_workspace_snapshot_validate
  before insert or update of payload on private.mt_business_workspace_snapshots
  for each row execute function private.mt_validate_workspace_payload_trigger();

drop trigger if exists mt_business_workspace_data_validate
  on public.mt_business_workspace_data;
create trigger mt_business_workspace_data_validate
  before insert or update of payload on public.mt_business_workspace_data
  for each row execute function private.mt_validate_workspace_payload_trigger();

-- Same signature, writer roles, grants and revision/CAS semantics as
-- 20261130200000; adds payload validation before the write. No per-save
-- audit event: the client autosaves on every change, so that would flood
-- mt_audit_events; actor/revision are already on the snapshot row history
-- via updated_at/revision.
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

  perform private.mt_validate_business_workspace_payload(p_payload);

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

create or replace function public.mt_remove_business_member(
  p_business_id uuid,
  p_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_target_role text;
  v_target_email text;
  v_row record;
  v_revoked_invitations integer;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_business_id is null or p_user_id is null then
    raise exception 'Business and member IDs are required' using errcode = '22023';
  end if;
  if p_user_id = v_actor then
    raise exception 'You cannot remove yourself from the business'
      using errcode = '42501';
  end if;

  -- Lock both membership rows in a stable order, then authorize against the
  -- locked roles so a concurrent demotion cannot be raced.
  for v_row in
    select m.user_id, m.role
    from public.mt_business_members m
    where m.business_id = p_business_id
      and m.user_id in (v_actor, p_user_id)
    order by m.user_id
    for update
  loop
    if v_row.user_id = v_actor then
      v_actor_role := v_row.role;
    else
      v_target_role := v_row.role;
    end if;
  end loop;

  if v_actor_role is null or v_actor_role not in ('owner','admin') then
    raise exception 'Insufficient business permission' using errcode = '42501';
  end if;
  if v_target_role is null then
    raise exception 'Business member not found' using errcode = 'P0002';
  end if;
  if v_target_role = 'owner' then
    raise exception 'The business owner cannot be removed' using errcode = '42501';
  end if;
  if v_target_role = 'admin' and v_actor_role <> 'owner' then
    raise exception 'Only the business owner can remove an administrator'
      using errcode = '42501';
  end if;

  select lower(u.email) into v_target_email
  from auth.users u
  where u.id = p_user_id;

  delete from public.mt_business_members
  where business_id = p_business_id and user_id = p_user_id;

  -- A removed member must not be able to rejoin through a still-pending
  -- invitation addressed to their email.
  update private.mt_business_invitations i
  set revoked_by = v_actor, revoked_at = now()
  where i.business_id = p_business_id
    and i.email = v_target_email
    and i.accepted_at is null
    and i.revoked_at is null;
  get diagnostics v_revoked_invitations = row_count;

  insert into public.mt_audit_events(
    business_id,actor_id,event_type,entity_type,entity_id,details
  ) values (
    p_business_id,v_actor,'business.member.removed','business_member',p_user_id,
    jsonb_build_object(
      'email',v_target_email,
      'role',v_target_role,
      'revoked_pending_invitations',v_revoked_invitations
    )
  );
end
$$;

create or replace function public.mt_set_business_member_role(
  p_business_id uuid,
  p_user_id uuid,
  p_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_target_role text;
  v_target_email text;
  v_row record;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_business_id is null or p_user_id is null
     or p_role is null
     or p_role not in ('admin','accountant','bookkeeper','viewer') then
    raise exception 'Invalid business member role' using errcode = '22023';
  end if;
  if p_user_id = v_actor then
    raise exception 'You cannot change your own business role'
      using errcode = '42501';
  end if;

  for v_row in
    select m.user_id, m.role
    from public.mt_business_members m
    where m.business_id = p_business_id
      and m.user_id in (v_actor, p_user_id)
    order by m.user_id
    for update
  loop
    if v_row.user_id = v_actor then
      v_actor_role := v_row.role;
    else
      v_target_role := v_row.role;
    end if;
  end loop;

  if v_actor_role is null or v_actor_role not in ('owner','admin') then
    raise exception 'Insufficient business permission' using errcode = '42501';
  end if;
  if v_target_role is null then
    raise exception 'Business member not found' using errcode = 'P0002';
  end if;
  if v_target_role = 'owner' then
    raise exception 'The business owner role cannot be changed'
      using errcode = '42501';
  end if;
  if v_actor_role <> 'owner' and (v_target_role = 'admin' or p_role = 'admin') then
    raise exception 'Only the business owner can manage administrator roles'
      using errcode = '42501';
  end if;

  if v_target_role = p_role then
    return;
  end if;

  select lower(u.email) into v_target_email
  from auth.users u
  where u.id = p_user_id;

  update public.mt_business_members
  set role = p_role
  where business_id = p_business_id and user_id = p_user_id;

  insert into public.mt_audit_events(
    business_id,actor_id,event_type,entity_type,entity_id,details
  ) values (
    p_business_id,v_actor,'business.member.role_changed','business_member',p_user_id,
    jsonb_build_object(
      'email',v_target_email,
      'from_role',v_target_role,
      'to_role',p_role
    )
  );
end
$$;

revoke all on function public.mt_save_business_workspace(uuid,jsonb,integer) from public,anon;
revoke all on function public.mt_remove_business_member(uuid,uuid) from public,anon;
revoke all on function public.mt_set_business_member_role(uuid,uuid,text) from public,anon;

grant execute on function public.mt_save_business_workspace(uuid,jsonb,integer) to authenticated;
grant execute on function public.mt_remove_business_member(uuid,uuid) to authenticated;
grant execute on function public.mt_set_business_member_role(uuid,uuid,text) to authenticated;
