-- MONEYTRACE relational accounting foundation.
--
-- Provenance: this migration is not present in the verified production migration
-- history and its accounting tables are not present in the verified production
-- schema. It is a new, unreleased source migration. Do not mark it applied or
-- rewrite production migration history based on this file.
--
-- Integrity changes in this revision:
--   * replace the literal \\n defect at the privilege statements;
--   * scope all journal references and reversal references to one business;
--   * normalize each monetary line to cents before checking totals or storing;
--   * persist an idempotency key and canonical normalized request payload;
--   * create reversals by copying and inverting the locked original entry;
--   * harden SECURITY DEFINER search paths and function/table grants.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table if not exists public.mt_businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 160),
  currency char(3) not null default 'ILS' check (currency ~ '^[A-Z]{3}$'),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.mt_business_members (
  business_id uuid not null references public.mt_businesses(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  role text not null check (role in ('owner','admin','accountant','bookkeeper','viewer')),
  created_at timestamptz not null default now(),
  primary key (business_id,user_id)
);
create index if not exists mt_business_members_user_idx on public.mt_business_members(user_id);

create table if not exists public.mt_accounts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.mt_businesses(id) on delete restrict,
  code text not null check (code ~ '^[0-9A-Z-]{2,20}$'),
  name text not null check (length(trim(name)) between 1 and 160),
  account_type text not null check (account_type in ('asset','liability','equity','income','expense')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (business_id,code),
  unique (business_id,id)
);

create table if not exists public.mt_journal_entries (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.mt_businesses(id) on delete restrict,
  entry_number bigint generated always as identity,
  entry_date date not null check (entry_date not in ('infinity'::date,'-infinity'::date)),
  memo text not null check (length(trim(memo)) between 1 and 500),
  source text not null default 'manual' check (source in ('manual','invoice','bill','bank_import','payroll','inventory','adjustment','reversal')),
  external_reference text,
  idempotency_key uuid not null,
  idempotency_payload jsonb not null check (jsonb_typeof(idempotency_payload) = 'object'),
  reversal_of uuid,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (business_id,entry_number),
  unique (business_id,id),
  unique (business_id,idempotency_key),
  foreign key (business_id,reversal_of) references public.mt_journal_entries(business_id,id) on delete restrict,
  check ((source = 'reversal') = (reversal_of is not null)),
  check (reversal_of is null or reversal_of <> id)
);
create index if not exists mt_journal_entries_business_date_idx on public.mt_journal_entries(business_id,entry_date desc);
create unique index if not exists mt_journal_entries_one_reversal_idx
  on public.mt_journal_entries(business_id,reversal_of) where reversal_of is not null;

create table if not exists public.mt_journal_lines (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  journal_entry_id uuid not null,
  account_id uuid not null,
  description text,
  debit numeric(18,2) not null default 0 check (debit >= 0),
  credit numeric(18,2) not null default 0 check (credit >= 0),
  created_at timestamptz not null default now(),
  foreign key (business_id,journal_entry_id) references public.mt_journal_entries(business_id,id) on delete restrict,
  foreign key (business_id,account_id) references public.mt_accounts(business_id,id) on delete restrict,
  check ((debit > 0 and credit = 0) or (credit > 0 and debit = 0))
);
create index if not exists mt_journal_lines_entry_idx on public.mt_journal_lines(business_id,journal_entry_id);
create index if not exists mt_journal_lines_account_idx on public.mt_journal_lines(business_id,account_id);

create table if not exists public.mt_audit_events (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.mt_businesses(id) on delete restrict,
  actor_id uuid not null references auth.users(id) on delete restrict,
  event_type text not null,
  entity_type text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists mt_audit_events_business_created_idx on public.mt_audit_events(business_id,created_at desc);

create or replace function private.mt_is_business_member(p_business_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.mt_business_members m
    where m.business_id = p_business_id and m.user_id = auth.uid()
  )
$$;

create or replace function private.mt_business_role(p_business_id uuid)
returns text
language sql stable security definer
set search_path = ''
as $$
  select m.role from public.mt_business_members m
  where m.business_id = p_business_id and m.user_id = auth.uid()
$$;

revoke all on function private.mt_is_business_member(uuid) from public, anon;
revoke all on function private.mt_business_role(uuid) from public, anon;
grant execute on function private.mt_is_business_member(uuid) to authenticated;
grant execute on function private.mt_business_role(uuid) to authenticated;

alter table public.mt_businesses enable row level security;
alter table public.mt_business_members enable row level security;
alter table public.mt_accounts enable row level security;
alter table public.mt_journal_entries enable row level security;
alter table public.mt_journal_lines enable row level security;
alter table public.mt_audit_events enable row level security;

drop policy if exists mt_business_read on public.mt_businesses;
create policy mt_business_read on public.mt_businesses for select to authenticated
  using (private.mt_is_business_member(id));
drop policy if exists mt_members_read on public.mt_business_members;
create policy mt_members_read on public.mt_business_members for select to authenticated
  using (private.mt_business_role(business_id) in ('owner','admin','accountant'));
drop policy if exists mt_accounts_read on public.mt_accounts;
create policy mt_accounts_read on public.mt_accounts for select to authenticated
  using (private.mt_is_business_member(business_id));
drop policy if exists mt_journal_entries_read on public.mt_journal_entries;
create policy mt_journal_entries_read on public.mt_journal_entries for select to authenticated
  using (private.mt_is_business_member(business_id));
drop policy if exists mt_journal_lines_read on public.mt_journal_lines;
create policy mt_journal_lines_read on public.mt_journal_lines for select to authenticated
  using (private.mt_is_business_member(business_id));
drop policy if exists mt_audit_read on public.mt_audit_events;
create policy mt_audit_read on public.mt_audit_events for select to authenticated
  using (private.mt_business_role(business_id) in ('owner','admin','accountant'));

revoke all on public.mt_businesses,public.mt_business_members,public.mt_accounts,
  public.mt_journal_entries,public.mt_journal_lines,public.mt_audit_events from anon,authenticated;
grant select on public.mt_businesses,public.mt_business_members,public.mt_accounts,
  public.mt_journal_entries,public.mt_journal_lines,public.mt_audit_events to authenticated;

create or replace function public.mt_create_business(p_name text,p_currency char(3) default 'ILS')
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_name,''))) not between 1 and 160 then
    raise exception 'Invalid business name' using errcode = '22023';
  end if;
  if p_currency is null or p_currency::text !~ '^[A-Z]{3}$' then
    raise exception 'Invalid currency' using errcode = '22023';
  end if;

  insert into public.mt_businesses(name,currency,created_by)
  values(trim(p_name),p_currency,v_actor) returning id into v_id;
  insert into public.mt_business_members(business_id,user_id,role)
  values(v_id,v_actor,'owner');
  insert into public.mt_accounts(business_id,code,name,account_type) values
    (v_id,'1000','Cash and bank','asset'),(v_id,'1100','Accounts receivable','asset'),
    (v_id,'1200','Inventory','asset'),(v_id,'1500','Equipment','asset'),
    (v_id,'2000','Accounts payable','liability'),(v_id,'2100','VAT payable','liability'),
    (v_id,'2200','Loans payable','liability'),(v_id,'3000','Owner equity','equity'),
    (v_id,'4000','Sales revenue','income'),(v_id,'4100','Other income','income'),
    (v_id,'5000','Cost of goods sold','expense'),(v_id,'5100','Payroll expense','expense'),
    (v_id,'5200','Rent expense','expense'),(v_id,'5300','Marketing expense','expense'),
    (v_id,'5400','Utilities expense','expense'),(v_id,'5500','Other expense','expense');
  insert into public.mt_audit_events(business_id,actor_id,event_type,entity_type,entity_id)
  values(v_id,v_actor,'business.created','business',v_id);
  return v_id;
