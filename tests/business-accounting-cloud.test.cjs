const test = require('node:test');
const assert = require('node:assert/strict');
const Cloud = require('../business-accounting-cloud.js');

function event(overrides = {}) {
  return {
    id: 'receipt-1',
    title: 'Customer receipt: Acme',
    date: '2026-11-30',
    amount: 125.75,
    ...overrides
  };
}

function deferredClient(handlers = {}) {
  const calls = [];
  return {
    calls,
    async rpc(name, args) {
      calls.push({ name, args });
      if (handlers[name]) return handlers[name](args, calls.length);
      if (name === 'mt_get_or_create_workspace_business') return { data: 'business-id', error: null };
      return { data: 'journal-id', error: null };
    }
  };
}

test('ledger adapter stays disabled unless explicitly enabled', async () => {
  const client = deferredClient();
  const data = { accountingOutbox: [] };
  Cloud.stage(data, event(), 'customer_receipt');
  const result = await Cloud.drain({
    enabled: false,
    client,
    userId: 'user-1',
    businessName: 'Acme',
    events: data.accountingOutbox
  });
  assert.equal(result.status, 'disabled');
  assert.equal(client.calls.length, 0);
  assert.equal(data.accountingOutbox[0].status, 'pending');
});

test('stages only explicitly new source events with stable IDs and idempotent local retries', () => {
  const data = {};
  const first = Cloud.stage(data, event(), 'customer_receipt');
  const second = Cloud.stage(data, event(), 'customer_receipt');
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(data.accountingOutbox.length, 1);
  assert.equal(first.event.sourceId, 'receipt-1');
  assert.equal(first.event.status, 'pending');
  assert.equal(first.event.journalEntryId, null);
  assert.throws(
    () => Cloud.stage(data, event({ amount: 126 }), 'customer_receipt'),
    /different source data/
  );
  assert.throws(() => Cloud.stage(data, event({ date: '2026-02-30' }), 'customer_receipt'), /valid accounting source date/);
  assert.throws(() => Cloud.stage(data, event({ amount: 0.004 }), 'customer_receipt'), /at least one cent/);
  assert.throws(() => Cloud.stage(data, event(), 'manual'), /Unsupported accounting source event/);
});

test('posts an enabled cash source with server-owned arguments and persists acknowledgement', async () => {
  const client = deferredClient();
  const data = {};
  const staged = Cloud.stage(data, event(), 'customer_receipt').event;
  const updates = [];
  const result = await Cloud.drain({
    enabled: true,
    client,
    userId: 'user-1',
    businessName: 'Acme',
    events: data.accountingOutbox,
    onUpdate: async row => updates.push({ ...row })
  });
  assert.equal(result.status, 'complete');
  assert.equal(result.processed, 1);
  assert.equal(client.calls[0].name, 'mt_get_or_create_workspace_business');
  assert.deepEqual(client.calls[0].args, { p_name: 'Acme', p_currency: 'ILS' });
  assert.equal(client.calls[1].name, 'mt_post_business_source_event');
  assert.deepEqual(client.calls[1].args, {
    p_business_id: 'business-id',
    p_source_type: 'customer_receipt',
    p_source_id: 'receipt-1',
    p_entry_date: '2026-11-30',
    p_memo: 'Customer receipt: Acme',
    p_amount: 125.75
  });
  assert.equal(staged.status, 'posted');
  assert.equal(staged.journalEntryId, 'journal-id');
  assert.equal(updates.length, 1);
  assert.equal(updates[0].status, 'posted');
});

test('future-dated cash is deferred and does not call the ledger before its date', async () => {
  const data = {};
  const futureDate = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const staged = Cloud.stage(data, event({ date: futureDate }), 'other_expense').event;
  assert.equal(staged.status, 'deferred');
  const client = deferredClient();
  const updates = [];
  const result = await Cloud.drain({
    enabled: true, client, userId: 'user-1', businessName: 'Acme',
    events: data.accountingOutbox,
    now: () => Date.parse('2026-11-30T12:00:00.000Z'),
    onUpdate: async row => updates.push({ ...row })
  });
  assert.equal(result.status, 'empty');
  assert.equal(staged.status, 'deferred');
  assert.equal(client.calls.length, 0);
  assert.equal(updates.length, 0);
});

test('pending future cash is converted to deferred and persisted without a posting RPC', async () => {
  const data = { accountingOutbox: [{
    sourceType: 'other_expense', sourceId: 'future-1',
    date: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
    memo: 'Planned expense', amount: 20, status: 'pending', attempts: 0
  }] };
  const client = deferredClient();
  const updates = [];
  const result = await Cloud.drain({
    enabled: true, client, userId: 'user-1', businessName: 'Acme',
    events: data.accountingOutbox,
    now: () => Date.parse('2026-11-30T12:00:00.000Z'),
    onUpdate: async row => updates.push({ ...row })
  });
  assert.equal(result.status, 'deferred_updated');
  assert.equal(data.accountingOutbox[0].status, 'deferred');
  assert.equal(updates.length, 1);
  assert.equal(client.calls.length, 0);
});

test('deferred cash becomes postable on its accounting date and retains its source identity', async () => {
  const data = {};
  const futureDate = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  const staged = Cloud.stage(data, event({ date: futureDate }), 'other_expense').event;
  const client = deferredClient();
  const updates = [];
  const result = await Cloud.drain({
    enabled: true, client, userId: 'user-1', businessName: 'Acme',
    events: data.accountingOutbox,
    now: () => Date.parse(futureDate + 'T08:00:00.000Z'),
    onUpdate: async row => updates.push({ ...row })
  });
  assert.equal(result.status, 'complete');
  assert.equal(staged.status, 'posted');
  assert.equal(client.calls[1].args.p_source_id, 'receipt-1');
  assert.equal(client.calls[1].args.p_entry_date, futureDate);
  assert.ok(updates.some(row => row.status === 'pending'));
  assert.ok(updates.some(row => row.status === 'posted'));
});

