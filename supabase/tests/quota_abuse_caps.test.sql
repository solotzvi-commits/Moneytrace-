-- Quota / abuse caps tests (20261218200000_quota_abuse_caps.sql).
-- Run only against the disposable local Supabase database.
-- Every fixture is rolled back at the end of the file.
create extension if not exists pgtap with schema extensions;

begin;
select extensions.plan(20);

create temporary table mt_quota_context (
  user_main uuid not null,
  user_usage uuid not null,
  user_tx uuid not null,
  user_owner uuid not null,
  business_id uuid,
  entry_id uuid,
  account_id uuid
) on commit drop;

insert into mt_quota_context
values (gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),
        null,null,null);

insert into auth.users(
  id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,
  email_confirmed_at,created_at,updated_at
)
select u.id,'authenticated','authenticated',u.email,'','{}'::jsonb,'{}'::jsonb,
       now(),now(),now()
from (
  select user_main as id,'quota-main@example.test' as email from mt_quota_context
  union all select user_usage,'quota-usage@example.test' from mt_quota_context
  union all select user_tx,'quota-tx@example.test' from mt_quota_context
  union all select user_owner,'quota-owner@example.test' from mt_quota_context
) u;

select set_config('test.user_main',user_main::text,true),
       set_config('test.user_usage',user_usage::text,true),
       set_config('test.user_tx',user_tx::text,true),
       set_config('test.user_owner',user_owner::text,true)
from mt_quota_context;

-- Row-shape caps on personal transactions.
select extensions.throws_ok(
  $$insert into public.transactions(id,user_id,description,category,date,type,amount)
    values('quota-long-desc',current_setting('test.user_main')::uuid,
           repeat('x',501),'other',date '2026-12-01','expense',10)$$,
  '23514', null,
  'transaction description over 500 chars is rejected'
);
select extensions.throws_ok(
  $$insert into public.transactions(id,user_id,description,category,date,type,amount)
    values('quota-zero-amount',current_setting('test.user_main')::uuid,
           'Zero','other',date '2026-12-01','expense',0)$$,
  '23514', null,
  'zero transaction amount is rejected'
);
select extensions.throws_ok(
  $$insert into public.transactions(id,user_id,description,category,date,type,amount)
    values('quota-huge-amount',current_setting('test.user_main')::uuid,
           'Huge','other',date '2026-12-01','expense',1000000001)$$,
  '23514', null,
  'transaction amount over the cap is rejected'
);
insert into public.transactions(id,user_id,description,category,date,type,amount,created_at)
values('quota-valid',current_setting('test.user_main')::uuid,
       'Valid','other',date '2026-12-01','expense',10,now()-interval '30 days');
select extensions.ok(
  (select created_at > now()-interval '1 minute'
   from public.transactions where id='quota-valid'),
  'transaction created_at is forced to the server clock'
);

-- Financial settings shape/size cap and server updated_at.
select extensions.throws_ok(
  $$insert into public.user_financial_settings(user_id,settings)
    values(current_setting('test.user_main')::uuid,'[1,2,3]'::jsonb)$$,
  '23514', null,
  'non-object financial settings are rejected'
);
select extensions.throws_ok(
  $$insert into public.user_financial_settings(user_id,settings)
    values(current_setting('test.user_main')::uuid,
           jsonb_build_object('k',(select string_agg(md5(s.g::text),'')
                                  from generate_series(1,40000) as s(g))))$$,
  '23514', null,
  'financial settings over 1 MiB are rejected'
);
insert into public.user_financial_settings(user_id,settings,updated_at)
values(current_setting('test.user_main')::uuid,
       '{"mt_month_limit":"5000"}'::jsonb,now()-interval '30 days');
select extensions.ok(
  (select updated_at > now()-interval '1 minute'
   from public.user_financial_settings
   where user_id=current_setting('test.user_main')::uuid),
  'financial settings updated_at is forced to the server clock'
);

