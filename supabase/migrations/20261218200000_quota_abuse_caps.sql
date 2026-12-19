-- Quota / abuse caps (Shabbat work item 6, prepared 2026-12-18, local only
-- until Tzvi approves applying it to the hosted project).
--
-- Threat model: a signed-in account is the only writer. RLS already scopes
-- every row to its owner/business, so the remaining abuse is volume: one
-- account filling the shared database (Supabase Free plan: 500 MB) or
-- burning shared quotas through direct PostgREST/RPC calls that bypass the
-- client's own limits. Every cap below is set well above what the client
-- can legitimately produce, so normal use never sees them:
--
--   surface                              client invariant        cap here
--   -----------------------------------  ----------------------  ----------
--   transactions.description             <= 120 chars            <= 500
--   transactions.category                <= 50 chars             <= 100
--   transactions.amount                  0 < amount <= 1e8       <= 1e9
--   transactions.id                      <= 200 chars            <= 200
--   transactions per user                backup max 20,000       100,000
--   user_financial_settings.settings     9 preference keys       object, <= 1 MiB
--   app_usage_events per user            ~1 open/day + clicks    2,000 / 24 h
--   owned businesses per user            1 workspace business    25
--   members per business                 small team              100
--   pending invitations per business     small team              50
--   invitations created per business     small team              100 / 24 h
--   journal lines per entry              a handful               1,000
--   journal line description             <= 500 (client slices)  <= 500
--
-- Already capped elsewhere and left alone: workspace snapshot payload
-- (1 MiB + shape validation), invitation email sends (3 per invitation
-- per 24 h), business name/memo/source-id lengths.
--
-- Design choices:
-- * No RPC is redefined. Caps live in CHECK constraints and triggers, so
--   this migration cannot drift from the live RPC bodies. (The one place
--   an RPC-side check would be cheaper -- p_lines length in
--   mt_post_journal_entry, before it normalizes every line -- is noted in
--   the accompanying design notes as a follow-up for the next time that
--   function is touched; the trigger below is the backstop.)
-- * CHECK constraints are added NOT VALID: they are enforced for every
--   new/updated row immediately, but applying the migration cannot fail
--   on pre-existing legacy rows. Run the preflight queries in the design
--   notes, clean up any violations, then VALIDATE CONSTRAINT each one.
-- * Quota triggers serialize per owner/business with an advisory
--   transaction lock (same pattern as the invitation code) so concurrent
--   inserts cannot race past a cap, and count with a LIMIT so the check
--   never scans more than the cap itself.
-- * created_at/updated_at on client-writable tables are forced to now():
--   the client never sends them (or sends the current time), but a direct
--   API caller could otherwise backdate analytics rows to evade the
--   rolling-window cap or poison the admin dashboard.
-- * Quota failures raise SQLSTATE 54000 (program_limit_exceeded) with a
--   stable English message; the client currently shows its generic sync
--   error, mapping 54000 to a friendly toast is a noted follow-up.

