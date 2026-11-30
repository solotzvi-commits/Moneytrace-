-- Preserve the actual accounting date when importing or correcting a reversal.
-- The legacy 4-argument mt_reverse_journal_entry RPC remains available and
-- retains its original behavior (reversal on the original entry date).

create or replace function public.mt_reverse_journal_entry_on_date(
  p_business_id uuid,
  p_original_entry_id uuid,
  p_reversal_date date,
  p_reason text,
  p_idempotency_key uuid
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_original public.mt_journal_entries%rowtype;
  v_existing public.mt_journal_entries%rowtype;
  v_entry uuid;
  v_payload jsonb;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  v_role := private.mt_business_role(p_business_id);
  if v_role is null or v_role not in ('owner','admin','accountant') then
    raise exception 'Insufficient business permission' using errcode = '42501';
  end if;
  if p_business_id is null or p_original_entry_id is null or p_idempotency_key is null
     or p_reversal_date is null or p_reversal_date in ('infinity'::date,'-infinity'::date)
     or length(trim(coalesce(p_reason,''))) not between 1 and 500 then
    raise exception 'Business, original entry, valid reversal date, idempotency key and reason are required' using errcode = '22023';
  end if;

  select e.* into v_original
  from public.mt_journal_entries e
  where e.business_id = p_business_id and e.id = p_original_entry_id
  for update;
  if not found then
    raise exception 'Original journal entry not found' using errcode = 'P0002';
  end if;
  if v_original.reversal_of is not null then
    raise exception 'A reversal entry cannot itself be reversed' using errcode = '22023';
  end if;

  -- Include the requested accounting date in the canonical retry payload.
  v_payload := jsonb_build_object(
    'reversal_of',p_original_entry_id,
    'reversal_date',p_reversal_date,
    'reason',trim(p_reason)
  );
  select e.* into v_existing
  from public.mt_journal_entries e
  where e.business_id = p_business_id and e.idempotency_key = p_idempotency_key;
  if found then
    if v_existing.idempotency_payload <> v_payload then
      raise exception 'Idempotency key was already used with different reversal data' using errcode = '23505';
    end if;
    return v_existing.id;
  end if;

  if exists (
    select 1 from public.mt_journal_entries e
    where e.business_id = p_business_id and e.reversal_of = p_original_entry_id
  ) then
    raise exception 'Journal entry has already been reversed' using errcode = '23505';
  end if;

  insert into public.mt_journal_entries(
    business_id,entry_date,memo,source,idempotency_key,idempotency_payload,reversal_of,created_by
  ) values (
    p_business_id,p_reversal_date,'Reversal: '||trim(p_reason),'reversal',
    p_idempotency_key,v_payload,p_original_entry_id,v_actor
  ) on conflict (business_id,idempotency_key) do nothing returning id into v_entry;

  if v_entry is null then
    select e.* into v_existing
    from public.mt_journal_entries e
    where e.business_id = p_business_id and e.idempotency_key = p_idempotency_key;
    if v_existing.idempotency_payload <> v_payload then
      raise exception 'Idempotency key was already used with different reversal data' using errcode = '23505';
    end if;
    return v_existing.id;
  end if;

  insert into public.mt_journal_lines(business_id,journal_entry_id,account_id,description,debit,credit)
  select p_business_id,v_entry,l.account_id,l.description,l.credit,l.debit
  from public.mt_journal_lines l
  where l.business_id = p_business_id and l.journal_entry_id = p_original_entry_id;
  if not found then
    raise exception 'Original journal entry has no lines' using errcode = '22023';
  end if;

  insert into public.mt_audit_events(business_id,actor_id,event_type,entity_type,entity_id,details)
  values(p_business_id,v_actor,'journal.reversed','journal_entry',v_entry,
    jsonb_build_object(
      'reversal_of',p_original_entry_id,
      'reversal_date',p_reversal_date,
      'reason',trim(p_reason),
      'idempotency_key',p_idempotency_key
    ));
  return v_entry;
end
$$;

revoke all on function public.mt_reverse_journal_entry_on_date(uuid,uuid,date,text,uuid) from public,anon;
grant execute on function public.mt_reverse_journal_entry_on_date(uuid,uuid,date,text,uuid) to authenticated;
