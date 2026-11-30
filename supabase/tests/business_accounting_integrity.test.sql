-- Runs only against the disposable local database via `supabase test db`.
-- Every fixture is rolled back at the end of the file.
create extension if not exists pgtap with schema extensions;

begin;
select extensions.plan(29);

create temporary table mt_accounting_test_context (
  user_a uuid not null,
  user_b uuid not null,
  user_viewer uuid not null,
  business_a uuid,
  business_b uuid
) on commit drop;
insert into mt_accounting_test_context(user_a,user_b,user_viewer)
values(gen_random_uuid(),gen_random_uuid(),gen_random_uuid());

insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select user_a,'authenticated','authenticated','accounting-a@example.test','','{}'::jsonb,'{}'::jsonb,now(),now()
from mt_accounting_test_context;
insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select user_b,'authenticated','authenticated','accounting-b@example.test','','{}'::jsonb,'{}'::jsonb,now(),now()
from mt_accounting_test_context;
insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select user_viewer,'authenticated','authenticated','accounting-viewer@example.test','','{}'::jsonb,'{}'::jsonb,now(),now()
from mt_accounting_test_context;

select set_config('request.jwt.claim.sub',user_a::text,true) from mt_accounting_test_context;
update mt_accounting_test_context
set business_a = public.mt_create_business('Accounting test A','ILS');
select set_config('request.jwt.claim.sub',user_b::text,true) from mt_accounting_test_context;
update mt_accounting_test_context
set business_b = public.mt_create_business('Accounting test B','ILS');
insert into public.mt_business_members(business_id,user_id,role)
select business_a,user_viewer,'viewer' from mt_accounting_test_context;
insert into public.mt_business_members(business_id,user_id,role)
select business_a,user_b,'bookkeeper' from mt_accounting_test_context;

select set_config('test.business_a',business_a::text,true),
       set_config('test.business_b',business_b::text,true),
       set_config('test.user_a',user_a::text,true),
       set_config('test.user_b',user_b::text,true),
       set_config('test.user_viewer',user_viewer::text,true)
from mt_accounting_test_context;
select set_config('request.jwt.claim.sub',current_setting('test.user_a'),true);

select extensions.is(
  (select count(*)::integer from public.mt_accounts where business_id=current_setting('test.business_a')::uuid),
  16,
  'business creation seeds the expected chart of accounts'
);
select extensions.ok(
  public.mt_post_journal_entry(
    current_setting('test.business_a')::uuid,date '2026-11-29','Balanced test entry',
    jsonb_build_array(
      jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='1000'),'debit',12.34,'credit',0),
      jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='4000'),'debit',0,'credit',12.34)
    ),
    '00000000-0000-4000-8000-000000000001'::uuid,'manual'
  ) is not null,
  'balanced journal posting succeeds'
);
select set_config('test.balanced_entry',(
  select id::text from public.mt_journal_entries
  where business_id=current_setting('test.business_a')::uuid and idempotency_key='00000000-0000-4000-8000-000000000001'::uuid
),true);
select extensions.is(
  public.mt_post_journal_entry(
    current_setting('test.business_a')::uuid,date '2026-11-29','Balanced test entry',
    jsonb_build_array(
      jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='1000'),'debit',12.34,'credit',0),
      jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='4000'),'debit',0,'credit',12.34)
    ),
    '00000000-0000-4000-8000-000000000001'::uuid,'manual'
  )::text,
  current_setting('test.balanced_entry'),
  'identical retry returns the original journal entry'
);
select extensions.throws_ok(
  $$select public.mt_post_journal_entry(current_setting('test.business_a')::uuid,date '2026-11-29','Different memo',jsonb_build_array(jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='1000'),'debit',12.34,'credit',0),jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='4000'),'debit',0,'credit',12.34)),'00000000-0000-4000-8000-000000000001'::uuid,'manual')$$,
  '23505',
  'Idempotency key was already used with different journal data',
  'reusing a posting key with a different payload is rejected'
);
select set_config('test.entries_before_invalid',(select count(*)::text from public.mt_journal_entries where business_id=current_setting('test.business_a')::uuid),true);
select extensions.throws_ok(
  $$select public.mt_post_journal_entry(current_setting('test.business_a')::uuid,date '2026-11-29','Unbalanced',jsonb_build_array(jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='1000'),'debit',10,'credit',0),jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='4000'),'debit',0,'credit',9)),'00000000-0000-4000-8000-000000000002'::uuid,'manual')$$,
  '22023',
  'Journal entry is not balanced after cent normalization',
  'unbalanced entries are rejected'
);
select extensions.is(
  (select count(*)::text from public.mt_journal_entries where business_id=current_setting('test.business_a')::uuid),
  current_setting('test.entries_before_invalid'),
  'failed posting leaves no partial journal entry'
);

