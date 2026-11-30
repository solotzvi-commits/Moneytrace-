const test=require('node:test');
const assert=require('node:assert/strict');
const Import=require('../business-accounting-legacy-import.js');
const Cloud=require('../business-accounting-cloud.js');
const Accounting=require('../business-accounting-core.js');
const uuid=(n)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');

function fixture(){
 return {
  entries:[
   {id:'receipt-1',kind:'income',title:'Customer receipt',category:'לקוחות',amount:100,date:'2026-11-29',invoiceId:'invoice-1',sourceType:'customer_invoice_receipt'},
   {id:'supplier-1',kind:'expense',title:'Supplier paid',category:'ספקים',amount:25,date:'2026-11-29',supplierBillId:'bill-1'},
   {id:'other-income-1',kind:'income',title:'Other income',amount:40,date:'2026-11-28'},
   {id:'future-expense',kind:'expense',title:'Planned rent',amount:500,date:'2026-12-03'}
  ],
  accountingOutbox:[],
  accountingJournal:[
   {id:'manual-1',date:'2026-11-27',memo:'Opening funds',reversedBy:'manual-reversal-1',lines:[{account:'1000',debit:500,credit:0},{account:'3000',debit:0,credit:500}]},
   {id:'manual-reversal-1',date:'2026-11-28',memo:'Reversal: Opening funds — Correction',reversalOf:'manual-1',lines:[{account:'1000',debit:0,credit:500},{account:'3000',debit:500,credit:0}]}
  ],
  accountingManualOutbox:[],
  accountingReversalOutbox:[]
 };
}
const options={today:'2026-11-30',accountCodes:Accounting.ACCOUNTS.map(x=>x.code),validateJournal:Accounting.validateJournal};

test('preview is read-only and separates past cash events from future planned entries',()=>{
 const data=fixture(),before=JSON.stringify(data);
 const result=Import.preview(data,options);
 assert.equal(JSON.stringify(data),before);
 assert.equal(result.counts.cash,3);
 assert.equal(result.counts.futureCash,1);
 assert.equal(result.counts.manual,1);
 assert.equal(result.counts.reversals,1);
 assert.equal(result.canStart,true);
 assert.deepEqual(result.cash.map(x=>x.sourceType),['customer_receipt','supplier_payment','other_income']);
});

test('a legacy paid invoice without a dated receipt does not create an income source event',()=>{
 const data=fixture();
 data.invoices=[{id:'legacy-paid-without-receipt',status:'paid',amount:999,customer:'Old customer'}];
 const result=Import.preview(data,options);
 assert.equal(result.cash.some(item=>item.sourceId==='legacy-paid-without-receipt'),false);
 assert.equal(result.cash.filter(item=>item.sourceType==='customer_receipt').length,1);
});

test('preview blocks previously blocked or conflicting manual and reversal requests',()=>{
 const manual=fixture();
 manual.accountingManualOutbox.push({
  legacyEntryId:'manual-1',date:'2026-11-27',memo:'Opening funds',
  lines:manual.accountingJournal[0].lines,status:'blocked',lastError:'Account unavailable'
 });
 assert.ok(Import.preview(manual,options).issues.some(issue=>/blocked import request/.test(issue.message)));
 const reversal=fixture();
 reversal.accountingReversalOutbox.push({
  legacyReversalId:'manual-reversal-1',legacyOriginalId:'manual-1',
  status:'blocked',lastError:'Original has already been reversed'
 });
 assert.ok(Import.preview(reversal,options).issues.some(issue=>/blocked import request/.test(issue.message)));
});