-- Analytics: server timestamp, then the rolling 24 h cap.
insert into public.app_usage_events(user_id,event_name,created_at)
values(current_setting('test.user_main')::uuid,'app_open',now()-interval '30 days');
select extensions.ok(
  (select created_at > now()-interval '1 minute'
   from public.app_usage_events
   where user_id=current_setting('test.user_main')::uuid),
  'analytics created_at is forced to the server clock'
);
insert into public.app_usage_events(user_id,event_name)
select current_setting('test.user_usage')::uuid,'feature_view'
from generate_series(1,2000) as s(g);
select extensions.throws_ok(
  $$insert into public.app_usage_events(user_id,event_name)
    values(current_setting('test.user_usage')::uuid,'feature_view')$$,
  '54000', 'Quota exceeded: analytics event limit for this account',
  'analytics events are capped at 2000 per account per 24 hours'
);

-- Personal transaction row quota. Fixture rows are loaded with triggers
-- disabled so the test does not pay 100,000 quota counts; the cap itself
-- is then exercised by one real insert.
set local session_replication_role = replica;
insert into public.transactions(id,user_id,description,category,date,type,amount)
select 'quota-bulk-'||g,current_setting('test.user_tx')::uuid,
       'Bulk','other',date '2026-12-01','expense',1
from generate_series(1,100000) as s(g);
set local session_replication_role = origin;
select extensions.is(
  (select count(*)::integer from public.transactions
   where user_id=current_setting('test.user_tx')::uuid),
  100000,
  'bulk fixture loaded 100000 transactions'
);
select extensions.throws_ok(
  $$insert into public.transactions(id,user_id,description,category,date,type,amount)
    values('quota-one-too-many',current_setting('test.user_tx')::uuid,
           'Overflow','other',date '2026-12-01','expense',1)$$,
  '54000', 'Quota exceeded: transaction limit for this account',
  'personal transactions are capped at 100000 per account'
);

-- Business membership caps.
select set_config('request.jwt.claim.sub',current_setting('test.user_owner'),true);
update mt_quota_context
set business_id=public.mt_create_business('Quota test business','ILS');
select set_config('test.business_id',business_id::text,true) from mt_quota_context;

create temporary table mt_quota_bulk_users on commit drop as
select gen_random_uuid() as id,s.g from generate_series(1,100) as s(g);
insert into auth.users(
  id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,
  email_confirmed_at,created_at,updated_at
)
select id,'authenticated','authenticated','quota-bulk-'||g||'@example.test',
       '','{}'::jsonb,'{}'::jsonb,now(),now(),now()
from mt_quota_bulk_users;
-- Owner plus 99 viewers fills the business to the 100-member cap.
insert into public.mt_business_members(business_id,user_id,role)
select current_setting('test.business_id')::uuid,id,'viewer'
from mt_quota_bulk_users where g<=99;
select extensions.throws_ok(
  $$insert into public.mt_business_members(business_id,user_id,role)
    select current_setting('test.business_id')::uuid,id,'viewer'
    from mt_quota_bulk_users where g=100$$,
  '54000', 'Quota exceeded: member limit for this business',
  'members are capped at 100 per business'
);

-- Owned-business cap: 25 direct owner memberships, the 26th is rejected.
create temporary table mt_quota_owned on commit drop as
with ins as (
  insert into public.mt_businesses(name,currency,created_by)
  select 'Quota owned '||g,'ILS',current_setting('test.user_main')::uuid
  from generate_series(1,26) as s(g)
  returning id
)
select id,row_number() over () as g from ins;
insert into public.mt_business_members(business_id,user_id,role)
select id,current_setting('test.user_main')::uuid,'owner'
from mt_quota_owned where g<=25;
select extensions.throws_ok(
  $$insert into public.mt_business_members(business_id,user_id,role)
    select id,current_setting('test.user_main')::uuid,'owner'
    from mt_quota_owned where g=26$$,
  '54000', 'Quota exceeded: owned business limit for this account',
  'owned businesses are capped at 25 per account'
);

-- Invitation caps: 50 pending, and 100 created per business per 24 hours.
insert into private.mt_business_invitations(business_id,email,role,created_by)
select mt_quota_owned.id,'pending-'||s.g||'@example.test','viewer',
       current_setting('test.user_main')::uuid