end
$$;

create or replace function public.mt_post_journal_entry(
  p_business_id uuid,
  p_entry_date date,
  p_memo text,
  p_lines jsonb,
  p_idempotency_key uuid,
  p_source text default 'manual'
) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_count integer;
  v_normalized_lines jsonb;
  v_debits numeric;
  v_credits numeric;
  v_request jsonb;
  v_entry uuid;
  v_existing_payload jsonb;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  v_role := private.mt_business_role(p_business_id);
  if v_role is null or v_role not in ('owner','admin','accountant','bookkeeper') then
    raise exception 'Insufficient business permission' using errcode = '42501';
  end if;
  if p_business_id is null or p_idempotency_key is null then
    raise exception 'Business and idempotency key are required' using errcode = '22023';
  end if;
  if p_entry_date is null or p_entry_date in ('infinity'::date,'-infinity'::date)
     or length(trim(coalesce(p_memo,''))) not between 1 and 500 then
    raise exception 'Invalid journal date or memo' using errcode = '22023';
  end if;
  if p_source is null or p_source not in ('manual','invoice','bill','bank_import','payroll','inventory','adjustment') then
    raise exception 'Invalid journal source' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'Journal lines must be a JSON array' using errcode = '22023';
  end if;
  select count(*) into v_count from jsonb_array_elements(p_lines);
  if v_count < 2 then
    raise exception 'At least two journal lines are required' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_lines) x
    where jsonb_typeof(x) is distinct from 'object'
       or jsonb_typeof(x->'account_id') is distinct from 'string'
       or jsonb_typeof(x->'debit') is distinct from 'number'
       or jsonb_typeof(x->'credit') is distinct from 'number'
       or (x ? 'description' and jsonb_typeof(x->'description') not in ('string','null'))
  ) then
    raise exception 'Invalid journal line shape' using errcode = '22023';
  end if;

  -- Normalize each line to the storage scale before validating sides or totals.
  -- Casting to numeric(18,2) also rejects values that cannot be stored.
  select jsonb_agg(
    jsonb_build_object(
      'account_id', n.account_id,
      'description', n.description,
      'debit', n.debit,
      'credit', n.credit
    ) order by n.ordinality
  ) into v_normalized_lines
  from (
    select
      (x->>'account_id')::uuid as account_id,
      nullif(x->>'description','') as description,
      round((x->>'debit')::numeric,2)::numeric(18,2) as debit,
      round((x->>'credit')::numeric,2)::numeric(18,2) as credit,
      ordinality
    from jsonb_array_elements(p_lines) with ordinality as j(x,ordinality)
  ) n;

  if exists (
    select 1 from jsonb_array_elements(v_normalized_lines) x
    where (x->>'debit')::numeric < 0 or (x->>'credit')::numeric < 0
       or ((x->>'debit')::numeric > 0 and (x->>'credit')::numeric > 0)
       or ((x->>'debit')::numeric = 0 and (x->>'credit')::numeric = 0)
  ) then
    raise exception 'Invalid journal line after cent normalization' using errcode = '22023';
  end if;

  select coalesce(sum((x->>'debit')::numeric),0),
         coalesce(sum((x->>'credit')::numeric),0)
  into v_debits,v_credits from jsonb_array_elements(v_normalized_lines) x;
  if v_debits <= 0 or v_debits <> v_credits then
    raise exception 'Journal entry is not balanced after cent normalization' using errcode = '22023';
  end if;

  if exists (
    select 1 from jsonb_array_elements(v_normalized_lines) x
    left join public.mt_accounts a
      on a.id = (x->>'account_id')::uuid
     and a.business_id = p_business_id
     and a.is_active
    where a.id is null
  ) then
    raise exception 'Account does not belong to this business or is inactive' using errcode = '42501';
  end if;

  v_request := jsonb_build_object(
    'entry_date',p_entry_date,
    'memo',trim(p_memo),
    'source',p_source,
    'lines',v_normalized_lines
  );

  select e.id,e.idempotency_payload into v_entry,v_existing_payload
  from public.mt_journal_entries e
  where e.business_id = p_business_id and e.idempotency_key = p_idempotency_key;
  if found then
    if v_existing_payload <> v_request then
      raise exception 'Idempotency key was already used with different journal data' using errcode = '23505';
    end if;
    return v_entry;
  end if;

  insert into public.mt_journal_entries(
    business_id,entry_date,memo,source,idempotency_key,idempotency_payload,created_by
  ) values (
    p_business_id,p_entry_date,trim(p_memo),p_source,p_idempotency_key,v_request,v_actor
  ) on conflict (business_id,idempotency_key) do nothing returning id into v_entry;

  if v_entry is null then
    select e.id,e.idempotency_payload into v_entry,v_existing_payload
    from public.mt_journal_entries e
    where e.business_id = p_business_id and e.idempotency_key = p_idempotency_key;
    if v_existing_payload <> v_request then
      raise exception 'Idempotency key was already used with different journal data' using errcode = '23505';
    end if;
    return v_entry;
  end if;

  insert into public.mt_journal_lines(business_id,journal_entry_id,account_id,description,debit,credit)
  select p_business_id,v_entry,(x->>'account_id')::uuid,nullif(x->>'description',''),
         (x->>'debit')::numeric(18,2),(x->>'credit')::numeric(18,2)
  from jsonb_array_elements(v_normalized_lines) x;
  insert into public.mt_audit_events(business_id,actor_id,event_type,entity_type,entity_id,details)
  values(p_business_id,v_actor,'journal.posted','journal_entry',v_entry,
    jsonb_build_object('source',p_source,'debits',v_debits,'credits',v_credits,'idempotency_key',p_idempotency_key));
  return v_entry;
