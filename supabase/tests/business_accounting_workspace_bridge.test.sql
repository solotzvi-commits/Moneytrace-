-- Stage B workspace-link and source-event integrity tests.
-- Runs only against the disposable local database via `supabase test db`.
begin;
select extensions.plan(20);

create temporary table mt_workspace_bridge_context (
  user_a uuid not null,
  user_b uuid not null,
  user_viewer uuid not null,
  business_a uuid,
  business_b uuid
) on commit drop;
insert into mt_workspace_bridge_context(user_a,user_b,user_viewer)
values(gen_random_uuid(),gen_random_uuid(),gen_random_uuid());

insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select user_a,'authenticated','authenticated','bridge-a@example.test','','{}'::jsonb,'{}'::jsonb,now(),now()
from mt_workspace_bridge_context;
insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select user_b,'authenticated','authenticated','bridge-b@example.test','','{}'::jsonb,'{}'::jsonb,now(),now()
from mt_workspace_bridge_context;
insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select user_viewer,'authenticated','authenticated','bridge-viewer@example.test','','{}'::jsonb,'{}'::jsonb,now(),now()
from mt_workspace_bridge_context;

select set_config('request.jwt.claim.sub',user_a::text,true) from mt_workspace_bridge_context;
update mt_workspace_bridge_context
set business_a=public.mt_get_or_create_workspace_business('Bridge test business','ILS');

select extensions.ok(
  (select business_a is not null from mt_workspace_bridge_context),
  'workspace business is created for the authenticated owner'
);
select extensions.is(
  public.mt_get_or_create_workspace_business('Renamed but same workspace','ILS')::text,
  (select business_a::text from mt_workspace_bridge_context),
  'repeated workspace provisioning returns the same business'
);
select extensions.is(
  (select count(*)::integer from private.mt_workspace_business_links where user_id=(select user_a from mt_workspace_bridge_context)),
  1,
  'one user workspace has exactly one relational business link'
);
select extensions.is(
  (select role from public.mt_business_members where business_id=(select business_a from mt_workspace_bridge_context) and user_id=(select user_a from mt_workspace_bridge_context)),
  'owner',
  'workspace provisioning creates owner membership'
);
select extensions.is(
  (select count(*)::integer from public.mt_accounts where business_id=(select business_a from mt_workspace_bridge_context)),
  16,
  'workspace provisioning seeds the standard chart of accounts'
);

select set_config('test.bridge_entry',public.mt_post_business_source_event(
  (select business_a from mt_workspace_bridge_context),
  'customer_receipt','receipt-bridge-001',date '2026-11-30',
  'Customer receipt · bridge test',125.75
)::text,true);
select extensions.ok(
  current_setting('test.bridge_entry') is not null,
  'valid customer receipt creates a journal entry'
);
select extensions.ok(
  exists(
    select 1 from public.mt_journal_lines l
    join public.mt_accounts a on a.id=l.account_id and a.business_id=l.business_id
    where l.journal_entry_id=current_setting('test.bridge_entry')::uuid
      and a.code='1000' and l.debit=125.75 and l.credit=0
  ) and exists(
    select 1 from public.mt_journal_lines l
    join public.mt_accounts a on a.id=l.account_id and a.business_id=l.business_id
    where l.journal_entry_id=current_setting('test.bridge_entry')::uuid
      and a.code='4000' and l.debit=0 and l.credit=125.75
  ),
  'customer receipt uses the server-owned cash and sales accounts'
);
select extensions.is(
  public.mt_post_business_source_event(
    (select business_a from mt_workspace_bridge_context),
    'customer_receipt','receipt-bridge-001',date '2026-11-30',
    'Customer receipt · bridge test',125.75
  )::text,
  current_setting('test.bridge_entry'),
  'identical customer receipt retry returns the original journal entry'
);
select extensions.is(
  (select count(*)::integer from private.mt_business_source_events
   where business_id=(select business_a from mt_workspace_bridge_context)
     and source_type='customer_receipt' and source_id='receipt-bridge-001'),
  1,
  'identical retries create only one customer source-event record'
);

select set_config('test.supplier_entry',public.mt_post_business_source_event(
  (select business_a from mt_workspace_bridge_context),
  'supplier_payment','supplier-bridge-001',date '2026-11-30',
  'Supplier payment · bridge test',20
)::text,true);
select extensions.ok(
  current_setting('test.supplier_entry') is not null
  and exists(
    select 1 from public.mt_journal_lines l
    join public.mt_accounts a on a.id=l.account_id and a.business_id=l.business_id
    where l.journal_entry_id=current_setting('test.supplier_entry')::uuid
      and a.code='5500' and l.debit=20 and l.credit=0
  ) and exists(
    select 1 from public.mt_journal_lines l
    join public.mt_accounts a on a.id=l.account_id and a.business_id=l.business_id
    where l.journal_entry_id=current_setting('test.supplier_entry')::uuid
      and a.code='1000' and l.debit=0 and l.credit=20
  ),
  'supplier payment uses the server-owned expense and cash accounts'
);

