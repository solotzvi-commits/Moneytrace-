-- Stage B: link each existing one-user Business Mode workspace to one relational ledger
-- business, and add transactional, replay-safe posting for cash-basis source events.
--
-- This migration depends on the unreleased Stage A accounting foundation
-- (202611060001_business_accounting.sql). It is local/branch source only.
-- Do not apply to the hosted project until the separately reviewed production
-- migration-history reconciliation and rollout are approved.

create table if not exists private.mt_workspace_business_links (
  user_id uuid primary key references auth.users(id) on delete restrict,
  business_id uuid not null unique references public.mt_businesses(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint mt_workspace_business_links_owner_fk
    foreign key (business_id,user_id)
    references public.mt_business_members(business_id,user_id) on delete restrict
);

alter table private.mt_workspace_business_links enable row level security;
revoke all on private.mt_workspace_business_links from public, anon, authenticated;

create table if not exists private.mt_business_source_events (
  business_id uuid not null references public.mt_businesses(id) on delete restrict,
  source_type text not null check (source_type in (
    'customer_receipt','supplier_payment','other_income','other_expense'
  )),
  source_id text not null check (length(trim(source_id)) between 1 and 160),
  request_payload jsonb not null check (jsonb_typeof(request_payload) = 'object'),
  idempotency_key uuid not null,
  journal_entry_id uuid not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (business_id,source_type,source_id),
  unique (business_id,idempotency_key),
  foreign key (business_id,journal_entry_id)
    references public.mt_journal_entries(business_id,id) on delete restrict
);

alter table private.mt_business_source_events enable row level security;
revoke all on private.mt_business_source_events from public, anon, authenticated;

comment on table private.mt_workspace_business_links is
  'Private idempotent mapping from the current one-user Business Mode workspace to its relational ledger business.';
comment on table private.mt_business_source_events is
  'Private replay guard linking a stable operational source identity and canonical payload to one posted journal entry.';

create or replace function public.mt_get_or_create_workspace_business(
  p_name text,
  p_currency char(3) default 'ILS'
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_business uuid;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  -- Serialize the first call across tabs/devices for the same authenticated user.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('moneytrace:workspace:' || v_actor::text, 0)
  );

  select l.business_id into v_business
  from private.mt_workspace_business_links l
  where l.user_id = v_actor;

  if found then
    return v_business;
  end if;

  -- mt_create_business creates the owner membership, default accounts and audit row.
  v_business := public.mt_create_business(p_name,p_currency);

  insert into private.mt_workspace_business_links(user_id,business_id)
  values(v_actor,v_business);

  return v_business;
end
$$;

create or replace function public.mt_post_business_source_event(
  p_business_id uuid,
  p_source_type text,
  p_source_id text,
  p_entry_date date,
  p_memo text,
  p_amount numeric
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_source_id text := trim(coalesce(p_source_id,''));
  v_memo text := trim(coalesce(p_memo,''));
  v_debit_code text;
  v_credit_code text;
  v_debit_account uuid;
  v_credit_account uuid;
  v_amount numeric(18,2);
  v_lines jsonb;
  v_payload jsonb;
  v_existing_payload jsonb;
  v_existing_entry uuid;
  v_idempotency_key uuid;
  v_journal_entry uuid;
  v_journal_source text;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  v_role := private.mt_business_role(p_business_id);
  if v_role is null or v_role not in ('owner','admin','accountant','bookkeeper') then
    raise exception 'Insufficient business permission' using errcode = '42501';
  end if;

  if p_business_id is null
     or p_source_type is null
     or p_source_type not in ('customer_receipt','supplier_payment','other_income','other_expense')
     or length(v_source_id) not between 1 and 160
     or p_entry_date is null
     or p_entry_date in ('infinity'::date,'-infinity'::date)
     or length(v_memo) not between 1 and 500
     or p_amount is null
     or p_amount::text in ('NaN','Infinity','-Infinity')
     or p_amount <= 0 then
    raise exception 'Invalid business source event' using errcode = '22023';
  end if;

  v_amount := round(p_amount,2)::numeric(18,2);
  if v_amount <= 0 then
    raise exception 'Source amount must round to at least one cent' using errcode = '22023';
  end if;

  -- Cash-basis source types have server-owned account mappings. Clients send
  -- only the amount; they cannot relabel arbitrary accounts as receipts/payments.
  case p_source_type
    when 'customer_receipt' then
      v_debit_code := '1000'; -- Cash and bank
      v_credit_code := '4000'; -- Sales revenue
      v_journal_source := 'invoice';
    when 'supplier_payment' then
      v_debit_code := '5500'; -- Other expense, conservative fallback
      v_credit_code := '1000'; -- Cash and bank
      v_journal_source := 'bill';
    when 'other_income' then
      v_debit_code := '1000'; -- Cash and bank
      v_credit_code := '4100'; -- Other income
      v_journal_source := 'manual';
    when 'other_expense' then
      v_debit_code := '5500'; -- Other expense, conservative fallback
      v_credit_code := '1000'; -- Cash and bank
      v_journal_source := 'manual';
  end case;

  select a.id into v_debit_account
  from public.mt_accounts a
  where a.business_id = p_business_id and a.code = v_debit_code and a.is_active;
  if not found then
    raise exception 'Required debit account is unavailable for source event' using errcode = '55000';
  end if;

  select a.id into v_credit_account
  from public.mt_accounts a
  where a.business_id = p_business_id and a.code = v_credit_code and a.is_active;
  if not found then
    raise exception 'Required credit account is unavailable for source event' using errcode = '55000';
  end if;

  -- Serialize retries for the same event, including the initial request when no row exists yet.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      p_business_id::text || ':' || p_source_type || ':' || v_source_id,
      0
    )
  );

  v_payload := jsonb_build_object(
    'source_type',p_source_type,
    'source_id',v_source_id,
    'entry_date',p_entry_date,
    'memo',v_memo,
    'amount',v_amount,
    'debit_account',v_debit_account,
    'credit_account',v_credit_account
  );

  select e.request_payload,e.journal_entry_id
    into v_existing_payload,v_existing_entry
  from private.mt_business_source_events e
  where e.business_id = p_business_id
    and e.source_type = p_source_type
    and e.source_id = v_source_id
  for update;

  if found then
    if v_existing_payload <> v_payload then
      raise exception 'Source identity was already posted with a different payload'
        using errcode = '23505';
    end if;
    return v_existing_entry;
  end if;

  v_lines := jsonb_build_array(
    jsonb_build_object(
      'account_id',v_debit_account,'description',v_memo,'debit',v_amount,'credit',0
    ),
    jsonb_build_object(
      'account_id',v_credit_account,'description',v_memo,'debit',0,'credit',v_amount
    )
  );
  v_idempotency_key := gen_random_uuid();

  -- Journal creation and source-event recording share the caller's transaction.
  -- If either operation fails, PostgreSQL rolls back both.
  v_journal_entry := public.mt_post_journal_entry(
    p_business_id,p_entry_date,v_memo,v_lines,v_idempotency_key,v_journal_source
  );

  insert into private.mt_business_source_events(
    business_id,source_type,source_id,request_payload,idempotency_key,
    journal_entry_id,created_by
  ) values (
    p_business_id,p_source_type,v_source_id,v_payload,v_idempotency_key,
    v_journal_entry,v_actor
  );

  return v_journal_entry;
end
$$;

revoke all on function public.mt_get_or_create_workspace_business(text,char) from public,anon;
revoke all on function public.mt_post_business_source_event(uuid,text,text,date,text,numeric) from public,anon;
grant execute on function public.mt_get_or_create_workspace_business(text,char) to authenticated;
grant execute on function public.mt_post_business_source_event(uuid,text,text,date,text,numeric) to authenticated;
