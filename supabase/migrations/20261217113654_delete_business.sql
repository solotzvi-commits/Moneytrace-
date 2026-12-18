-- Owner-only permanent deletion for a shared business workspace.
-- All cloud records tied to the business are removed atomically. Personal
-- transactions and other businesses are not touched.
create or replace function public.mt_delete_business(p_business_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_legacy_user uuid;
  v_deleted integer;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  perform 1 from public.mt_businesses b
  where b.id = p_business_id
  for update;
  if not found then
    raise exception 'Business not found' using errcode = 'P0002';
  end if;
  if private.mt_business_role(p_business_id) is distinct from 'owner' then
    raise exception 'Only the business owner can delete this business' using errcode = '42501';
  end if;

  -- Remove the legacy snapshot only when the compatibility link identifies
  -- it as belonging to this exact business.
  select l.user_id into v_legacy_user
  from private.mt_workspace_business_links l
  where l.business_id = p_business_id
  for update;
  if v_legacy_user is not null then
    delete from public.mt_business_workspace_data w where w.user_id = v_legacy_user;
  end if;
  delete from private.mt_workspace_business_links where business_id = p_business_id;

  delete from private.mt_business_workspace_snapshots where business_id = p_business_id;
  delete from private.mt_business_invitations where business_id = p_business_id;
  delete from private.mt_business_source_events where business_id = p_business_id;
  delete from public.mt_audit_events where business_id = p_business_id;
  delete from public.mt_journal_lines where business_id = p_business_id;

  -- Journal reversals use a restrictive self-reference. Delete leaf entries
  -- first, then their originals, until the business journal is empty.
  loop
    delete from public.mt_journal_entries e
    where e.business_id = p_business_id
      and not exists (
        select 1 from public.mt_journal_entries child
        where child.business_id = e.business_id
          and child.reversal_of = e.id
      );
    get diagnostics v_deleted = row_count;
    exit when v_deleted = 0;
  end loop;
  if exists (select 1 from public.mt_journal_entries e where e.business_id = p_business_id) then
    raise exception 'Business journal has a cyclic reversal reference; deletion stopped';
  end if;

  delete from public.mt_accounts where business_id = p_business_id;
  delete from public.mt_business_members where business_id = p_business_id;
  delete from public.mt_businesses where id = p_business_id;
end;
$$;

revoke all on function public.mt_delete_business(uuid) from public, anon;
grant execute on function public.mt_delete_business(uuid) to authenticated;

