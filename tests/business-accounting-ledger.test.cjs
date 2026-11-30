const test = require('node:test');
const assert = require('node:assert/strict');
const Ledger = require('../business-accounting-ledger.js');

const BUSINESS = '11111111-1111-4111-8111-111111111111';
const CASH = '22222222-2222-4222-8222-222222222222';
const SALES = '33333333-3333-4333-8333-333333333333';
const JOURNAL = '44444444-4444-4444-8444-444444444444';
const LINE1 = '55555555-5555-4555-8555-555555555555';
const LINE2 = '66666666-6666-4666-8666-666666666666';
const IDEMPOTENCY = '77777777-7777-4777-8777-777777777777';

function mockClient({accounts = [], entries = [], lines = [], rpcHandlers = {}} = {}) {
  const calls = [];
  const tables = { mt_accounts: accounts, mt_journal_entries: entries, mt_journal_lines: lines };
  const client = {
    calls,
    async rpc(name, args) {
      calls.push({ kind: 'rpc', name, args });
      if (rpcHandlers[name]) return rpcHandlers[name](args);
      if (name === 'mt_get_or_create_workspace_business') return { data: BUSINESS, error: null };
      return { data: JOURNAL, error: null };
    },
    from(table) {
      let filters = {};
      let order = null;
      let range = [0, 999];
      const builder = {
        select(columns) { calls.push({ kind: 'select', table, columns }); return this; },
        eq(column, value) { filters[column] = value; return this; },
        order(column, options) { order = { column, options }; return this; },
        range(start, end) { range = [start, end]; return this; },
        then(resolve, reject) {
          let rows = (tables[table] || []).filter(row => Object.entries(filters).every(([key, value]) => row[key] === value));
          if (order) rows = rows.slice().sort((a, b) => String(a[order.column]).localeCompare(String(b[order.column])));
          const data = rows.slice(range[0], range[1] + 1);
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        }
      };
      return builder;
    }
  };
  return client;
}

test('loads the complete relational journal and maps account UUIDs back to account codes', async () => {
  const client = mockClient({
    accounts: [
      { id: CASH, business_id: BUSINESS, code: '1000', name: 'Cash and bank', account_type: 'asset', is_active: true },
      { id: SALES, business_id: BUSINESS, code: '4000', name: 'Sales revenue', account_type: 'income', is_active: true }
    ],
    entries: [{
      id: JOURNAL, business_id: BUSINESS, entry_number: 12, entry_date: '2026-11-30',
      memo: 'Customer receipt', source: 'invoice', reversal_of: null, created_at: '2026-11-30T12:00:00Z'
    }],
    lines: [
      { id: LINE1, business_id: BUSINESS, journal_entry_id: JOURNAL, account_id: CASH, description: 'Receipt', debit: '125.75', credit: '0' },
      { id: LINE2, business_id: BUSINESS, journal_entry_id: JOURNAL, account_id: SALES, description: 'Receipt', debit: '0', credit: '125.75' }
    ]
  });
  const loaded = await Ledger.loadLedger({ client, businessName: 'Acme Ltd' });
  assert.equal(loaded.businessId, BUSINESS);
  assert.deepEqual(loaded.accountByCode, { '1000': CASH, '4000': SALES });
  assert.deepEqual(loaded.journal[0], {
    id: JOURNAL,
    entryNumber: 12,
    date: '2026-11-30',
    memo: 'Customer receipt',
    source: 'invoice',
    reversalOf: null,
    createdAt: '2026-11-30T12:00:00Z',
    lines: [
      { account: '1000', description: 'Receipt', debit: 125.75, credit: 0 },
      { account: '4000', description: 'Receipt', debit: 0, credit: 125.75 }
    ]
  });
  assert.equal(client.calls[0].name, 'mt_get_or_create_workspace_business');
  assert.equal(client.calls.filter(call => call.kind === 'rpc').length, 1);
});

test('historical postings remain readable when their account is now inactive', async () => {
  const rent = '88888888-8888-4888-8888-888888888888';
  const client = mockClient({
    accounts: [
      { id: CASH, business_id: BUSINESS, code: '1000', name: 'Cash', account_type: 'asset', is_active: true },
      { id: rent, business_id: BUSINESS, code: '5200', name: 'Rent', account_type: 'expense', is_active: false }
    ],
    entries: [{
      id: JOURNAL, business_id: BUSINESS, entry_number: 1, entry_date: '2026-11-30',
      memo: 'Prior rent payment', source: 'manual', reversal_of: null, created_at: null
    }],
    lines: [
      { id: LINE1, business_id: BUSINESS, journal_entry_id: JOURNAL, account_id: CASH, description: '', debit: 0, credit: 20 },
      { id: LINE2, business_id: BUSINESS, journal_entry_id: JOURNAL, account_id: rent, description: '', debit: 20, credit: 0 }
    ]
  });
  const loaded = await Ledger.loadLedger({ client, businessName: 'Acme' });
  assert.equal(loaded.journal[0].lines[1].account, '5200');
  assert.equal(loaded.accountByCode['5200'], undefined);
  assert.ok(loaded.accounts.some(account => account.code === '5200' && account.is_active === false));
});

