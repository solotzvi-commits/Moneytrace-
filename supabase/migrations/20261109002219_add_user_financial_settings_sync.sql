-- MONEYTRACE per-account financial preferences synchronization.
--
-- PROVENANCE: reconstructed-equivalent source, not the original historical SQL.
-- The deployed table columns, defaults, primary/foreign keys, RLS policies,
-- policy predicates and effective authenticated grants were read from PostgreSQL
-- catalogs on 2026-11-30. The original migration file was not found in Git history.
-- This source reproduces the observed schema for clean local resets.

create table if not exists public.user_financial_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_financial_settings enable row level security;

drop policy if exists "Users can read own financial settings"
  on public.user_financial_settings;
create policy "Users can read own financial settings"
  on public.user_financial_settings
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own financial settings"
  on public.user_financial_settings;
create policy "Users can insert own financial settings"
  on public.user_financial_settings
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own financial settings"
  on public.user_financial_settings;
create policy "Users can update own financial settings"
  on public.user_financial_settings
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

revoke all on table public.user_financial_settings from public, anon, authenticated;
grant select, insert, update on table public.user_financial_settings to authenticated;
