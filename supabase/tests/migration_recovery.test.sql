-- Runs only against the disposable local Supabase database.
-- Validates the reconstructed schema baseline and the deployed RLS/grant model.
create extension if not exists pgtap with schema extensions;

begin;
select extensions.plan(47);

select extensions.ok(to_regclass('public.transactions') is not null,
  'personal transactions table exists');
select extensions.ok(to_regclass('public.app_usage_events') is not null,
  'coarse usage analytics table exists');
select extensions.ok(to_regclass('public.user_financial_settings') is not null,
  'per-user financial settings table exists');
select extensions.ok(to_regclass('public.mt_business_workspace_data') is not null,
  'Business Mode workspace cloud table exists');

select extensions.ok((select relrowsecurity from pg_class where oid='public.transactions'::regclass),
  'transactions has row-level security enabled');
select extensions.ok((select relrowsecurity from pg_class where oid='public.app_usage_events'::regclass),
  'usage analytics has row-level security enabled');
select extensions.ok((select relrowsecurity from pg_class where oid='public.user_financial_settings'::regclass),
  'financial settings has row-level security enabled');
select extensions.ok((select relrowsecurity from pg_class where oid='public.mt_business_workspace_data'::regclass),
  'Business Mode workspace has row-level security enabled');

select extensions.is((select count(*)::integer from pg_policies where schemaname='public' and tablename='transactions' and policyname='Users can view own transactions'),1,
  'transactions has an owner-scoped select policy');
select extensions.is((select count(*)::integer from pg_policies where schemaname='public' and tablename='transactions' and policyname='Users can insert own transactions'),1,
  'transactions has an owner-scoped insert policy');
select extensions.is((select count(*)::integer from pg_policies where schemaname='public' and tablename='transactions' and policyname='Users can update own transactions'),1,
  'transactions has an owner-scoped update policy');
select extensions.is((select count(*)::integer from pg_policies where schemaname='public' and tablename='transactions' and policyname='Users can delete own transactions'),1,
  'transactions has an owner-scoped delete policy');

select extensions.is((select count(*)::integer from pg_policies where schemaname='public' and tablename='app_usage_events' and policyname='Admins read analytics events'),1,
  'analytics reads are restricted to admin app metadata');
select extensions.is((select count(*)::integer from pg_policies where schemaname='public' and tablename='app_usage_events' and policyname='Users insert own analytics events'),1,
  'analytics inserts are restricted to the owning account');

select extensions.is((select count(*)::integer from pg_policies where schemaname='public' and tablename='user_financial_settings' and policyname='Users can read own financial settings'),1,
  'financial settings has an owner-scoped select policy');
select extensions.is((select count(*)::integer from pg_policies where schemaname='public' and tablename='user_financial_settings' and policyname='Users can insert own financial settings'),1,
  'financial settings has an owner-scoped insert policy');
select extensions.is((select count(*)::integer from pg_policies where schemaname='public' and tablename='user_financial_settings' and policyname='Users can update own financial settings'),1,
  'financial settings has an owner-scoped update policy');

select extensions.is((select count(*)::integer from pg_policies where schemaname='public' and tablename='mt_business_workspace_data' and policyname='mt_business_workspace_select_own'),1,
  'Business Mode workspace has an owner-scoped select policy');
select extensions.is((select count(*)::integer from pg_policies where schemaname='public' and tablename='mt_business_workspace_data' and policyname='mt_business_workspace_insert_own'),1,
  'Business Mode workspace has an owner-scoped insert policy');
select extensions.is((select count(*)::integer from pg_policies where schemaname='public' and tablename='mt_business_workspace_data' and policyname='mt_business_workspace_update_own'),1,
  'Business Mode workspace has an owner-scoped update policy');

select extensions.is((select count(*)::integer from pg_event_trigger where evtname='ensure_rls' and evtevent='ddl_command_end' and evttags @> array['CREATE TABLE','CREATE TABLE AS','SELECT INTO']::text[]),1,
  'new public tables are covered by the RLS auto-enable event trigger');
