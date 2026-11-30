-- MONEYTRACE personal-data schema baseline.
--
-- PROVENANCE: reconstructed-equivalent source, not the original historical SQL.
-- On 2026-11-30, read-only catalog inspection of the production project confirmed
-- these deployed table definitions, constraints, indexes, RLS policies and client
-- grants. No transaction rows or analytics rows are copied into local databases.
-- The original creation sources were not present in Git history or the migration
-- directory. This baseline exists so a fresh local reset has the prerequisites
-- required by the later RLS optimization migration.
--
-- This migration is schema-only and idempotent for existing table names. It does
-- not seed, update, delete, or import production data.

create table if not exists public.transactions (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  description text not null,
  category text not null,
  date date not null,
  type text not null check (type = any (array['income'::text, 'expense'::text])),
  amount numeric not null check (amount >= 0::numeric),
  created_at timestamptz not null default now()
);

create index if not exists transactions_user_id_idx
  on public.transactions using btree (user_id);

alter table public.transactions enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'public' and tablename = 'transactions'
      and policyname = 'Users can view own transactions'
  ) then
    create policy "Users can view own transactions"
      on public.transactions for select to authenticated
      using (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'public' and tablename = 'transactions'
      and policyname = 'Users can insert own transactions'
  ) then
    create policy "Users can insert own transactions"
      on public.transactions for insert to authenticated
      with check (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'public' and tablename = 'transactions'
      and policyname = 'Users can update own transactions'
  ) then
    create policy "Users can update own transactions"
      on public.transactions for update to authenticated
      using (auth.uid() = user_id)
      with check (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'public' and tablename = 'transactions'
      and policyname = 'Users can delete own transactions'
  ) then
    create policy "Users can delete own transactions"
      on public.transactions for delete to authenticated
      using (auth.uid() = user_id);
  end if;
end;
$$;

revoke all on table public.transactions from public, anon, authenticated;
grant select, insert, update, delete on table public.transactions to authenticated;

create table if not exists public.app_usage_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_name text not null
    constraint app_usage_events_event_name_check
    check (event_name = any (array['app_open'::text, 'feature_view'::text, 'transaction_created'::text])),
  feature_name text
    constraint app_usage_events_feature_length
    check (feature_name is null or char_length(feature_name) <= 80),
  created_at timestamptz not null default now()
);

create index if not exists app_usage_events_created_idx
  on public.app_usage_events using btree (created_at desc);
create index if not exists app_usage_events_user_idx
  on public.app_usage_events using btree (user_id, created_at desc);

alter table public.app_usage_events enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'public' and tablename = 'app_usage_events'
      and policyname = 'Admins read analytics events'
  ) then
    create policy "Admins read analytics events"
      on public.app_usage_events for select to authenticated
      using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
  end if;

  if not exists (
    select 1 from pg_catalog.pg_policies
    where schemaname = 'public' and tablename = 'app_usage_events'
      and policyname = 'Users insert own analytics events'
  ) then
    create policy "Users insert own analytics events"
      on public.app_usage_events for insert to authenticated
      with check (auth.uid() = user_id);
  end if;
end;
$$;

revoke all on table public.app_usage_events from public, anon, authenticated;
grant insert, select on table public.app_usage_events to authenticated;
revoke all on sequence public.app_usage_events_id_seq from public, anon, authenticated;
grant usage, select on sequence public.app_usage_events_id_seq to authenticated;