-- ---------------------------------------------------------------------------
-- 1. Row-shape caps (NOT VALID; see header)
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                 where conname = 'transactions_id_length'
                   and conrelid = 'public.transactions'::regclass) then
    alter table public.transactions
      add constraint transactions_id_length
      check (pg_catalog.length(id) between 1 and 200) not valid;
  end if;

  if not exists (select 1 from pg_catalog.pg_constraint
                 where conname = 'transactions_description_length'
                   and conrelid = 'public.transactions'::regclass) then
    alter table public.transactions
      add constraint transactions_description_length
      check (pg_catalog.length(pg_catalog.btrim(description)) between 1 and 500)
      not valid;
  end if;

  if not exists (select 1 from pg_catalog.pg_constraint
                 where conname = 'transactions_category_length'
                   and conrelid = 'public.transactions'::regclass) then
    alter table public.transactions
      add constraint transactions_category_length
      check (pg_catalog.length(pg_catalog.btrim(category)) between 1 and 100)
      not valid;
  end if;

  if not exists (select 1 from pg_catalog.pg_constraint
                 where conname = 'transactions_amount_range'
                   and conrelid = 'public.transactions'::regclass) then
    alter table public.transactions
      add constraint transactions_amount_range
      check (amount > 0 and amount <= 1000000000) not valid;
  end if;

  if not exists (select 1 from pg_catalog.pg_constraint
                 where conname = 'transactions_date_range'
                   and conrelid = 'public.transactions'::regclass) then
    alter table public.transactions
      add constraint transactions_date_range
      check (date between date '1900-01-01' and date '2200-12-31') not valid;
  end if;

  if not exists (select 1 from pg_catalog.pg_constraint
                 where conname = 'user_financial_settings_shape'
                   and conrelid = 'public.user_financial_settings'::regclass) then
    alter table public.user_financial_settings
      add constraint user_financial_settings_shape
      check (pg_catalog.jsonb_typeof(settings) = 'object'
             and pg_catalog.pg_column_size(settings) <= 1048576)
      not valid;
  end if;

  if not exists (select 1 from pg_catalog.pg_constraint
                 where conname = 'mt_journal_lines_description_length'
                   and conrelid = 'public.mt_journal_lines'::regclass) then
    alter table public.mt_journal_lines
      add constraint mt_journal_lines_description_length
      check (description is null or pg_catalog.length(description) <= 500)
      not valid;
  end if;

  if not exists (select 1 from pg_catalog.pg_constraint
                 where conname = 'mt_journal_entries_payload_size'
                   and conrelid = 'public.mt_journal_entries'::regclass) then
    alter table public.mt_journal_entries
      add constraint mt_journal_entries_payload_size
      check (pg_catalog.pg_column_size(idempotency_payload) <= 262144
             and (external_reference is null
                  or pg_catalog.length(external_reference) <= 200))
      not valid;
  end if;

  if not exists (select 1 from pg_catalog.pg_constraint
                 where conname = 'mt_audit_events_shape'
                   and conrelid = 'public.mt_audit_events'::regclass) then
    alter table public.mt_audit_events
      add constraint mt_audit_events_shape
      check (pg_catalog.length(event_type) between 1 and 80
             and pg_catalog.length(entity_type) between 1 and 80
             and pg_catalog.pg_column_size(details) <= 16384)
      not valid;
  end if;

  if not exists (select 1 from pg_catalog.pg_constraint
                 where conname = 'mt_business_source_events_payload_size'
                   and conrelid = 'private.mt_business_source_events'::regclass) then
    alter table private.mt_business_source_events
      add constraint mt_business_source_events_payload_size
      check (pg_catalog.pg_column_size(request_payload) <= 16384) not valid;
  end if;
end
$$;

-- Supports the invitation quota counts below.
create index if not exists mt_business_invitations_business_created_idx
  on private.mt_business_invitations(business_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 2. Personal transactions: server timestamp + per-user row quota
-- ---------------------------------------------------------------------------

create or replace function private.mt_transactions_quota_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  new.created_at := pg_catalog.now();

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('moneytrace:quota:transactions:' || new.user_id::text, 0)
  );

  select pg_catalog.count(*) into v_count
  from (
    select 1 from public.transactions t
    where t.user_id = new.user_id
    limit 100000
  ) capped;

  if v_count >= 100000 then
    raise exception 'Quota exceeded: transaction limit for this account'
      using errcode = '54000';
  end if;

  return new;
end
$$;

revoke all on function private.mt_transactions_quota_trigger()
  from public, anon, authenticated;

drop trigger if exists mt_transactions_quota on public.transactions;
create trigger mt_transactions_quota
  before insert on public.transactions
  for each row execute function private.mt_transactions_quota_trigger();

-- ---------------------------------------------------------------------------
-- 3. Analytics events: server timestamp + rolling 24 h rate cap
-- ---------------------------------------------------------------------------

create or replace function private.mt_app_usage_events_quota_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  -- Force the server clock first so the window below cannot be evaded by
  -- backdating, and the admin dashboard cannot be poisoned with
  -- future-dated rows.
  new.created_at := pg_catalog.now();

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('moneytrace:quota:usage:' || new.user_id::text, 0)
  );

  select pg_catalog.count(*) into v_count
  from (
    select 1 from public.app_usage_events e
    where e.user_id = new.user_id
      and e.created_at > pg_catalog.now() - interval '24 hours'
    limit 2000
  ) capped;

  if v_count >= 2000 then
    raise exception 'Quota exceeded: analytics event limit for this account'
      using errcode = '54000';
  end if;

  return new;
end
$$;

revoke all on function private.mt_app_usage_events_quota_trigger()
  from public, anon, authenticated;

drop trigger if exists mt_app_usage_events_quota on public.app_usage_events;
create trigger mt_app_usage_events_quota
  before insert on public.app_usage_events
  for each row execute function private.mt_app_usage_events_quota_trigger();

-- ---------------------------------------------------------------------------
-- 4. Financial settings: server updated_at (shape capped in section 1)
-- ---------------------------------------------------------------------------

create or replace function private.mt_user_financial_settings_touch_trigger()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end
$$;

revoke all on function private.mt_user_financial_settings_touch_trigger()
  from public, anon, authenticated;

drop trigger if exists mt_user_financial_settings_touch
  on public.user_financial_settings;
create trigger mt_user_financial_settings_touch
  before insert or update on public.user_financial_settings
  for each row execute function private.mt_user_financial_settings_touch_trigger();

