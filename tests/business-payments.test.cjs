const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const Payments = require('../business-payments-core.js');

function fixture(overrides = {}) {
  return {
    invoices: [{
      id: 'invoice-1',
      customer: 'Acme Ltd',
      title: 'Monthly service',
      amount: 1250.75,
      status: 'open',
      due: '2026-12-15',
      ...overrides
    }],
    entries: []
  };
}

test('records a full customer receipt as a dated business income entry', () => {
  const data = fixture();
  const result = Payments.recordInvoiceCollection(data, 'invoice-1', '2026-11-30', () => 'receipt-1');

  assert.equal(result.changed, true);
  assert.equal(result.reused, false);
  assert.equal(data.entries.length, 1);
  assert.deepEqual(
    {
      id: data.entries[0].id,
      kind: data.entries[0].kind,
      amount: data.entries[0].amount,
      date: data.entries[0].date,
      invoiceId: data.entries[0].invoiceId,
      sourceType: data.entries[0].sourceType
    },
    {
      id: 'receipt-1',
      kind: 'income',
      amount: 1250.75,
      date: '2026-11-30',
      invoiceId: 'invoice-1',
      sourceType: 'customer_invoice_receipt'
    }
  );
  assert.equal(data.invoices[0].status, 'paid');
  assert.equal(data.invoices[0].paidAt, '2026-11-30');
  assert.equal(data.invoices[0].incomeEntryId, 'receipt-1');
});

test('does not create a duplicate receipt when the same invoice is processed again', () => {
  const data = fixture();
  Payments.recordInvoiceCollection(data, 'invoice-1', '2026-11-30', () => 'receipt-1');
  const second = Payments.recordInvoiceCollection(data, 'invoice-1', '2026-12-01', () => 'receipt-2');

  assert.equal(second.changed, false);
  assert.equal(second.reason, 'already_paid');
  assert.equal(data.entries.length, 1);
  assert.equal(data.invoices[0].incomeEntryId, 'receipt-1');
});

test('preserves older paid invoices without inventing a receipt or payment date', () => {
  const data = fixture({ status: 'paid' });
  const result = Payments.recordInvoiceCollection(data, 'invoice-1', '2026-11-30', () => 'receipt-1');

  assert.equal(result.changed, false);
  assert.equal(data.entries.length, 0);
  assert.equal(data.invoices[0].paidAt, undefined);
  assert.equal(data.invoices[0].incomeEntryId, undefined);
});

test('reuses a matching receipt created before the invoice status was updated', () => {
  const data = fixture();
  data.entries.push({
    id: 'receipt-existing',
    kind: 'income',
    amount: 1250.75,
    date: '2026-11-29',
    invoiceId: 'invoice-1'
  });
  const result = Payments.recordInvoiceCollection(data, 'invoice-1', '2026-11-30', () => 'receipt-new');

  assert.equal(result.changed, true);
  assert.equal(result.reused, true);
  assert.equal(data.entries.length, 1);
  assert.equal(data.invoices[0].status, 'paid');
  assert.equal(data.invoices[0].paidAt, '2026-11-29');
  assert.equal(data.invoices[0].incomeEntryId, 'receipt-existing');
});

test('rejects invalid amounts, dates, ID collisions, and conflicting linked entries without duplicating income', () => {
  const invalidAmount = fixture({ amount: 0 });
  assert.throws(() => Payments.recordInvoiceCollection(invalidAmount, 'invoice-1', '2026-11-30', () => 'receipt-1'), /amount is invalid/i);
  assert.equal(invalidAmount.entries.length, 0);
  assert.equal(invalidAmount.invoices[0].status, 'open');

  const invalidDate = fixture();
  assert.throws(() => Payments.recordInvoiceCollection(invalidDate, 'invoice-1', '2026-02-30', () => 'receipt-1'), /valid payment date/i);
  assert.equal(invalidDate.entries.length, 0);

  const collision = fixture();
  collision.entries.push({ id: 'receipt-1', kind: 'expense', amount: 5, date: '2026-11-30' });
  assert.throws(() => Payments.recordInvoiceCollection(collision, 'invoice-1', '2026-11-30', () => 'receipt-1'), /unique payment record/i);
  assert.equal(collision.invoices[0].status, 'open');

  const conflict = fixture();
  conflict.entries.push({ id: 'bad-receipt', kind: 'expense', amount: 1250.75, date: '2026-11-30', invoiceId: 'invoice-1' });
  assert.throws(() => Payments.recordInvoiceCollection(conflict, 'invoice-1', '2026-11-30', () => 'receipt-2'), /conflicting income entry/i);
  assert.equal(conflict.entries.length, 1);
  assert.equal(conflict.invoices[0].status, 'open');
});

test('the Business Mode UI records receipts and prevents deleting paid requests', () => {
  const source = fs.readFileSync(require.resolve('../business-mode.js'), 'utf8');
  assert.match(source, /MTBusinessPayments\.recordInvoiceCollection\(data,paid\.dataset\.bizPaid,today\(\)/);
  assert.match(source, /key==='invoice'&&data\.invoices\.some\(x=>x\.id===del\.dataset\.id&&x\.status==='paid'\)/);
});

test('new cash operations stage into the workspace outbox without backfilling historical rows', () => {
  const source = fs.readFileSync(require.resolve('../business-mode.js'), 'utf8');
  assert.match(fs.readFileSync(require.resolve('../business-forms.js'), 'utf8'), /accountingOutbox:\[\]/);
  assert.match(source, /stageAccountingSource\(entry,entry\.kind==='income'\?'other_income':'other_expense'\)/);
  assert.match(source, /stageAccountingSource\(entry,'supplier_payment'\)/);
  assert.match(source, /if\(!result\.reused&&result\.entry\)stageAccountingSource\(result\.entry,'customer_receipt'\)/);
  assert.match(source, /window\.MONEYTRACE_ACCOUNTING_LEDGER_ENABLED===true\s*&&window\.MONEYTRACE_ACCOUNTING_LEDGER_READ_MODEL_READY===true/);
  assert.match(source, /function accountingLedgerPostingAllowed\(\)/);
  assert.match(source, /data\.accountingLegacyImport\?\.version===1\s*&&\(data\.accountingLegacyImport\?\.status==='importing'\s*\|\|\(data\.accountingLegacyImport\?\.status==='completed'&&legacyAccountingImportCloudAcknowledged\)\)/);
  assert.match(source, /if\(!accountingLedgerPostingAllowed\(\)\|\|!adapter\|\|accountingOutboxPumpActive/);
  assert.match(source, /scheduleAccountingOutbox\(\)/);
  const hydrate = source.slice(source.indexOf('async function hydrateCloud()'), source.indexOf('function toast('));
  assert.doesNotMatch(hydrate, /stageAccountingSource\(/);
});

test('cash-flow forecast treats transactions dated today as already posted, not future planned movement', () => {
  const Accounting = require('../business-accounting-core.js');
  const result = Accounting.cashflowForecast([
    { date: '2026-11-30', kind: 'income', amount: 1250, title: 'Receipt received today' },
    { date: '2026-12-01', kind: 'income', amount: 300, title: 'Future income' },
    { date: '2026-11-30', kind: 'expense', amount: 40, title: 'Expense posted today' },
    { date: '2026-12-02', kind: 'expense', amount: 80, title: 'Future expense' }
  ], [], '2026-11-30', 30);
  assert.equal(result.plannedIncome, 300);
  assert.equal(result.plannedExpenses, 80);
  assert.equal(result.netExpectedMovement, 220);
  assert.equal(result.schedule.length, 2);
});
