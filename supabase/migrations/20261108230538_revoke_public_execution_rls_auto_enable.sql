-- MONEYTRACE public-schema RLS auto-enable guard.
--
-- PROVENANCE: reconstructed-equivalent source, not the original historical SQL.
-- The original file is absent from Git history. Its deployed function definition,
-- SECURITY DEFINER flag, search_path, ACL, and the ensure_rls event-trigger
-- definition were read from PostgreSQL catalogs on 2026-11-30.
-- This source recreates that observed behavior for a clean local database.
-- Important limitation: the production ledger name describes revoking client
-- execution, while live catalogs show both the function and its event trigger.
-- The original function/trigger may have been provisioned separately (for example
-- by project setup or manual SQL) before/alongside the recorded migration. This
-- reconstructed source ensures the observed guard exists in a fresh local stack;
-- it does not prove that the historical migration created those objects.

create or replace function public.rls_auto_enable()
returns event_trigger
language plpgsql
security definer
set search_path to 'pg_catalog'
as $function$
declare
  cmd record;
  tbl name;
begin
  for cmd in
    select *
    from pg_event_trigger_ddl_commands()
    where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      and object_type in ('table', 'partitioned table')
  loop
    if cmd.schema_name is not null
      and cmd.schema_name in ('public')
      and cmd.schema_name not in ('pg_catalog', 'information_schema')
      and cmd.schema_name not like 'pg_toast%'
      and cmd.schema_name not like 'pg_temp%' then
      begin
        select c.relname
        into tbl
        from pg_catalog.pg_class c
        where c.oid = cmd.objid;

        execute format(
          'alter table if exists %I.%I enable row level security',
          cmd.schema_name,
          tbl
        );
        raise log 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      exception
        when others then
          raise log 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      end;
    else
      raise log
        'rls_auto_enable: skip % (either system schema or not in enforced list: %.)',
        cmd.object_identity,
        cmd.schema_name;
    end if;
  end loop;
end;
$function$;

revoke all on function public.rls_auto_enable() from public, anon, authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_catalog.pg_event_trigger where evtname = 'ensure_rls') then
    drop event trigger ensure_rls;
  end if;
end;
$$;

create event trigger ensure_rls
  on ddl_command_end
  when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  execute function public.rls_auto_enable();