end
$$;

create or replace function public.mt_reverse_journal_entry(
  p_business_id uuid,
  p_original_entry_id uuid,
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
     or length(trim(coalesce(p_reason,''))) not between 1 and 500 then
    raise exception 'Business, original entry, idempotency key and reason are required' using errcode = '22023';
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

  v_payload := jsonb_build_object('reversal_of',p_original_entry_id,'reason',trim(p_reason));
  select e.* into v_existing from public.mt_journal_entries e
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
    p_business_id,v_original.entry_date,'Reversal: '||trim(p_reason),'reversal',
    p_idempotency_key,v_payload,p_original_entry_id,v_actor
  ) on conflict (business_id,idempotency_key) do nothing returning id into v_entry;
  if v_entry is null then
    select e.* into v_existing from public.mt_journal_entries e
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
    jsonb_build_object('reversal_of',p_original_entry_id,'reason',trim(p_reason),'idempotency_key',p_idempotency_key));
  return v_entry;
end
$$;

revoke all on function public.mt_create_business(text,char) from public,anon;
revoke all on function public.mt_post_journal_entry(uuid,date,text,jsonb,uuid,text) from public,anon;
revoke all on function public.mt_reverse_journal_entry(uuid,uuid,text,uuid) from public,anon;
grant execute on function public.mt_create_business(text,char) to authenticated;
grant execute on function public.mt_post_journal_entry(uuid,date,text,jsonb,uuid,text) to authenticated;
grant execute on function public.mt_reverse_journal_entry(uuid,uuid,text,uuid) to authenticated;
