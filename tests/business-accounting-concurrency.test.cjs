const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const test = require('node:test');

const container = 'supabase_db_moneytrace-local';

function hasLocalDatabase() {
  const result = spawnSync('docker', ['ps', '--filter', `name=${container}`, '--format', '{{.Names}}'], { encoding: 'utf8' });
  return result.status === 0 && result.stdout.trim().split(/\r?\n/).includes(container);
}

function psql(sql) {
  const result = spawnSync('docker', [
    'exec', container, 'psql', '-X', '-U', 'postgres', '-d', 'postgres',
    '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql,
  ], { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`Local PostgreSQL command failed: ${result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
}

function psqlAsync(sql) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', [
      'exec', container, 'psql', '-X', '-U', 'postgres', '-d', 'postgres',
      '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-c', sql,
    ]);
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => {
      if (code !== 0) reject(new Error(`Local PostgreSQL command failed: ${stderr || stdout}`));
      else resolve(stdout.trim());
    });
  });
}

test('concurrent journal and source-event retries create one entry each', {
  skip: hasLocalDatabase() ? false : 'disposable local Supabase database is not running',
}, async () => {
  const userId = randomUUID();
  const businessId = randomUUID();
  const cashAccountId = randomUUID();
  const incomeAccountId = randomUUID();
  const idempotencyKey = randomUUID();
  const suffix = randomUUID();

  const cleanup = () => psql(`
    begin;
    delete from private.mt_business_source_events where business_id='${businessId}';
    delete from public.mt_journal_lines where business_id='${businessId}';
    delete from public.mt_journal_entries where business_id='${businessId}';
    delete from public.mt_audit_events where business_id='${businessId}';
    delete from public.mt_accounts where business_id='${businessId}';
    delete from public.mt_business_members where business_id='${businessId}';
    delete from public.mt_businesses where id='${businessId}';
    delete from auth.users where id='${userId}';
    commit;
  `);

  try {
    psql(`
      begin;
      insert into auth.users(id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
      values('${userId}','authenticated','authenticated','accounting-concurrency-${suffix}@example.test','','{}','{}',now(),now());
      insert into public.mt_businesses(id,name,currency,created_by)
      values('${businessId}','Concurrency test ${suffix}','ILS','${userId}');
      insert into public.mt_business_members(business_id,user_id,role)
      values('${businessId}','${userId}','owner');
      insert into public.mt_accounts(id,business_id,code,name,account_type) values
        ('${cashAccountId}','${businessId}','1000','Cash','asset'),
        ('${incomeAccountId}','${businessId}','4000','Income','income');
      commit;
    `);

    const request = `
      set request.jwt.claim.sub = '${userId}';
      set role authenticated;
      select public.mt_post_journal_entry(
        '${businessId}'::uuid, date '2026-11-29', 'Concurrent retry',
        jsonb_build_array(
          jsonb_build_object('account_id','${cashAccountId}'::uuid,'debit',25,'credit',0),
          jsonb_build_object('account_id','${incomeAccountId}'::uuid,'debit',0,'credit',25)
        ),
        '${idempotencyKey}'::uuid, 'manual'
      );
      reset role;
    `;
    const results = await Promise.all(Array.from({ length: 8 }, () => psqlAsync(request)));
    const entryIds = new Set(results.map(id => id.trim()));
    assert.equal(entryIds.size, 1, 'every concurrent retry should receive the same entry id');
    const entryId = [...entryIds][0];
    const count = psql(`select count(*) from public.mt_journal_entries where business_id='${businessId}' and idempotency_key='${idempotencyKey}'`);
    assert.equal(count, '1', 'the idempotency key should be persisted exactly once');
    const lineCount = psql(`select count(*) from public.mt_journal_lines where business_id='${businessId}' and journal_entry_id='${entryId}'`);
    assert.equal(lineCount, '2', 'the winning request should store one complete pair of lines');

    const reversalKey = randomUUID();
    const reversalRequest = `
      set request.jwt.claim.sub = '${userId}';
      set role authenticated;
      select public.mt_reverse_journal_entry(
        '${businessId}'::uuid,'${entryId}'::uuid,'Concurrent correction','${reversalKey}'::uuid
      );
      reset role;
    `;
    const reversalResults = await Promise.all(Array.from({ length: 8 }, () => psqlAsync(reversalRequest)));
    const reversalIds = new Set(reversalResults.map(id => id.trim()));
    assert.equal(reversalIds.size, 1, 'every concurrent reversal retry should receive the same reversal id');
    const reversalCount = psql(`select count(*) from public.mt_journal_entries where business_id='${businessId}' and reversal_of='${entryId}'`);
    assert.equal(reversalCount, '1', 'the original entry should have exactly one reversal');

    const sourceId = `receipt-${suffix}`;
    const sourceRequest = `
      set request.jwt.claim.sub = '${userId}';
      set role authenticated;
      select public.mt_post_business_source_event(
        '${businessId}'::uuid,'customer_receipt','${sourceId}',
        date '2026-11-30','Concurrent customer receipt',25
      );
      reset role;
    `;
    const sourceResults = await Promise.all(Array.from({ length: 8 }, () => psqlAsync(sourceRequest)));
    const sourceEntryIds = new Set(sourceResults.map(id => id.trim()));
    assert.equal(sourceEntryIds.size, 1, 'every concurrent source retry should receive the same journal id');
    const sourceEventCount = psql(`select count(*) from private.mt_business_source_events where business_id='${businessId}' and source_type='customer_receipt' and source_id='${sourceId}'`);
    assert.equal(sourceEventCount, '1', 'the source identity should be persisted exactly once');
    const sourceEntryId = [...sourceEntryIds][0];
    const sourceJournalCount = psql(`select count(*) from public.mt_journal_entries where business_id='${businessId}' and id='${sourceEntryId}'`);
    assert.equal(sourceJournalCount, '1', 'the source event should link to one journal entry');
    const sourceLineCount = psql(`select count(*) from public.mt_journal_lines where business_id='${businessId}' and journal_entry_id='${sourceEntryId}'`);
    assert.equal(sourceLineCount, '2', 'the source event should create one complete balanced line pair');
  } finally {
    cleanup();
  }
});
