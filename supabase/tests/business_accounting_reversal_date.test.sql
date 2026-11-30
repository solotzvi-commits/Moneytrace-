begin;
select extensions.plan(5);

create temporary table mt_reversal_date_context (
  user_owner uuid not null,
  business_id uuid,
  original_entry_id uuid,
  reversal_id uuid
) on commit drop;
insert into mt_reversal_date_context(user_owner)
values(gen_random_uuid());

insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
select user_owner,'authenticated','authenticated','reversal-date@example.test','','{}'::jsonb,'{}'::jsonb,now(),now()
from mt_reversal_date_context;

select set_config('request.jwt.claim.sub',user_owner::text,true)
from mt_reversal_date_context;
set local role authenticated;

update mt_reversal_date_context
set business_id=public.mt_get_or_create_workspace_business('Reversal date test','ILS');

select set_config('test.reversal_date_business',(select business_id::text from mt_reversal_date_context),true);

update mt_reversal_date_context
set original_entry_id=public.mt_post_journal_entry(
  business_id,
  date '2026-11-29',
  'Original entry for dated reversal',
  jsonb_build_array(
    jsonb_build_object(
      'account_id',(select id from public.mt_accounts where business_id=mt_reversal_date_context.business_id and code='1000'),
      'description','Original cash debit','debit',100,'credit',0
    ),
    jsonb_build_object(
      'account_id',(select id from public.mt_accounts where business_id=mt_reversal_date_context.business_id and code='4000'),
      'description','Original sales credit','debit',0,'credit',100
    )
  ),
  '11111111-1111-4111-8111-111111111111'::uuid,
  'manual'
);

select set_config('test.reversal_date_original',(select original_entry_id::text from mt_reversal_date_context),true);

update mt_reversal_date_context
set reversal_id=public.mt_reverse_journal_entry_on_date(
  business_id,original_entry_id,date '2026-11-30',
  'Correct in the following period',
  '22222222-2222-4222-8222-222222222222'::uuid
);

select extensions.is(
  (select entry_date::text from public.mt_journal_entries where id=(select reversal_id from mt_reversal_date_context)),
  '2026-11-30',
  'dated reversal RPC stores the requested accounting date'
);

select extensions.is(
  public.mt_reverse_journal_entry_on_date(
    (select business_id from mt_reversal_date_context),
    (select original_entry_id from mt_reversal_date_context),
    date '2026-11-30',
    'Correct in the following period',
    '22222222-2222-4222-8222-222222222222'::uuid
  )::text,
  (select reversal_id::text from mt_reversal_date_context),
  'identical dated reversal retry returns the original reversal ID'
);

select extensions.ok(
  exists(
    select 1 from public.mt_journal_lines l
    join public.mt_accounts a on a.id=l.account_id and a.business_id=l.business_id
    where l.business_id=(select business_id from mt_reversal_date_context)
      and l.journal_entry_id=(select reversal_id from mt_reversal_date_context)
      and a.code='1000' and l.debit=0 and l.credit=100
  )
  and exists(
    select 1 from public.mt_journal_lines l
    join public.mt_accounts a on a.id=l.account_id and a.business_id=l.business_id
    where l.business_id=(select business_id from mt_reversal_date_context)
      and l.journal_entry_id=(select reversal_id from mt_reversal_date_context)
      and a.code='4000' and l.debit=100 and l.credit=0
  ),
  'dated reversal copies and inverts the original stored lines'
);

select extensions.throws_ok(
  $$select public.mt_reverse_journal_entry_on_date(
    (select business_id from mt_reversal_date_context),
    (select original_entry_id from mt_reversal_date_context),
    date '2026-12-01',
    'Correct in the following period',
    '22222222-2222-4222-8222-222222222222'::uuid
  )$$,
  '23505',
  'Idempotency key was already used with different reversal data',
  'reusing the same idempotency key with a changed reversal date is rejected'
);

select extensions.throws_ok(
  $$select public.mt_reverse_journal_entry_on_date(
    (select business_id from mt_reversal_date_context),
    (select original_entry_id from mt_reversal_date_context),
    'infinity'::date,
    'Invalid date',
    '33333333-3333-4333-8333-333333333333'::uuid
  )$$,
  '22023',
  'Business, original entry, valid reversal date, idempotency key and reason are required',
  'infinite reversal dates are rejected'
);

select * from extensions.finish();
rollback;