test('preview detects bad dates, invalid amounts, duplicate source IDs and unsupported cash types',()=>{
 const data=fixture();
 data.entries.push(
  {id:'bad-date',kind:'income',title:'Bad date',amount:5,date:'2026-02-30'},
  {id:'bad-amount',kind:'expense',title:'Bad amount',amount:0,date:'2026-11-20'},
  {id:'receipt-1',kind:'income',title:'Conflicting duplicate',amount:200,date:'2026-11-29',sourceType:'customer_invoice_receipt'},
  {id:'unsupported',kind:'transfer',title:'Transfer',amount:5,date:'2026-11-20'}
 );
 const result=Import.preview(data,options);
 assert.ok(result.issues.some(x=>/invalid date/.test(x.message)));
 assert.ok(result.issues.some(x=>/invalid or sub-cent amount/.test(x.message)));
 assert.ok(result.issues.some(x=>/conflicting amounts/.test(x.message)));
 assert.ok(result.issues.some(x=>/no supported/.test(x.message)));
 assert.equal(result.canStart,false);
});

test('preview rejects legacy manual journals with invalid accounts, unbalanced lines or malformed dates',()=>{
 const data=fixture();
 data.accountingJournal.push(
  {id:'bad-account',date:'2026-11-20',memo:'Bad account',lines:[{account:'9999',debit:1,credit:0},{account:'1000',debit:0,credit:1}]},
  {id:'bad-balance',date:'2026-11-20',memo:'Bad balance',lines:[{account:'1000',debit:10,credit:0},{account:'3000',debit:0,credit:9}]},
  {id:'bad-date',date:'2026-02-30',memo:'Bad date',lines:[{account:'1000',debit:1,credit:0},{account:'3000',debit:0,credit:1}]}
 );
 const result=Import.preview(data,options);
 assert.ok(result.issues.some(x=>/Unknown account code|not in the current chart/.test(x.message)));
 assert.ok(result.issues.some(x=>/not balanced/.test(x.message)));
 assert.ok(result.issues.some(x=>/invalid/.test(x.message)));
 assert.equal(result.canStart,false);
});

test('preview blocks reversals whose references or amounts do not exactly reverse the original',()=>{
 const missingBackReference=fixture();
 delete missingBackReference.accountingJournal[0].reversedBy;
 assert.ok(Import.preview(missingBackReference,options).issues.some(x=>/does not match the original journal reversal reference/.test(x.message)));
 const changedAmounts=fixture();
 changedAmounts.accountingJournal[1].lines[0].credit=400;
 changedAmounts.accountingJournal[1].lines[1].debit=400;
 assert.ok(Import.preview(changedAmounts,options).issues.some(x=>/does not exactly reverse the original journal lines/.test(x.message)));
});

test('preview blocks orphaned or inconsistent reversal histories',()=>{
 const data=fixture();
 data.accountingJournal[1].reversalOf='missing-original';
 const result=Import.preview(data,options);
 assert.ok(result.issues.some(x=>/no valid original/.test(x.message)));
 assert.equal(result.canStart,false);
});

test('begin requires an issue-free preview and stages cash and original journals with stable IDs',()=>{
 const data=fixture(),preview=Import.preview(data,options);
 const result=Import.begin(data,preview,()=>uuid(1),{cloud:Cloud});
 assert.equal(data.accountingLegacyImport.status,'importing');
 assert.equal(data.accountingOutbox.length,3);
 assert.equal(data.accountingManualOutbox.length,1);
 assert.equal(data.accountingOutbox.every(x=>x.status==='pending'),true);
 assert.equal(data.accountingManualOutbox[0].legacyEntryId,'manual-1');
 assert.equal(data.accountingManualOutbox[0].idempotencyKey,uuid(1));
 assert.equal(data.accountingOutbox.some(x=>x.sourceId==='future-expense'),false);
 assert.equal(result.progress.total,5);
});

test('begin refuses blockers and does not partially stage records',()=>{
 const data=fixture();data.entries.push({id:'bad',kind:'income',amount:0,title:'Bad',date:'2026-11-29'});
 const before=JSON.stringify(data),preview=Import.preview(data,options);
 assert.throws(()=>Import.begin(data,preview,()=>uuid(1),{cloud:Cloud}),/Resolve all preview issues/);
 assert.equal(JSON.stringify(data),before);
});

