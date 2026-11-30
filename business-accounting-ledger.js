/* MONEYTRACE relational ledger client.
   Reads posted rows and exposes narrow RPC-only manual posting/reversal operations. */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.MTBusinessAccountingLedger=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
 'use strict';
 const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 const PAGE_SIZE=500;
 function isCalendarDate(value){
  const date=String(value||'');
  if(!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date))return false;
  const parsed=new Date(date+'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===date;
 }

 function assertCurrent(isCurrent){
  if(!isCurrent())throw new Error('The signed-in account changed while the accounting ledger was loading.');
 }
 function asUuid(value,label){
  const result=String(value||'');
  if(!result)throw new Error((label||'A UUID')+' is required.');
  if(!UUID.test(result))throw new Error((label||'The value')+' must be a valid UUID.');
  return result;
 }
 async function rpc(client,name,args){
  if(!client||typeof client.rpc!=='function')throw new TypeError('Supabase RPC client is unavailable.');
  const result=await client.rpc(name,args);
  if(result?.error)throw result.error;
  if(typeof result?.data!=='string'||!result.data)throw new Error('The accounting service did not return an acknowledged record ID.');
  return result.data;
 }
 async function resolveBusiness(client,businessName,currency='ILS'){
  const id=await rpc(client,'mt_get_or_create_workspace_business',{
   p_name:String(businessName||'').trim()||'MONEYTRACE Business',
   p_currency:currency
  });
  return asUuid(id,'The ledger business ID');
 }
 async function readAll(client,table,columns,businessId,orderColumn,isCurrent,pageSize){
  const rows=[];
  for(let start=0;start<100000;start+=pageSize){
   assertCurrent(isCurrent);
   let query=client.from(table).select(columns).eq('business_id',businessId);
   if(orderColumn)query=query.order(orderColumn,{ascending:true});
   const {data,error}=await query.range(start,start+pageSize-1);
   if(error)throw error;
   if(!Array.isArray(data))throw new Error('The ledger returned an invalid '+table+' response.');
   rows.push(...data);
   if(data.length<pageSize)return rows;
  }
  throw new Error('The accounting ledger exceeded the safe read limit. Use a date filter or export.');
 }

 async function loadLedger(options={}){
  const {client,businessName,currency='ILS',isCurrent=()=>true,pageSize=PAGE_SIZE}=options;
  if(!Number.isInteger(pageSize)||pageSize<1||pageSize>1000)throw new RangeError('Accounting ledger page size must be between 1 and 1000.');
  assertCurrent(isCurrent);
  const businessId=await resolveBusiness(client,businessName,currency);
  assertCurrent(isCurrent);

  const accountQuery=await client.from('mt_accounts')
   .select('id,code,name,account_type,is_active')
   .eq('business_id',businessId)
   .order('code',{ascending:true});
  if(accountQuery.error)throw accountQuery.error;
  if(!Array.isArray(accountQuery.data))throw new Error('The ledger returned an invalid account list.');
  // Keep inactive accounts in the read model: historical journal lines may
  // legitimately reference an account that is no longer available for new posts.
  const accounts=accountQuery.data;
  const activeAccounts=accounts.filter(account=>account.is_active!==false);
  const accountById=new Map(accounts.map(account=>[String(account.id),account]));
  const accountByCode=new Map(activeAccounts.map(account=>[String(account.code),account]));

  const entries=await readAll(client,'mt_journal_entries',
   'id,entry_number,entry_date,memo,source,reversal_of,created_at',
   businessId,'entry_number',isCurrent,pageSize);
  assertCurrent(isCurrent);
  const lines=await readAll(client,'mt_journal_lines',
   'id,journal_entry_id,account_id,description,debit,credit',
   businessId,'id',isCurrent,pageSize);
  assertCurrent(isCurrent);

  const linesByEntry=new Map();
  for(const line of lines){
   const account=accountById.get(String(line.account_id));
   if(!account)throw new Error('A journal line references an account that is not in this business chart.');
   const key=String(line.journal_entry_id);
   if(!linesByEntry.has(key))linesByEntry.set(key,[]);
   linesByEntry.get(key).push({
    account:String(account.code),
    description:line.description||'',
    debit:Number(line.debit||0),
    credit:Number(line.credit||0)
   });
  }
  const journal=entries.map(entry=>({
   id:String(entry.id),
   entryNumber:Number(entry.entry_number),
   date:String(entry.entry_date),
   memo:String(entry.memo||''),
   source:String(entry.source||'manual'),
   reversalOf:entry.reversal_of?String(entry.reversal_of):null,
   createdAt:entry.created_at||null,
   lines:linesByEntry.get(String(entry.id))||[]
  }));
  const validator=rootAccountingValidator();
  if(validator?.validateJournalSet)validator.validateJournalSet(journal);
  return {businessId,accounts,activeAccounts,accountByCode:Object.fromEntries([...accountByCode].map(([code,account])=>[code,account.id])),journal};
 }
 function rootAccountingValidator(){
  return typeof globalThis!=='undefined'?globalThis.MTBusinessAccounting:null;
 }

 async function postManual(options={}){
  const {client,businessId,entry,accountByCode,idempotencyKey}=options;
  const business=asUuid(businessId,'The ledger business ID');
  const key=asUuid(idempotencyKey,'The journal idempotency key');
  if(!entry||!/^\d{4}-\d{2}-\d{2}$/.test(String(entry.date||''))||!String(entry.memo||'').trim()||!Array.isArray(entry.lines)||entry.lines.length<2){
   throw new Error('A valid manual journal entry is required.');
  }
  if(!accountByCode||typeof accountByCode!=='object')throw new Error('The business chart of accounts has not loaded.');
  const lines=entry.lines.map(line=>{
   const accountId=accountByCode[String(line.account||'')];
   if(!accountId)throw new Error('Account '+String(line.account||'')+' is not available in this business chart.');
   return {
    account_id:asUuid(accountId,'The ledger account ID'),
    description:String(line.description||entry.memo).slice(0,500),
    debit:Number(line.debit||0),
    credit:Number(line.credit||0)
   };
  });
  return rpc(client,'mt_post_journal_entry',{
   p_business_id:business,
   p_entry_date:entry.date,
   p_memo:String(entry.memo).trim(),
   p_lines:lines,
   p_idempotency_key:key,
   p_source:'manual'
  });
 }

 async function reverseEntry(options={}){
  const {client,businessId,originalEntryId,reversalDate,reason,idempotencyKey}=options;
  const business=asUuid(businessId,'The ledger business ID');
  const original=asUuid(originalEntryId,'The original journal entry ID');
  const key=asUuid(idempotencyKey,'The reversal idempotency key');
  const memo=String(reason||'').trim();
  if(!isCalendarDate(reversalDate))throw new Error('A valid reversal date is required.');
  if(!memo||memo.length>500)throw new Error('A reversal reason between 1 and 500 characters is required.');
  return rpc(client,'mt_reverse_journal_entry_on_date',{
   p_business_id:business,
   p_original_entry_id:original,
   p_reversal_date:reversalDate,
   p_reason:memo,
   p_idempotency_key:key
  });
 }

 return {PAGE_SIZE,resolveBusiness,loadLedger,postManual,reverseEntry};
});