select extensions.ok(exists (
  select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='rls_auto_enable' and p.prorettype='pg_catalog.event_trigger'::regtype
), 'RLS auto-enable event trigger function exists');
select extensions.ok((select prosecdef from pg_proc where oid='public.rls_auto_enable()'::regprocedure),
  'RLS auto-enable function is SECURITY DEFINER');
select extensions.ok((select coalesce(proconfig,'{}'::text[]) @> array['search_path=pg_catalog']::text[] from pg_proc where oid='public.rls_auto_enable()'::regprocedure),
  'RLS auto-enable function has a fixed pg_catalog search path');
select extensions.ok(not has_function_privilege('anon','public.rls_auto_enable()','EXECUTE'),
  'anonymous users cannot execute the RLS auto-enable function');
select extensions.ok(not has_function_privilege('authenticated','public.rls_auto_enable()','EXECUTE'),
  'authenticated users cannot execute the RLS auto-enable function');

select extensions.ok(to_regclass('public.transactions_user_id_idx') is not null,
  'transactions has a user lookup index');
select extensions.ok(to_regclass('public.app_usage_events_created_idx') is not null,
  'analytics has a created-at index');
select extensions.ok(to_regclass('public.app_usage_events_user_idx') is not null,
  'analytics has a user and created-at index');

select extensions.ok(has_table_privilege('authenticated','public.transactions','SELECT'),
  'authenticated users can read transactions subject to RLS');
select extensions.ok(has_table_privilege('authenticated','public.transactions','INSERT'),
  'authenticated users can insert transactions subject to RLS');
select extensions.ok(has_table_privilege('authenticated','public.transactions','UPDATE'),
  'authenticated users can update transactions subject to RLS');
select extensions.ok(has_table_privilege('authenticated','public.transactions','DELETE'),
  'authenticated users can delete transactions subject to RLS');
select extensions.ok(not has_table_privilege('authenticated','public.transactions','TRUNCATE'),
  'authenticated users cannot truncate transactions');

select extensions.ok(has_table_privilege('authenticated','public.app_usage_events','INSERT'),
  'authenticated users can insert their own analytics events');
select extensions.ok(has_table_privilege('authenticated','public.app_usage_events','SELECT'),
  'authenticated admins can read analytics events through RLS');
select extensions.ok(not has_table_privilege('authenticated','public.app_usage_events','UPDATE'),
  'authenticated users cannot update analytics events');
select extensions.ok(not has_table_privilege('authenticated','public.app_usage_events','DELETE'),
  'authenticated users cannot delete analytics events');
select extensions.ok(has_sequence_privilege('authenticated','public.app_usage_events_id_seq','USAGE'),
  'authenticated analytics inserts can use the identity sequence');

select extensions.ok(has_table_privilege('authenticated','public.user_financial_settings','SELECT'),
  'authenticated users can read their financial settings subject to RLS');
select extensions.ok(has_table_privilege('authenticated','public.user_financial_settings','INSERT'),
  'authenticated users can insert their financial settings subject to RLS');
select extensions.ok(has_table_privilege('authenticated','public.user_financial_settings','UPDATE'),
  'authenticated users can update their financial settings subject to RLS');
select extensions.ok(not has_table_privilege('authenticated','public.user_financial_settings','DELETE'),
  'authenticated users cannot delete financial settings directly');

select extensions.ok(has_table_privilege('authenticated','public.mt_business_workspace_data','SELECT'),
  'authenticated users can read their Business Mode workspace subject to RLS');
select extensions.ok(has_table_privilege('authenticated','public.mt_business_workspace_data','INSERT'),
  'authenticated users can create their Business Mode workspace subject to RLS');
select extensions.ok(has_table_privilege('authenticated','public.mt_business_workspace_data','UPDATE'),
  'authenticated users can update their Business Mode workspace subject to RLS');
select extensions.ok(not has_table_privilege('authenticated','public.mt_business_workspace_data','DELETE'),
  'authenticated users cannot delete their Business Mode workspace directly');

select * from extensions.finish();
rollback;
