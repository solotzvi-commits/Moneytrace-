/* MONEYTRACE per-workspace legacy accounting import preview and staging.
   Preview is read-only. No database calls occur until an explicitly confirmed import
   is staged in the existing versioned Business Mode workspace. */
(function(root,factory){
 'use strict';
 const api=factory(root);
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.MTBusinessAccountingLegacyImport=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(root){
 'use strict';
 const DAY=/^\d{4}-\d{2}-\d{2}$/;
 let datesModule=null;
 if(typeof module==='object'&&module.exports){
  try{datesModule=require('./date-validation.js');}catch(error){datesModule=null;}
 }
 const localToday=()=>{
  const shared=datesModule||(root&&root.MoneytraceDates);
  if(shared?.localDateKey)return shared.localDateKey();
  const d=new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
 };
 const SOURCE_TYPES=new Set(['customer_receipt','supplier_payment','other_income','other_expense']);
 const cents=value=>{
  const n=Number(value);
  return Number.isFinite(n)?Math.round((n+Number.EPSILON)*100):NaN;
 };
 const amountFromCents=value=>value/100;
 function validDate(value){
  if(!DAY.test(String(value||'')))return false;
  const parsed=new Date(String(value)+'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
 }
 function classifyCash(entry){
  if(entry?.sourceType==='customer_invoice_receipt'||entry?.invoiceId||entry?.sourceInvoiceId)return 'customer_receipt';
  if(entry?.supplierBillId)return 'supplier_payment';
  if(entry?.kind==='income')return 'other_income';
  if(entry?.kind==='expense')return 'other_expense';
  return null;
 }
 function sameCash(event,item){
  return event.date===item.date
   &&String(event.memo||'')===item.memo
   &&cents(event.amount)===item.amountCents;
 }
 function sameLines(a,b){
  if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length)return false;
  return a.every((line,i)=>{
   const other=b[i];
   return String(line.account)===String(other.account)
    &&cents(line.debit||0)===cents(other.debit||0)
    &&cents(line.credit||0)===cents(other.credit||0)
    &&String(line.description||'')===String(other.description||'');
  });
 }
 function sameReversal(original,reversal){
  if(!Array.isArray(original?.lines)||!Array.isArray(reversal?.lines)||original.lines.length!==reversal.lines.length)return false;
  return original.lines.every((line,index)=>{
   const reversed=reversal.lines[index];
   return String(line.account)===String(reversed?.account)
    &&cents(line.debit||0)===cents(reversed?.credit||0)
    &&cents(line.credit||0)===cents(reversed?.debit||0);
  });
 }
 function normalizeManual(entry,accountCodes,validateJournal){
  if(!entry||typeof entry!=='object')throw new Error('Journal entry is not an object.');
  const id=String(entry.id||'').trim();
  if(!id||id.length>160)throw new Error('Journal entry has no stable ID.');
  if(!validDate(entry.date))throw new Error('Journal date is missing or invalid.');
  const memo=String(entry.memo||'').trim();
  if(!memo||memo.length>500)throw new Error('Journal description is missing or too long.');
  if(!Array.isArray(entry.lines)||entry.lines.length<2)throw new Error('Journal needs at least two lines.');
  const lines=entry.lines.map(line=>{
   const account=String(line?.account||'');
   if(!account)throw new Error('Journal line has no account code.');
   if(accountCodes&& !accountCodes.has(account))throw new Error('Account '+account+' is not in the current chart of accounts.');
   const debit=Number(line?.debit||0),credit=Number(line?.credit||0);
   if(!Number.isFinite(debit)||!Number.isFinite(credit)||debit<0||credit<0
      ||(debit>0&&credit>0)||((debit===0)===(credit===0)))throw new Error('Journal line has invalid debit or credit values.');
   return {account,description:String(line?.description||''),debit,credit};
  });
  const normalized={id,date:String(entry.date),memo,lines,reversalOf:entry.reversalOf?String(entry.reversalOf):null,reversedBy:entry.reversedBy?String(entry.reversedBy):null};
  if(typeof validateJournal==='function'){
   validateJournal({date:normalized.date,memo:normalized.memo,lines:normalized.lines});
  }else{
   const debit=lines.reduce((sum,line)=>sum+line.debit,0);
   const credit=lines.reduce((sum,line)=>sum+line.credit,0);
   if(cents(debit)<=0||cents(debit)!==cents(credit))throw new Error('Journal entry is not balanced.');
  }
  return normalized;
 }
 function preview(data,options={}){
  if(!data||typeof data!=='object')throw new TypeError('Business workspace data is required.');
  const today=options.today||localToday();
  if(!validDate(today))throw new Error('A valid preview date is required.');
  const accountCodes=options.accountCodes?new Set(options.accountCodes.map(String)):null;
  const validateJournal=options.validateJournal;
  const issues=[],cash=[],futureCash=[],manual=[],reversals=[];
  const entries=Array.isArray(data.entries)?data.entries:[];
  const cashOutbox=Array.isArray(data.accountingOutbox)?data.accountingOutbox:[];
  const manualOutbox=Array.isArray(data.accountingManualOutbox)?data.accountingManualOutbox:[];
  const reversalOutbox=Array.isArray(data.accountingReversalOutbox)?data.accountingReversalOutbox:[];
  const cashSeen=new Map();

  for(const [index,entry] of entries.entries()){
   const sourceType=classifyCash(entry);
   if(!sourceType){
    issues.push({type:'cash',sourceId:String(entry?.id||''),message:'Entry '+(index+1)+' has no supported income/expense type.'});
    continue;
   }
   const sourceId=String(entry?.id||'').trim();
   const date=String(entry?.date||'');
   const memo=String(entry?.title||entry?.memo||'').trim();
   const amountCents=cents(entry?.amount);
   if(!sourceId||sourceId.length>160){issues.push({type:'cash',sourceId,message:'Cash entry '+(index+1)+' has no stable ID.'});continue}
   if(!validDate(date)){issues.push({type:'cash',sourceId,message:'Cash entry '+sourceId+' has an invalid date.'});continue}
   if(!memo||memo.length>500){issues.push({type:'cash',sourceId,message:'Cash entry '+sourceId+' has an invalid description.'});continue}
   if(!Number.isInteger(amountCents)||amountCents<=0){issues.push({type:'cash',sourceId,message:'Cash entry '+sourceId+' has an invalid or sub-cent amount.'});continue}
   const item={sourceType,sourceId,date,memo,amountCents,amount:amountFromCents(amountCents)};
   const identity=sourceType+':'+sourceId;
   const duplicate=cashSeen.get(identity);
   if(duplicate){
    if(!sameCash(duplicate,item))issues.push({type:'cash',sourceId,message:'Duplicate cash source '+identity+' has conflicting amounts, dates or descriptions.'});
    continue;
   }
   cashSeen.set(identity,item);
   const existing=cashOutbox.find(event=>event?.sourceType===sourceType&&String(event.sourceId)===sourceId);
   if(existing&&!sameCash(existing,item)){
    issues.push({type:'cash',sourceId,message:'Existing accounting outbox record conflicts with cash entry '+sourceId+'.'});
    continue;
   }
   if(existing?.status==='blocked'){
    issues.push({type:'cash',sourceId,message:'Cash source '+sourceId+' is blocked and must be reviewed before import.'});
    continue;
   }
   if(date>today){futureCash.push({...item,status:existing?.status||'deferred'});continue}
   cash.push({...item,alreadyStaged:!!existing,status:existing?.status||'not_staged'});
  }

  const rawJournal=Array.isArray(data.accountingJournal)?data.accountingJournal:[];
  const normalizedJournal=[],ids=new Set();
  for(const [index,entry] of rawJournal.entries()){
   try{
    const normalized=normalizeManual(entry,accountCodes,validateJournal);
    if(ids.has(normalized.id))throw new Error('Duplicate journal ID '+normalized.id+'.');
    ids.add(normalized.id);
    normalizedJournal.push(normalized);
   }catch(error){
    issues.push({type:'manual_journal',sourceId:String(entry?.id||''),message:'Journal entry '+(index+1)+': '+String(error?.message||error)});
   }
  }
  const journalById=new Map(normalizedJournal.map(entry=>[entry.id,entry]));
  const reversalByOriginal=new Map();
  for(const entry of normalizedJournal){
   if(!entry.reversalOf)continue;
   const original=journalById.get(entry.reversalOf);
   if(!original||original.reversalOf){
    issues.push({type:'reversal',sourceId:entry.id,message:'Reversal '+entry.id+' has no valid original journal entry.'});
    continue;
   }
   if(original.reversedBy!==entry.id){
    issues.push({type:'reversal',sourceId:entry.id,message:'Reversal '+entry.id+' does not match the original journal reversal reference.'});
    continue;
   }
   if(!sameReversal(original,entry)){
    issues.push({type:'reversal',sourceId:entry.id,message:'Reversal '+entry.id+' does not exactly reverse the original journal lines.'});
    continue;
   }
   if(reversalByOriginal.has(entry.reversalOf)){
    issues.push({type:'reversal',sourceId:entry.id,message:'Original journal '+entry.reversalOf+' has more than one legacy reversal.'});
    continue;
   }
   reversalByOriginal.set(entry.reversalOf,entry.id);
  }
  for(const entry of normalizedJournal){
   if(entry.reversedBy&&!journalById.has(entry.reversedBy)){
    issues.push({type:'reversal',sourceId:entry.id,message:'Journal '+entry.id+' is marked reversed but its reversal entry is missing.'});
   }else if(entry.reversedBy&&reversalByOriginal.get(entry.id)!==entry.reversedBy){
    issues.push({type:'reversal',sourceId:entry.id,message:'Journal '+entry.id+' has inconsistent reversal references.'});
   }
  }

  for(const entry of normalizedJournal.filter(item=>!item.reversalOf)){
   const existing=manualOutbox.find(item=>String(item?.legacyEntryId||'')===entry.id);
   if(existing&&(String(existing.date)!==entry.date||String(existing.memo)!==entry.memo||!sameLines(existing.lines,entry.lines))){
    issues.push({type:'manual_journal',sourceId:entry.id,message:'An existing import request conflicts with legacy journal '+entry.id+'.'});
    continue;
   }
   if(existing?.status==='blocked'){
    issues.push({type:'manual_journal',sourceId:entry.id,message:'Legacy journal '+entry.id+' has a blocked import request that must be reviewed.'});
    continue;
   }
   if(existing?.status==='posted'&&!existing.journalEntryId){
    issues.push({type:'manual_journal',sourceId:entry.id,message:'Legacy journal '+entry.id+' is marked posted but has no server journal ID.'});
    continue;
   }
   manual.push({...entry,alreadyStaged:!!existing,status:existing?.status||'not_staged'});
  }
  for(const entry of normalizedJournal.filter(item=>item.reversalOf)){
   const existing=reversalOutbox.find(item=>String(item?.legacyReversalId||'')===entry.id);
   if(existing?.status==='blocked'){
    issues.push({type:'reversal',sourceId:entry.id,message:'Legacy reversal '+entry.id+' has a blocked import request that must be reviewed.'});
    continue;
   }
   if(existing&&String(existing.legacyOriginalId||'')!==entry.reversalOf){
    issues.push({type:'reversal',sourceId:entry.id,message:'An existing reversal request conflicts with legacy journal '+entry.id+'.'});
    continue;
   }
   reversals.push({
    legacyReversalId:entry.id,
    legacyOriginalId:entry.reversalOf,
    reversalDate:entry.date,
    reason:('Legacy reversal: '+entry.memo).slice(0,500),
    alreadyStaged:!!existing,
    status:existing?.status||'waiting_for_original'
   });
  }

  const manifestItems=cash.length+manual.length+reversals.length;
  return {
   today,
   cash,
   futureCash,
   manual,
   reversals,
   issues,
   counts:{
    cash:cash.length,
    cashAlreadyStaged:cash.filter(x=>x.alreadyStaged).length,
    cashToStage:cash.filter(x=>!x.alreadyStaged).length,
    futureCash:futureCash.length,
    manual:manual.length,
    manualAlreadyStaged:manual.filter(x=>x.alreadyStaged).length,
    reversals:reversals.length,
    issues:issues.length,
    total:manifestItems
   },
   canStart:issues.length===0
  };
 }

 function begin(data,previewResult,idFactory,options={}){
  if(!data||typeof data!=='object')throw new TypeError('Business workspace data is required.');
  if(data.accountingLegacyImport?.status==='completed')throw new Error('This workspace legacy accounting import is already complete.');
  if(data.accountingLegacyImport?.status==='importing'||data.accountingLegacyImport?.status==='finalizing')throw new Error('A legacy accounting import is already in progress.');
  if(!previewResult||previewResult.issues?.length)throw new Error('Resolve all preview issues before starting the import.');
  if(typeof idFactory!=='function')throw new TypeError('A secure id factory is required.');
  const cloud=options.cloud||root?.MTBusinessAccountingCloud;
  if(!cloud||typeof cloud.stage!=='function')throw new Error('The accounting cash-event adapter is unavailable.');
  data.accountingOutbox=Array.isArray(data.accountingOutbox)?data.accountingOutbox:[];
  data.accountingManualOutbox=Array.isArray(data.accountingManualOutbox)?data.accountingManualOutbox:[];
  data.accountingReversalOutbox=Array.isArray(data.accountingReversalOutbox)?data.accountingReversalOutbox:[];
  const manifest={
   version:1,
   startedAt:new Date().toISOString(),
   today:previewResult.today,
   cash:previewResult.cash.map(x=>({sourceType:x.sourceType,sourceId:x.sourceId})),
   futureCash:previewResult.futureCash.map(x=>({sourceType:x.sourceType,sourceId:x.sourceId})),
   manual:previewResult.manual.map(x=>({legacyEntryId:x.id})),
   reversals:previewResult.reversals.map(x=>({legacyReversalId:x.legacyReversalId,legacyOriginalId:x.legacyOriginalId,reversalDate:x.reversalDate,reason:x.reason}))
  };
  for(const item of previewResult.cash){
   const staged=cloud.stage(data,{id:item.sourceId,date:item.date,title:item.memo,amount:item.amount},item.sourceType);
   if(!staged?.event)throw new Error('Could not stage cash source '+item.sourceId+'.');
   if(staged.event.status!=='posted'){
    staged.event.status='pending';
    staged.event.nextAttemptAt=null;
   }
  }
  for(const item of previewResult.futureCash){
   const existing=data.accountingOutbox.find(event=>event?.sourceType===item.sourceType&&String(event.sourceId)===item.sourceId);
   if(existing&&existing.status!=='posted'){
    existing.status='deferred';
    existing.nextAttemptAt=null;
    existing.lastError='Future-dated entry is planned, not a cash event yet.';
   }
  }
  for(const item of previewResult.manual){
   let existing=data.accountingManualOutbox.find(outbox=>String(outbox?.legacyEntryId||'')===item.id);
   if(!existing){
    existing={
     idempotencyKey:idFactory(),
     legacyEntryId:item.id,
     date:item.date,
     memo:item.memo,
     lines:item.lines.map(line=>({...line})),
     status:'pending',attempts:0,lastError:null,nextAttemptAt:null,createdAt:new Date().toISOString()
    };
    data.accountingManualOutbox.push(existing);
   }
  }
  data.accountingLegacyImport={version:1,status:'importing',manifest,issues:[],startedAt:manifest.startedAt,completedAt:null};
  return {manifest,progress:progress(data)};
 }

 function materializeReversals(data,idFactory){
  const state=data?.accountingLegacyImport;
  if(!state||state.version!==1||state.status!=='importing')return {created:0,waiting:0};
  if(typeof idFactory!=='function')throw new TypeError('A secure id factory is required.');
  data.accountingReversalOutbox=Array.isArray(data.accountingReversalOutbox)?data.accountingReversalOutbox:[];
  const manual=Array.isArray(data.accountingManualOutbox)?data.accountingManualOutbox:[];
  let created=0,waiting=0;
  for(const item of state.manifest?.reversals||[]){
   const existing=data.accountingReversalOutbox.find(x=>String(x?.legacyReversalId||'')===String(item.legacyReversalId));
   if(existing)continue;
   const original=manual.find(x=>String(x?.legacyEntryId||'')===String(item.legacyOriginalId)&&x.status==='posted'&&x.journalEntryId);
   if(!original){waiting++;continue}
   data.accountingReversalOutbox.push({
    idempotencyKey:idFactory(),
    legacyReversalId:item.legacyReversalId,
    legacyOriginalId:item.legacyOriginalId,
    originalEntryId:String(original.journalEntryId),
    reversalDate:String(item.reversalDate),
    reason:String(item.reason||'Legacy reversal'),
    status:'pending',attempts:0,lastError:null,nextAttemptAt:null,createdAt:new Date().toISOString()
   });
   created++;
  }
  return {created,waiting};
 }

 function progress(data){
  const state=data?.accountingLegacyImport;
  if(!state||state.version!==1||!state.manifest)return {status:'not_started',total:0,posted:0,pending:0,blocked:0,waiting:0,canFinalize:false};
  const cashOutbox=Array.isArray(data.accountingOutbox)?data.accountingOutbox:[];
  const manualOutbox=Array.isArray(data.accountingManualOutbox)?data.accountingManualOutbox:[];
  const reversalOutbox=Array.isArray(data.accountingReversalOutbox)?data.accountingReversalOutbox:[];
  const all=[
   ...(state.manifest.cash||[]).map(item=>cashOutbox.find(x=>x?.sourceType===item.sourceType&&String(x.sourceId)===String(item.sourceId))),
   ...(state.manifest.manual||[]).map(item=>manualOutbox.find(x=>String(x?.legacyEntryId||'')===String(item.legacyEntryId))),
   ...(state.manifest.reversals||[]).map(item=>reversalOutbox.find(x=>String(x?.legacyReversalId||'')===String(item.legacyReversalId)))
  ];
  const posted=all.filter(x=>x?.status==='posted').length;
  const blocked=all.filter(x=>x?.status==='blocked').length;
  const pending=all.filter(x=>x?.status==='pending').length;
  const waiting=all.filter(x=>!x||x.status==='waiting_for_original'||x.status==='deferred').length;
  const total=all.length;
  const canFinalize=state.status==='importing'&&posted===total&&blocked===0&&pending===0&&waiting===0&&!(state.issues||[]).length;
  return {status:state.status,total,posted,pending,blocked,waiting,canFinalize,issues:(state.issues||[]).length};
 }

 function setFinalizing(data){
  const current=progress(data);
  if(!current.canFinalize)throw new Error('Every legacy accounting item must be posted and acknowledged before finalization.');
  data.accountingLegacyImport.status='finalizing';
  data.accountingLegacyImport.finalizingAt=new Date().toISOString();
  return progress(data);
 }
 function setCompleted(data){
  const state=data?.accountingLegacyImport;
  if(!state||state.status!=='finalizing')throw new Error('The legacy accounting import is not ready for completion.');
  const current=progress({...data,accountingLegacyImport:{...state,status:'importing'}});
  if(current.posted!==current.total||current.blocked||current.pending||current.waiting||current.issues)throw new Error('Legacy import work changed before completion.');
  state.status='completed';
  state.completedAt=new Date().toISOString();
  return progress(data);
 }

 return {validDate,classifyCash,preview,begin,materializeReversals,progress,setFinalizing,setCompleted};
});