test('begin rolls back all staged changes when a secure ID cannot be generated',()=>{
 const data=fixture(),before=JSON.stringify(data),preview=Import.preview(data,options);
 assert.throws(()=>Import.begin(data,preview,()=>{throw new Error('secure ID unavailable')},{cloud:Cloud}),/secure ID unavailable/);
 assert.equal(JSON.stringify(data),before);
});

test('begin is single-use and cannot overwrite an in-progress import',()=>{
 const data=fixture(),preview=Import.preview(data,options);
 Import.begin(data,preview,()=>uuid(1),{cloud:Cloud});
 const snapshot=JSON.stringify(data);
 assert.throws(()=>Import.begin(data,preview,()=>uuid(2),{cloud:Cloud}),/already in progress/);
 assert.equal(JSON.stringify(data),snapshot);
});

test('materializes legacy reversals only after their originals have server-confirmed journal IDs',()=>{
 const data=fixture(),preview=Import.preview(data,options);
 Import.begin(data,preview,()=>uuid(1),{cloud:Cloud});
 assert.deepEqual(Import.materializeReversals(data,()=>uuid(2)),{created:0,waiting:1});
 data.accountingManualOutbox[0].status='posted';
 data.accountingManualOutbox[0].journalEntryId=uuid(99);
 assert.deepEqual(Import.materializeReversals(data,()=>uuid(2)),{created:1,waiting:0});
 assert.equal(data.accountingReversalOutbox[0].originalEntryId,uuid(99));
 assert.equal(data.accountingReversalOutbox[0].legacyReversalId,'manual-reversal-1');
 assert.equal(data.accountingReversalOutbox[0].reversalDate,'2026-11-28');
 assert.equal(data.accountingReversalOutbox[0].status,'pending');
});

test('progress allows finalization only when all cash, manual and reversal records are posted',()=>{
 const data=fixture(),preview=Import.preview(data,options);
 Import.begin(data,preview,()=>uuid(1),{cloud:Cloud});
 assert.equal(Import.progress(data).canFinalize,false);
 data.accountingOutbox.forEach(x=>x.status='posted');
 data.accountingManualOutbox[0].status='posted';data.accountingManualOutbox[0].journalEntryId=uuid(99);
 Import.materializeReversals(data,()=>uuid(2));
 data.accountingReversalOutbox[0].status='posted';
 assert.equal(Import.progress(data).canFinalize,true);
 Import.setFinalizing(data);
 assert.equal(data.accountingLegacyImport.status,'finalizing');
 Import.setCompleted(data);
 assert.equal(data.accountingLegacyImport.status,'completed');
});

test('deferred future outbox sources remain excluded until their cash date becomes due',()=>{
 const data=fixture();
 data.accountingOutbox.push({sourceType:'other_expense',sourceId:'future-expense',date:'2026-12-03',memo:'Planned rent',amount:500,status:'pending'});
 const preview=Import.preview(data,options);
 assert.equal(preview.counts.futureCash,1);
 Import.begin(data,preview,()=>uuid(1),{cloud:Cloud});
 const existing=data.accountingOutbox.find(x=>x.sourceId==='future-expense');
 assert.equal(existing.status,'deferred');
 assert.equal(existing.nextAttemptAt,null);
});

test('preview reuses existing idempotent cash outbox entries and blocks conflicting ones',()=>{
 const data=fixture();
 Cloud.stage(data,{id:'receipt-1',date:'2026-11-29',title:'Customer receipt',amount:100},'customer_receipt');
 const preview=Import.preview(data,options);
 assert.equal(preview.cash[0].alreadyStaged,true);
 const conflict=fixture();
 conflict.accountingOutbox.push({sourceType:'customer_receipt',sourceId:'receipt-1',date:'2026-11-29',memo:'Wrong memo',amount:100,status:'pending'});
 assert.ok(Import.preview(conflict,options).issues.some(x=>/conflicts with cash entry/.test(x.message)));
});