select set_config('test.other_income_entry',public.mt_post_business_source_event(
  (select business_a from mt_workspace_bridge_context),
  'other_income','income-bridge-001',date '2026-11-30',
  'Other income · bridge test',7.5
)::text,true);
select extensions.ok(
  exists(
    select 1 from public.mt_journal_lines l
    join public.mt_accounts a on a.id=l.account_id and a.business_id=l.business_id
    where l.journal_entry_id=current_setting('test.other_income_entry')::uuid
      and a.code='1000' and l.debit=7.5 and l.credit=0
  ) and exists(
    select 1 from public.mt_journal_lines l
    join public.mt_accounts a on a.id=l.account_id and a.business_id=l.business_id
    where l.journal_entry_id=current_setting('test.other_income_entry')::uuid
      and a.code='4100' and l.debit=0 and l.credit=7.5
  ),
  'other income uses the server-owned cash and other-income accounts'
);

select set_config('test.other_expense_entry',public.mt_post_business_source_event(
  (select business_a from mt_workspace_bridge_context),
  'other_expense','expense-bridge-001',date '2026-11-30',
  'Other expense · bridge test',6.25
)::text,true);
select extensions.ok(
  exists(
    select 1 from public.mt_journal_lines l
    join public.mt_accounts a on a.id=l.account_id and a.business_id=l.business_id
    where l.journal_entry_id=current_setting('test.other_expense_entry')::uuid
      and a.code='5500' and l.debit=6.25 and l.credit=0
  ) and exists(
    select 1 from public.mt_journal_lines l
    join public.mt_accounts a on a.id=l.account_id and a.business_id=l.business_id
    where l.journal_entry_id=current_setting('test.other_expense_entry')::uuid
      and a.code='1000' and l.debit=0 and l.credit=6.25
  ),
  'other expense uses the server-owned expense and cash accounts'
);

select extensions.throws_ok(
  $$select public.mt_post_business_source_event((select business_a from mt_workspace_bridge_context),'customer_receipt','receipt-bridge-001',date '2026-11-30','Changed receipt amount',126)$$,
  '23505',
  'Source identity was already posted with a different payload',
  'same source identity cannot be reused with changed financial data'
);
select extensions.throws_ok(
  $$select public.mt_post_business_source_event((select business_a from mt_workspace_bridge_context),'supplier_payment','supplier-bridge-invalid',date '2026-11-30','Sub-cent payment',0.004)$$,
  '22023',
  'Source amount must round to at least one cent',
  'cash source amounts that round to zero are rejected'
);
select extensions.is(
  (select count(*)::integer from private.mt_business_source_events
   where business_id=(select business_a from mt_workspace_bridge_context)),
  4,
  'failed source-event requests leave no source-event records'
);

select set_config('request.jwt.claim.sub',(select user_b::text from mt_workspace_bridge_context),true);
select extensions.throws_ok(
  $$select public.mt_post_business_source_event((select business_a from mt_workspace_bridge_context),'customer_receipt','cross-business-001',date '2026-11-30','Cross-business posting',125)$$,
  '42501',
  'Insufficient business permission',
  'a user cannot post source events into another workspace business'
);

select extensions.ok(
  not has_table_privilege('authenticated','private.mt_workspace_business_links','SELECT')
  and not has_table_privilege('authenticated','private.mt_business_source_events','SELECT')
  and not has_table_privilege('authenticated','private.mt_business_source_events','INSERT'),
  'authenticated clients cannot directly read or write private bridge tables'
);
select extensions.ok(
  not has_function_privilege('anon','public.mt_get_or_create_workspace_business(text,character)','EXECUTE')
  and not has_function_privilege('anon','public.mt_post_business_source_event(uuid,text,text,date,text,numeric)','EXECUTE'),
  'anonymous clients cannot execute bridge RPCs'
);
select extensions.ok(
  (select relrowsecurity from pg_class where oid='private.mt_workspace_business_links'::regclass)
  and (select relrowsecurity from pg_class where oid='private.mt_business_source_events'::regclass),
  'both private bridge tables have row-level security enabled'
);

insert into public.mt_business_members(business_id,user_id,role)
select business_a,user_viewer,'viewer' from mt_workspace_bridge_context;
select set_config('test.viewer_user',(select user_viewer::text from mt_workspace_bridge_context),true);
select set_config('test.viewer_business',(select business_a::text from mt_workspace_bridge_context),true);
select set_config('request.jwt.claim.sub',current_setting('test.viewer_user'),true);
set local role authenticated;
select extensions.throws_ok(
  $$select public.mt_post_business_source_event(current_setting('test.viewer_business')::uuid,'customer_receipt','viewer-post-001',date '2026-11-30','Viewer posting',10)$$,
  '42501',
  'Insufficient business permission',
  'viewer role cannot post source events'
);
reset role;

select * from extensions.finish();
rollback;