select set_config('test.half_cent_entry',public.mt_post_journal_entry(
  current_setting('test.business_a')::uuid,date '2026-11-29','Half-cent normalization',
  jsonb_build_array(
    jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='1000'),'debit',0.005,'credit',0),
    jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='4000'),'debit',0,'credit',0.005)
  ),
  '00000000-0000-4000-8000-000000000003'::uuid,'manual'
)::text,true);
select extensions.is(
  (select sum(debit) from public.mt_journal_lines where journal_entry_id=current_setting('test.half_cent_entry')::uuid),
  0.01::numeric,
  'half-cent debit is rounded before storage'
);
select extensions.is(
  (select sum(debit) from public.mt_journal_lines where journal_entry_id=current_setting('test.half_cent_entry')::uuid),
  (select sum(credit) from public.mt_journal_lines where journal_entry_id=current_setting('test.half_cent_entry')::uuid),
  'stored half-cent entry balances after rounding'
);
select extensions.throws_ok(
  $$select public.mt_post_journal_entry(current_setting('test.business_a')::uuid,date '2026-11-29','Aggregate half-cent mismatch',jsonb_build_array(jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='1000'),'debit',0.005,'credit',0),jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='1100'),'debit',0.005,'credit',0),jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='1200'),'debit',0.005,'credit',0),jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='4000'),'debit',0,'credit',0.015)),'00000000-0000-4000-8000-000000000004'::uuid,'manual')$$,
  '22023',
  'Journal entry is not balanced after cent normalization',
  'aggregate raw totals cannot hide per-line rounding imbalance'
);
select extensions.throws_ok(
  $$select public.mt_post_journal_entry(current_setting('test.business_a')::uuid,date '2026-11-29','Sub-cent amount',jsonb_build_array(jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='1000'),'debit',0.004,'credit',0),jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='4000'),'debit',0,'credit',0.004)),'00000000-0000-4000-8000-000000000005'::uuid,'manual')$$,
  '22023',
  'Invalid journal line after cent normalization',
  'amounts that round to zero are rejected'
);
select extensions.throws_ok(
  $$select public.mt_post_journal_entry(current_setting('test.business_a')::uuid,date '2026-02-30','Invalid calendar date','[]'::jsonb,'00000000-0000-4000-8000-000000000006'::uuid,'manual')$$,
  '22008',
  null,
  'invalid calendar dates are rejected by PostgreSQL date parsing'
);
select extensions.throws_ok(
  $$select public.mt_post_journal_entry(current_setting('test.business_a')::uuid,'infinity'::date,'Infinite date','[]'::jsonb,'00000000-0000-4000-8000-000000000007'::uuid,'manual')$$,
  '22023',
  'Invalid journal date or memo',
  'infinite accounting dates are rejected'
);

select set_config('test.reversal_entry',public.mt_reverse_journal_entry(
  current_setting('test.business_a')::uuid,current_setting('test.balanced_entry')::uuid,
  'Test correction','00000000-0000-4000-8000-000000000008'::uuid
)::text,true);
select extensions.ok(not exists (
  select 1 from (
    (select account_id,debit as left_debit,credit as left_credit,description
     from public.mt_journal_lines where journal_entry_id=current_setting('test.balanced_entry')::uuid
     except all
     select account_id,credit as left_debit,debit as left_credit,description
     from public.mt_journal_lines where journal_entry_id=current_setting('test.reversal_entry')::uuid)
    union all
    (select account_id,credit as left_debit,debit as left_credit,description
     from public.mt_journal_lines where journal_entry_id=current_setting('test.reversal_entry')::uuid
     except all
     select account_id,debit as left_debit,credit as left_credit,description
     from public.mt_journal_lines where journal_entry_id=current_setting('test.balanced_entry')::uuid)
  ) differences
), 'reversal lines exactly mirror the original entry');
select extensions.is(
  public.mt_reverse_journal_entry(current_setting('test.business_a')::uuid,current_setting('test.balanced_entry')::uuid,'Test correction','00000000-0000-4000-8000-000000000008'::uuid)::text,
  current_setting('test.reversal_entry'),
  'identical reversal retry returns the original reversal'
);
select extensions.throws_ok(
  $$select public.mt_reverse_journal_entry(current_setting('test.business_a')::uuid,current_setting('test.balanced_entry')::uuid,'Second correction','00000000-0000-4000-8000-000000000009'::uuid)$$,
  '23505',
  'Journal entry has already been reversed',
  'a second reversal with another key is rejected'
);
select extensions.throws_ok(
  $$select public.mt_reverse_journal_entry(current_setting('test.business_a')::uuid,current_setting('test.reversal_entry')::uuid,'Reverse a reversal','00000000-0000-4000-8000-000000000010'::uuid)$$,
  '22023',
  'A reversal entry cannot itself be reversed',
  'a reversal entry cannot be reversed again'
);