test('loads account, journal and line pages without silently truncating larger ledgers', async () => {
  const entries = Array.from({ length: 5 }, (_, i) => ({
    id: `44444444-4444-4444-8444-${String(i + 1).padStart(12, '0')}`,
    business_id: BUSINESS, entry_number: i + 1, entry_date: '2026-11-30', memo: 'Entry '+i,
    source: 'manual', reversal_of: null, created_at: '2026-11-30T12:00:00Z'
  }));
  const client = mockClient({
    accounts: [
      { id: CASH, business_id: BUSINESS, code: '1000', name: 'Cash', account_type: 'asset', is_active: true },
      { id: SALES, business_id: BUSINESS, code: '4000', name: 'Sales', account_type: 'income', is_active: true }
    ],
    entries,
    lines: []
  });
  const loaded = await Ledger.loadLedger({ client, businessName: 'Acme', pageSize: 2 });
  assert.equal(loaded.journal.length, 5);
  assert.ok(client.calls.some(call => call.kind === 'select' && call.table === 'mt_journal_entries'));
});

test('stops relational reads when the active account changes during provisioning', async () => {
  let current = true;
  const client = mockClient();
  client.rpc = async (name, args) => {
    client.calls.push({ kind: 'rpc', name, args });
    current = false;
    return { data: BUSINESS, error: null };
  };
  await assert.rejects(
    Ledger.loadLedger({ client, businessName: 'Acme', isCurrent: () => current }),
    /signed-in account changed/
  );
  assert.equal(client.calls.filter(call => call.kind === 'select').length, 0);
});

test('posts manual journals using business-scoped account UUIDs and a caller-persisted idempotency key', async () => {
  const client = mockClient({ rpcHandlers: { mt_post_journal_entry: async args => ({ data: JOURNAL, error: null }) } });
  const result = await Ledger.postManual({
    client,
    businessId: BUSINESS,
    idempotencyKey: IDEMPOTENCY,
    accountByCode: { '1000': CASH, '4000': SALES },
    entry: {
      date: '2026-11-30',
      memo: 'Manual sale',
      lines: [
        { account: '1000', debit: 50, credit: 0 },
        { account: '4000', debit: 0, credit: 50 }
      ]
    }
  });
  assert.equal(result, JOURNAL);
  const call = client.calls.find(item => item.name === 'mt_post_journal_entry');
  assert.deepEqual(call.args, {
    p_business_id: BUSINESS,
    p_entry_date: '2026-11-30',
    p_memo: 'Manual sale',
    p_lines: [
      { account_id: CASH, description: 'Manual sale', debit: 50, credit: 0 },
      { account_id: SALES, description: 'Manual sale', debit: 0, credit: 50 }
    ],
    p_idempotency_key: IDEMPOTENCY,
    p_source: 'manual'
  });
});

test('rejects manual postings with an account code from another chart before making a write', async () => {
  const client = mockClient();
  await assert.rejects(
    Ledger.postManual({
      client, businessId: BUSINESS, idempotencyKey: IDEMPOTENCY,
      accountByCode: { '1000': CASH },
      entry: { date: '2026-11-30', memo: 'Bad account', lines: [
        { account: '1000', debit: 50, credit: 0 },
        { account: '4000', debit: 0, credit: 50 }
      ]}
    }),
    /not available in this business chart/
  );
  assert.equal(client.calls.filter(call => call.kind === 'rpc' && call.name === 'mt_post_journal_entry').length, 0);
});

test('reverses a remote journal entry through the immutable reversal RPC', async () => {
  const client = mockClient({ rpcHandlers: { mt_reverse_journal_entry_on_date: async args => ({ data: LINE1, error: null }) } });
  const result = await Ledger.reverseEntry({
    client, businessId: BUSINESS, originalEntryId: JOURNAL, reversalDate: '2026-11-29',
    reason: 'Duplicate posting correction', idempotencyKey: IDEMPOTENCY
  });
  assert.equal(result, LINE1);
  const call = client.calls.find(item => item.name === 'mt_reverse_journal_entry_on_date');
  assert.deepEqual(call.args, {
    p_business_id: BUSINESS,
    p_original_entry_id: JOURNAL,
    p_reversal_date: '2026-11-29',
    p_reason: 'Duplicate posting correction',
    p_idempotency_key: IDEMPOTENCY
  });
});

test('does not call the database with malformed IDs or an empty reversal reason', async () => {
  const client = mockClient();
  await assert.rejects(Ledger.postManual({
    client, businessId: 'not-a-uuid', idempotencyKey: IDEMPOTENCY,
    accountByCode: { '1000': CASH, '4000': SALES },
    entry: { date: '2026-11-30', memo: 'X', lines: [
      { account: '1000', debit: 1, credit: 0 },
      { account: '4000', debit: 0, credit: 1 }
    ]}
  }), /valid UUID/);
  await assert.rejects(Ledger.reverseEntry({
    client, businessId: BUSINESS, originalEntryId: JOURNAL, reversalDate: '2026-02-30', reason: 'Correction', idempotencyKey: IDEMPOTENCY
  }), /valid reversal date/);
  await assert.rejects(Ledger.reverseEntry({
    client, businessId: BUSINESS, originalEntryId: JOURNAL, reversalDate: '2026-11-30', reason: '  ', idempotencyKey: IDEMPOTENCY
  }), /reversal reason/);
  assert.equal(client.calls.filter(call => call.kind === 'rpc' && call.name !== 'mt_get_or_create_workspace_business').length, 0);
});