from mt_quota_owned,generate_series(1,50) as s(g)
where mt_quota_owned.g=1;
select extensions.throws_ok(
  $$insert into private.mt_business_invitations(business_id,email,role,created_by)
    select id,'pending-51@example.test','viewer',
           current_setting('test.user_main')::uuid
    from mt_quota_owned where g=1$$,
  '54000', 'Quota exceeded: pending invitation limit for this business',
  'pending invitations are capped at 50 per business'
);
insert into private.mt_business_invitations(
  business_id,email,role,created_by,revoked_by,revoked_at
)
select mt_quota_owned.id,'revoked-'||s.g||'@example.test','viewer',
       current_setting('test.user_main')::uuid,
       current_setting('test.user_main')::uuid,now()
from mt_quota_owned,generate_series(1,100) as s(g)
where mt_quota_owned.g=2;
select extensions.throws_ok(
  $$insert into private.mt_business_invitations(business_id,email,role,created_by)
    select id,'one-more@example.test','viewer',
           current_setting('test.user_main')::uuid
    from mt_quota_owned where g=2$$,
  '54000', 'Quota exceeded: invitation creation limit for this business',
  'invitation creation is capped at 100 per business per 24 hours'
);

-- Journal line description cap and lines-per-entry cap.
update mt_quota_context set
  account_id=(select id from public.mt_accounts
              where business_id=mt_quota_context.business_id and code='1000');
with ins as (
  insert into public.mt_journal_entries(
    business_id,entry_date,memo,source,idempotency_key,idempotency_payload,created_by
  )
  select business_id,date '2026-12-01','Quota entry','manual',
         gen_random_uuid(),'{}'::jsonb,current_setting('test.user_owner')::uuid
  from mt_quota_context
  returning id
)
update mt_quota_context set entry_id=(select id from ins);
select set_config('test.entry_id',entry_id::text,true),
       set_config('test.account_id',account_id::text,true)
from mt_quota_context;
select extensions.throws_ok(
  $$insert into public.mt_journal_lines(
      business_id,journal_entry_id,account_id,description,debit,credit)
    values(current_setting('test.business_id')::uuid,
           current_setting('test.entry_id')::uuid,
           current_setting('test.account_id')::uuid,repeat('x',501),1,0)$$,
  '23514', null,
  'journal line description over 500 chars is rejected'
);
insert into public.mt_journal_lines(
  business_id,journal_entry_id,account_id,description,debit,credit
)
select current_setting('test.business_id')::uuid,
       current_setting('test.entry_id')::uuid,
       current_setting('test.account_id')::uuid,'Line '||s.g,1,0
from generate_series(1,1000) as s(g);
select extensions.throws_ok(
  $$insert into public.mt_journal_lines(
      business_id,journal_entry_id,account_id,description,debit,credit)
    values(current_setting('test.business_id')::uuid,
           current_setting('test.entry_id')::uuid,
           current_setting('test.account_id')::uuid,'Overflow',1,0)$$,
  '54000', 'Quota exceeded: journal line limit for this entry',
  'journal lines are capped at 1000 per entry'
);

-- Audit/source payload caps, constraint rollout state, function grants.
select extensions.throws_ok(
  $$insert into public.mt_audit_events(
      business_id,actor_id,event_type,entity_type,details)
    values(current_setting('test.business_id')::uuid,
           current_setting('test.user_owner')::uuid,'quota.test','business',
           jsonb_build_object('k',(select string_agg(md5(s.g::text),'')
                                  from generate_series(1,1000) as s(g))))$$,
  '23514', null,
  'audit event details over 16 KiB are rejected'
);
select extensions.is(
  (select convalidated from pg_catalog.pg_constraint
   where conname='transactions_amount_range'
     and conrelid='public.transactions'::regclass),
  false,
  'new check constraints start NOT VALID for legacy-row safety'
);
select extensions.ok(
  not pg_catalog.has_function_privilege(
    'anon','private.mt_transactions_quota_trigger()','EXECUTE'),
  'quota trigger functions are not executable by anon'
);

select * from extensions.finish();
rollback;
