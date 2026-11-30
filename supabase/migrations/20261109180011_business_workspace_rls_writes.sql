-- Production migration version: 20261109180011.
-- Source recovery note: this SQL body was found in Git under the alternate local
-- filename 202611090002_business_workspace_rls_writes.sql. The resulting live
-- policies, table grants and removal of the earlier write RPC were verified
-- read-only on 2026-11-30. The originally-applied file name was not available.
drop function if exists public.mt_save_business_workspace(jsonb, integer);

drop policy if exists mt_business_workspace_insert_own on public.mt_business_workspace_data;
create policy mt_business_workspace_insert_own
  on public.mt_business_workspace_data
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists mt_business_workspace_update_own on public.mt_business_workspace_data;
create policy mt_business_workspace_update_own
  on public.mt_business_workspace_data
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.mt_business_workspace_data from anon, authenticated;
grant select, insert, update on public.mt_business_workspace_data to authenticated;