test('a lost RPC response remains pending and a later retry reuses the same source identity', async () => {
  let committed = false;
  const client = deferredClient({
    mt_post_business_source_event: async (args, count) => {
      if (count === 2) {
        committed = true;
        return { data: null, error: { message: 'network response lost' } };
      }
      assert.equal(committed, true);
      assert.equal(args.p_source_id, 'receipt-1');
      return { data: 'journal-id-after-retry', error: null };
    }
  });
  const data = {};
  const staged = Cloud.stage(data, event(), 'customer_receipt').event;
  let clock = Date.parse('2026-11-30T12:00:00.000Z');
  const options = {
    enabled: true,
    client,
    userId: 'user-1',
    businessName: 'Acme',
    events: data.accountingOutbox,
    now: () => clock
  };
  const first = await Cloud.drain(options);
  assert.equal(first.status, 'retry_scheduled');
  assert.equal(staged.status, 'pending');
  assert.equal(staged.attempts, 1);
  assert.equal(staged.journalEntryId, null);
  clock += 60 * 1000;
  const second = await Cloud.drain(options);
  assert.equal(second.status, 'complete');
  assert.equal(staged.status, 'posted');
  assert.equal(staged.journalEntryId, 'journal-id-after-retry');
});

test('authorization and invalid source errors are blocked rather than retried forever', async () => {
  const client = deferredClient({
    mt_post_business_source_event: async () => ({
      data: null,
      error: { code: '42501', message: 'Insufficient business permission' }
    })
  });
  const data = {};
  const staged = Cloud.stage(data, event(), 'customer_receipt').event;
  const result = await Cloud.drain({
    enabled: true, client, userId: 'user-1', businessName: 'Acme',
    events: data.accountingOutbox
  });
  assert.equal(result.status, 'blocked');
  assert.equal(staged.status, 'blocked');
  assert.equal(staged.nextAttemptAt, null);
});

test('changed-payload conflict is blocked instead of being retried forever', async () => {
  const client = deferredClient({
    mt_post_business_source_event: async () => ({
      data: null,
      error: { code: '23505', message: 'Source identity was already posted with a different payload' }
    })
  });
  const data = {};
  const staged = Cloud.stage(data, event(), 'customer_receipt').event;
  const result = await Cloud.drain({
    enabled: true,
    client,
    userId: 'user-1',
    businessName: 'Acme',
    events: data.accountingOutbox
  });
  assert.equal(result.status, 'blocked');
  assert.equal(staged.status, 'blocked');
  assert.equal(staged.nextAttemptAt, null);
});

test('transient errors back off and only due events are retried', async () => {
  const client = deferredClient({
    mt_post_business_source_event: async () => ({ data: null, error: { message: 'temporary network error' } })
  });
  const data = {};
  const staged = Cloud.stage(data, event(), 'customer_receipt').event;
  let clock = Date.parse('2026-11-30T12:00:00.000Z');
  const options = {
    enabled: true,
    client,
    userId: 'user-1',
    businessName: 'Acme',
    events: data.accountingOutbox,
    now: () => clock
  };
  const failed = await Cloud.drain(options);
  assert.equal(failed.status, 'retry_scheduled');
  const callCount = client.calls.length;
  const notDue = await Cloud.drain(options);
  assert.equal(notDue.status, 'empty');
  assert.equal(client.calls.length, callCount);
  clock = Date.parse(staged.nextAttemptAt);
  const due = await Cloud.drain(options);
  assert.equal(due.status, 'retry_scheduled');
  assert.equal(staged.attempts, 2);
});

test('workspace provisioning failures back off before another database call', async () => {
  const client = deferredClient({
    mt_get_or_create_workspace_business: async () => ({
      data: null,
      error: { message: 'temporary provisioning failure' }
    })
  });
  const data = {};
  const staged = Cloud.stage(data, event(), 'customer_receipt').event;
  const now = Date.parse('2026-11-30T12:00:00.000Z');
  const options = {
    enabled: true,
    client,
    userId: 'user-1',
    businessName: 'Acme',
    events: data.accountingOutbox,
    now: () => now
  };
  const first = await Cloud.drain(options);
  assert.equal(first.status, 'retry_scheduled');
  assert.equal(staged.status, 'pending');
  assert.equal(staged.attempts, 1);
  const callCount = client.calls.length;
  const second = await Cloud.drain(options);
  assert.equal(second.status, 'empty');
  assert.equal(client.calls.length, callCount);
});

test('account changes stop an in-flight drain before a stale result mutates the next workspace', async () => {
  let current = true;
  let resolvePost;
  const client = deferredClient({
    mt_post_business_source_event: () => new Promise(resolve => { resolvePost = resolve; })
  });
  const data = {};
  const staged = Cloud.stage(data, event(), 'customer_receipt').event;
  const pending = Cloud.drain({
    enabled: true,
    client,
    userId: 'user-1',
    businessName: 'Acme',
    events: data.accountingOutbox,
    isCurrent: () => current
  });
  await new Promise(resolve => setImmediate(resolve));
  current = false;
  resolvePost({ data: 'stale-journal-id', error: null });
  const result = await pending;
  assert.equal(result.status, 'stale');
  assert.equal(staged.status, 'pending');
  assert.equal(staged.journalEntryId, null);
});
