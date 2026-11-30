const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const source=fs.readFileSync(require.resolve('../business-mode.js'),'utf8');
const importer=fs.readFileSync(require.resolve('../business-accounting-legacy-import.js'),'utf8');
const loader=fs.readFileSync(require.resolve('../js/runtime/feature-loader.js'),'utf8');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');

test('legacy import preview is lazy-loaded with Business Mode',()=>{
 assert.match(loader,/business-accounting-legacy-import\.js/);
 assert.match(source,/window\.MTBusinessAccountingLegacyImport/);
});

test('relational accounting remains hidden until a completed import marker is acknowledged from cloud',()=>{
 assert.match(source,/function accountingLedgerUiEnabled\(\)\{return !sharedWorkspaceModeActive&&accountingLedgerRuntimeReady\(\)&&legacyAccountingImportCloudAcknowledged&&data\.accountingLegacyImport\?\.version===1&&data\.accountingLegacyImport\?\.status==='completed';\}/);
 assert.match(source,/legacyAccountingImportCloudAcknowledged=data\.accountingLegacyImport\?\.version===1&&data\.accountingLegacyImport\?\.status==='completed'/);
 assert.match(source,/legacyAccountingImportCloudAcknowledged=false/);
 assert.doesNotMatch(html,/MONEYTRACE_ACCOUNTING_LEDGER_(?:ENABLED|READ_MODEL_READY)/);
});

test('preview is displayed above the legacy journal and does not hide old data during import',()=>{
 assert.match(source,/const importPanel=renderLegacyAccountingImportPanel\(\)/);
 assert.match(source,/return importPanel\+'<section class="business-section"/);
 assert.match(source,/state\?\.status==='importing'\|\|state\?\.status==='finalizing'/);
 assert.match(source,/היומן הישן נשאר מוצג עד שכל הרשומות ייקלטו/);
});

test('starting an import requires an authenticated, cloud-ready workspace and explicit confirmation',()=>{
 const start=source.slice(source.indexOf('function startLegacyAccountingImport'),source.indexOf('async function finalizeLegacyAccountingImport'));
 assert.match(start,/window\.mtUser\?\.id/);
 assert.match(start,/cloudReady\|\|cloudConflict/);
 assert.match(start,/Import\.preview\(data/);
 assert.match(start,/if\(!confirm\(summary\)\)return false/);
 assert.match(start,/Import\.begin\(data,preview,createAccountingRequestId/);
});

test('completion is acknowledged by workspace cloud sync before the relational view is enabled',()=>{
 const finish=source.slice(source.indexOf('async function finalizeLegacyAccountingImport'),source.indexOf('function renderAccounting'));
 assert.ok(finish.indexOf('save();')<finish.indexOf('await persistAccountingWorkspaceAcknowledged(userId,generation)'));
 assert.ok(finish.indexOf('await persistAccountingWorkspaceAcknowledged(userId,generation)')<finish.indexOf('legacyAccountingImportCloudAcknowledged=true'));
 assert.ok(finish.indexOf('legacyAccountingImportCloudAcknowledged=true')<finish.indexOf('await loadRelationalAccountingLedger(true)'));
});

test('permanent manual journal and reversal failures become visible blocked items',()=>{
  const manual = source.slice(source.indexOf('async function pumpManualJournalOutbox'), source.indexOf('async function pumpReversalOutbox'));
  const reversal = source.slice(source.indexOf('async function pumpReversalOutbox'), source.indexOf('function scheduleRelationalAccountingWork'));
  assert.match(manual, /const permanent=\['23505','42501','22023','55000','P0002'\]\.includes\(errorCode\)/);
  assert.match(reversal, /const permanent=\['23505','42501','22023','55000','P0002'\]\.includes\(errorCode\)/);
  assert.match(source, /const blockedDetails=\[\.\.\.blockedCash\.map/);
 assert.match(source, /blockedDetails\.map\(x=>'<li>'\+esc\(x\)\+'<\/li>'\)/);
  assert.match(source, /item\.status=permanent\?'blocked':'pending'/);
});

test('legacy reversal import retains the original reversal date for the date-aware RPC',()=>{
  assert.match(importer, /reversalDate:entry\.date/);
  assert.match(importer, /reversalDate:String\(item\.reversalDate\)/);
  assert.match(source, /originalEntryId:item\.originalEntryId,reversalDate:item\.reversalDate/);
  assert.match(source, /reversalDate:today\(\),reason:reason\.trim\(\)/);
});

test('manual journals and reversals cannot change the legacy journal during import',()=>{
 assert.match(source,/\['importing','finalizing'\]\.includes\(data\.accountingLegacyImport\?\.status\)/);
 assert.match(source,/יש להשלים את ייבוא היומן הקיים לפני רישום פקודה חדשה/);
 assert.match(source,/יש להשלים את ייבוא היומן הקיים לפני ביטול פקודה/);
});

test('cash, manual and reversal import queues wait for server confirmation and retain import source identities',()=>{
 const importer=fs.readFileSync(require.resolve('../business-accounting-legacy-import.js'),'utf8');
 assert.match(source,/materializeReversals\(data,createAccountingRequestId\)/);
 assert.match(importer,/legacyEntryId:item\.id/);
 assert.match(importer,/legacyReversalId:item\.legacyReversalId/);
 assert.match(source,/await persistAccountingWorkspaceAcknowledged\(userId,generation\)/);
});