-- ---------------------------------------------------------------------------
-- 5. Business membership: members per business + owned businesses per user
--    (mt_create_business inserts the owner row, so this also caps business
--    creation; the whole creation transaction rolls back on quota failure)
-- ---------------------------------------------------------------------------

create or replace function private.mt_business_members_quota_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('moneytrace:quota:members:' || new.business_id::text, 0)
  );

  select pg_catalog.count(*) into v_count
  from (
    select 1 from public.mt_business_members m
    where m.business_id = new.business_id
    limit 100
  ) capped;

  if v_count >= 100 then
    raise exception 'Quota exceeded: member limit for this business'
      using errcode = '54000';
  end if;

  if new.role = 'owner' then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('moneytrace:quota:owned:' || new.user_id::text, 0)
    );

    select pg_catalog.count(*) into v_count
    from (
      select 1 from public.mt_business_members m
      where m.user_id = new.user_id and m.role = 'owner'
      limit 25
    ) capped;

    if v_count >= 25 then
      raise exception 'Quota exceeded: owned business limit for this account'
        using errcode = '54000';
    end if;
  end if;

  return new;
end
$$;

revoke all on function private.mt_business_members_quota_trigger()
  from public, anon, authenticated;

drop trigger if exists mt_business_members_quota on public.mt_business_members;
create trigger mt_business_members_quota
  before insert on public.mt_business_members
  for each row execute function private.mt_business_members_quota_trigger();

-- ---------------------------------------------------------------------------
-- 6. Invitations: pending per business + created per business per 24 h
--    (email sends per invitation are already capped by
--    20261218150000_invitation_send_rate_limit.sql)
-- ---------------------------------------------------------------------------

create or replace function private.mt_business_invitations_quota_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  -- No timestamp forcing here: this table is private (no authenticated
  -- grants), so only the invitation RPC inserts, with server defaults.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('moneytrace:quota:invites:' || new.business_id::text, 0)
  );

  select pg_catalog.count(*) into v_count
  from (
    select 1 from private.mt_business_invitations i
    where i.business_id = new.business_id
      and i.accepted_at is null
      and i.revoked_at is null
      and i.expires_at > pg_catalog.now()
    limit 50
  ) capped;

  if v_count >= 50 then
    raise exception 'Quota exceeded: pending invitation limit for this business'
      using errcode = '54000';
  end if;

  select pg_catalog.count(*) into v_count
  from (
    select 1 from private.mt_business_invitations i
    where i.business_id = new.business_id
      and i.created_at > pg_catalog.now() - interval '24 hours'
    limit 100
  ) capped;

  if v_count >= 100 then
    raise exception 'Quota exceeded: invitation creation limit for this business'
      using errcode = '54000';
  end if;

  return new;
end
$$;

revoke all on function private.mt_business_invitations_quota_trigger()
  from public, anon, authenticated;

drop trigger if exists mt_business_invitations_quota
  on private.mt_business_invitations;
create trigger mt_business_invitations_quota
  before insert on private.mt_business_invitations
  for each row execute function private.mt_business_invitations_quota_trigger();

-- ---------------------------------------------------------------------------
-- 7. Journal lines per entry (backstop; see header note on the RPC)
-- ---------------------------------------------------------------------------

create or replace function private.mt_journal_lines_quota_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'moneytrace:quota:journal-lines:' || new.journal_entry_id::text, 0)
  );

  select pg_catalog.count(*) into v_count
  from (
    select 1 from public.mt_journal_lines l
    where l.business_id = new.business_id
      and l.journal_entry_id = new.journal_entry_id
    limit 1000
  ) capped;

  if v_count >= 1000 then
    raise exception 'Quota exceeded: journal line limit for this entry'
      using errcode = '54000';
  end if;

  return new;
end
$$;

revoke all on function private.mt_journal_lines_quota_trigger()
  from public, anon, authenticated;

drop trigger if exists mt_journal_lines_quota on public.mt_journal_lines;
create trigger mt_journal_lines_quota
  before insert on public.mt_journal_lines
  for each row execute function private.mt_journal_lines_quota_trigger();

comment on function private.mt_transactions_quota_trigger() is
  'Caps personal transactions at 100,000 rows per account and forces server created_at.';
comment on function private.mt_app_usage_events_quota_trigger() is
  'Caps analytics events at 2,000 per account per rolling 24 hours and forces server created_at.';
comment on function private.mt_business_members_quota_trigger() is
  'Caps members at 100 per business and owned businesses at 25 per account.';
comment on function private.mt_business_invitations_quota_trigger() is
  'Caps pending invitations at 50 per business and creation at 100 per business per 24 hours.';
comment on function private.mt_journal_lines_quota_trigger() is
  'Caps journal lines at 1,000 per entry.';