select extensions.throws_ok(
  $$insert into public.mt_journal_lines(business_id,journal_entry_id,account_id,debit,credit) values(current_setting('test.business_a')::uuid,current_setting('test.balanced_entry')::uuid,(select id from public.mt_accounts where business_id=current_setting('test.business_b')::uuid and code='1000'),1,0)$$,
  '23503',
  null,
  'composite foreign key rejects an account from another business'
);
select extensions.ok(not pg_catalog.has_table_privilege('authenticated','public.mt_journal_entries','INSERT'),
  'authenticated clients cannot directly insert posted journal entries');
select extensions.ok(not pg_catalog.has_function_privilege('anon','public.mt_post_journal_entry(uuid,date,text,jsonb,uuid,text)','EXECUTE'),
  'anonymous clients cannot execute the posting RPC');
select extensions.ok(not exists(
  select 1 from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','private') and p.proname like 'mt_%'
    and p.prosecdef and not (p.proconfig @> array['search_path=""']::text[])
), 'every accounting SECURITY DEFINER function uses an empty search path');
select extensions.ok(
  not pg_catalog.has_function_privilege('anon','public.mt_create_business(text,character)','EXECUTE')
  and not pg_catalog.has_function_privilege('anon','public.mt_reverse_journal_entry(uuid,uuid,text,uuid)','EXECUTE'),
  'anonymous clients cannot execute business creation or reversal RPCs'
);

set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.user_a'),true);
select extensions.is(
  (select count(*)::integer from public.mt_businesses where id=current_setting('test.business_b')::uuid),
  0,
  'member cannot read another business'
);
select extensions.throws_ok(
  $$select public.mt_post_journal_entry(current_setting('test.business_b')::uuid,date '2026-11-29','Cross-business posting',jsonb_build_array(jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_b')::uuid and code='1000'),'debit',1,'credit',0),jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_b')::uuid and code='4000'),'debit',0,'credit',1)),'00000000-0000-4000-8000-000000000011'::uuid,'manual')$$,
  '42501',
  'Insufficient business permission',
  'member cannot post into another business'
);
reset role;

select set_config('request.jwt.claim.sub',current_setting('test.user_b'),true);
set local role authenticated;
select extensions.ok(public.mt_post_journal_entry(
  current_setting('test.business_a')::uuid,date '2026-11-29','Bookkeeper posting',
  jsonb_build_array(
    jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='1000'),'debit',2,'credit',0),
    jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='4000'),'debit',0,'credit',2)
  ),
  '00000000-0000-4000-8000-000000000013'::uuid,'manual'
) is not null, 'bookkeeper can post a journal entry');
select extensions.throws_ok(
  $$select public.mt_reverse_journal_entry(current_setting('test.business_a')::uuid,current_setting('test.balanced_entry')::uuid,'Bookkeeper reversal','00000000-0000-4000-8000-000000000014'::uuid)$$,
  '42501',
  'Insufficient business permission',
  'bookkeeper cannot reverse a journal entry'
);
reset role;

select set_config('request.jwt.claim.sub',current_setting('test.user_viewer'),true);
set local role authenticated;
select extensions.is(
  (select count(*)::integer from public.mt_accounts where business_id=current_setting('test.business_a')::uuid),
  16,
  'viewer can read their business chart of accounts'
);
select extensions.is(
  (select count(*)::integer from public.mt_business_members where business_id=current_setting('test.business_a')::uuid),
  0,
  'viewer cannot read the business membership directory'
);
select extensions.is(
  (select count(*)::integer from public.mt_audit_events where business_id=current_setting('test.business_a')::uuid),
  0,
  'viewer cannot read business audit events'
);
select extensions.throws_ok(
  $$select public.mt_post_journal_entry(current_setting('test.business_a')::uuid,date '2026-11-29','Viewer posting',jsonb_build_array(jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='1000'),'debit',1,'credit',0),jsonb_build_object('account_id',(select id from public.mt_accounts where business_id=current_setting('test.business_a')::uuid and code='4000'),'debit',0,'credit',1)),'00000000-0000-4000-8000-000000000012'::uuid,'manual')$$,
  '42501',
  'Insufficient business permission',
  'viewer role cannot post journal entries'
);
reset role;

select * from extensions.finish();
rollback;
