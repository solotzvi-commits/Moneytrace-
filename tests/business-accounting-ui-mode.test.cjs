const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const source = fs.readFileSync(require.resolve('../business-mode.js'), 'utf8');

test('relational accounting remains disabled unless runtime schema and per-workspace import gates are complete', () => {
  assert.match(source, /window\.MONEYTRACE_ACCOUNTING_LEDGER_ENABLED===true\s*&&window\.MONEYTRACE_ACCOUNTING_LEDGER_READ_MODEL_READY===true/);
  assert.match(source, /data\.accountingLegacyImport\?\.version===1&&data\.accountingLegacyImport\?\.status==='completed'/);
  assert.match(source, /if\(accountingLedgerUiEnabled\(\)\)return renderRelationalAccounting\(\)/);
  assert.ok(source.indexOf('if(accountingLedgerUiEnabled())return renderRelationalAccounting()') < source.indexOf('data.accountingJournal=data.accountingJournal||[]'));
  assert.doesNotMatch(fs.readFileSync(require.resolve('../index.html'), 'utf8'), /MONEYTRACE_ACCOUNTING_LEDGER_(?:ENABLED|READ_MODEL_READY)/);
});

test('relational manual journal requests persist an idempotency key before calling the RPC adapter', () => {
  const pump = source.slice(source.indexOf('async function pumpManualJournalOutbox'), source.indexOf('async function pumpReversalOutbox'));
  assert.ok(pump.indexOf('await persistAccountingWorkspaceAcknowledged(userId,generation)') < pump.indexOf('MTBusinessAccountingLedger.postManual'));
  assert.match(pump, /idempotencyKey:item\.idempotencyKey/);
  const submit = source.slice(source.indexOf("if(f.id==='bizJournal')"), source.indexOf("if(f.id==='bizEntry')"));
  assert.match(submit, /data\.accountingManualOutbox\.push/);
  assert.match(submit, /idempotencyKey:createAccountingRequestId\(\)/);
  assert.match(submit, /scheduleRelationalAccountingWork\(\)/);
  const relationalSubmit = submit.slice(submit.indexOf('if(accountingLedgerUiEnabled())'), submit.indexOf('data.accountingJournal=data.accountingJournal||[];'));
  assert.doesNotMatch(relationalSubmit, /data\.accountingJournal\.push/);
});

test('relational reversals are queued and sent only through the immutable reversal RPC', () => {
  const pump = source.slice(source.indexOf('async function pumpReversalOutbox'), source.indexOf('function scheduleRelationalAccountingWork'));
  assert.ok(pump.indexOf('await persistAccountingWorkspaceAcknowledged(userId,generation)') < pump.indexOf('MTBusinessAccountingLedger.reverseEntry'));
  assert.match(pump, /idempotencyKey:item\.idempotencyKey/);
  const click = source.slice(source.indexOf("const reverse=e.target.closest('[data-biz-reverse]')"), source.indexOf("const supplierPaid=e.target.closest"));
  assert.match(click, /data\.accountingReversalOutbox\.push/);
  assert.match(click, /originalEntryId:String\(original\.id\)/);
  assert.match(click, /scheduleRelationalAccountingWork\(\)/);
  const relationalClick = click.slice(click.indexOf('if(accountingLedgerUiEnabled())'), click.indexOf("const original=(data.accountingJournal"));
  assert.doesNotMatch(relationalClick, /MTBusinessAccounting\.reverseJournal\(original/);
});

test('accounting reports and CSV export use the relational journal only in gated relational mode', () => {
  const render = source.slice(source.indexOf('function renderRelationalAccounting'), source.indexOf('function renderAccounting'));
  assert.match(render, /A\.summarize\(journal\)/);
  const exportBlock = source.slice(source.lastIndexOf("if(e.target.closest('#bizAccountingExport'))"), source.indexOf("if(e.target.closest('#bizEditProfile'))"));
  assert.match(exportBlock, /accountingLedgerUiEnabled\(\)\?\(relationalAccountingState\.journal\|\|\[\]\):\(data\.accountingJournal\|\|\[\]\)/);
});

test('manual journal form requires two distinct active accounts', () => {
  assert.match(source, /state\.activeAccounts\.length>=2&&debitDefault!==creditDefault/);
  assert.match(source, /type="submit"'\+\(canPostManual\?'':' disabled'\)\+/);
  assert.match(source, /entry\.lines\[0\]\.account===entry\.lines\[1\]\.account/);
  assert.match(source, /יש לבחור חשבון חובה וחשבון זכות שונים/);
});

test('manual queue retry clears backoff for pending journals and reversals', () => {
  const clickHandler = source.slice(source.indexOf("if(e.target.closest('#bizRetryAccountingQueue'))"), source.indexOf("if(e.target.closest('#bizRetrySync'))"));
  assert.match(clickHandler, /accountingManualOutbox\|\|\[\]\)\.filter\(item=>item\?\.status==='pending'\)\.forEach\(item=>\{item\.nextAttemptAt=null\}\)/);
  assert.match(clickHandler, /accountingReversalOutbox\|\|\[\]\)\.filter\(item=>item\?\.status==='pending'\)\.forEach\(item=>\{item\.nextAttemptAt=null\}\)/);
  assert.match(clickHandler, /save\(\);scheduleRelationalAccountingWork\(\)/);
});

test('account changes invalidate in-flight relational reads and posting queues', () => {
  const handler = source.slice(source.indexOf("window.addEventListener('mt:user-ready'"), source.indexOf("document.addEventListener('submit'"));
  assert.match(handler, /relationalLedgerLoadGeneration\+\+/);
  assert.match(handler, /relationalAccountingState=\{status:'idle'/);
  assert.match(source, /generation===relationalLedgerLoadGeneration&&window\.mtUser\?\.id===userId/);
});

test('the browser never performs direct inserts or updates to relational journal tables', () => {
  assert.doesNotMatch(source, /from\(['"]mt_journal_(?:entries|lines)['"]\)\.(?:insert|upsert|update|delete)/);
  assert.match(source, /MTBusinessAccountingLedger\.postManual/);
  assert.match(source, /MTBusinessAccountingLedger\.reverseEntry/);
});
