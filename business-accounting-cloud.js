/* MONEYTRACE relational accounting outbox adapter.
   The hosted ledger remains disabled unless an explicit runtime flag is enabled.
   Outbox records are stored inside the existing Business Mode workspace snapshot. */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.MTBusinessAccountingCloud=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
 'use strict';

 const SOURCE_TYPES=new Set(['customer_receipt','supplier_payment','other_income','other_expense']);
 const DAY=/^\d{4}-\d{2}-\d{2}$/;
 const roundCents=value=>Math.round((Number(value)+Number.EPSILON)*100)/100;
 const isoDay=value=>{
  if(!DAY.test(String(value||'')))return false;
  const date=new Date(String(value)+'T00:00:00.000Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
 };
 const isEnabled=(flag)=>flag===true;

 function normalizeSource(entry,sourceType){
  if(!entry||!SOURCE_TYPES.has(sourceType))throw new TypeError('Unsupported accounting source event.');
  const sourceId=String(entry.id||'').trim();
  const date=String(entry.date||'');
  const memo=String(entry.title||entry.memo||'').trim();
  const amount=roundCents(entry.amount);
  if(!sourceId||sourceId.length>160)throw new Error('A stable source ID is required.');
  if(!isoDay(date))throw new Error('A valid accounting source date is required.');
  if(!memo||memo.length>500)throw new Error('A source description between 1 and 500 characters is required.');
  if(!Number.isFinite(amount)||amount<=0)throw new Error('The accounting source amount must be positive and at least one cent.');
  return {sourceType,sourceId,date,memo,amount};
 }

 function stage(data,entry,sourceType){
  if(!data||typeof data!=='object')throw new TypeError('Business workspace data is required.');
  const normalized=normalizeSource(entry,sourceType);
  if(!Array.isArray(data.accountingOutbox))data.accountingOutbox=[];
  const existing=data.accountingOutbox.find(item=>item.sourceType===sourceType&&String(item.sourceId)===normalized.sourceId);
  if(existing){
   const same=existing.date===normalized.date&&existing.memo===normalized.memo&&roundCents(existing.amount)===normalized.amount;
   if(!same)throw new Error('Accounting source ID already exists with different source data.');
   return {event:existing,created:false};
  }
  const createdAt=new Date().toISOString();
  const isFuture=normalized.date>createdAt.slice(0,10);
  const event={
   ...normalized,
   status:isFuture?'deferred':'pending',
   attempts:0,
   nextAttemptAt:null,
   lastAttemptAt:null,
   lastError:isFuture?'Future-dated entry is planned, not a cash event yet.':null,
   journalEntryId:null,
   createdAt
  };
  data.accountingOutbox.push(event);
  return {event,created:true};
 }

 function isConflict(error){
  const code=String(error?.code||'');
  const message=String(error?.message||error||'');
  return code==='23505'&&/different payload|already posted|already used/i.test(message);
 }
 function isPermanent(error){
  const code=String(error?.code||'');
  const message=String(error?.message||error||'');
  return isConflict(error)||['42501','22023','55000','P0002'].includes(code)
   ||/not available in this business chart|does not belong to this business|is inactive/i.test(message);
 }

 function retryAt(attempts,now){
  const delay=Math.min(60*60*1000,60*1000*(2**Math.min(Math.max(attempts-1,0),6)));
  return new Date(now+delay).toISOString();
 }

 async function drain(options={}){
  const {client,userId,businessName,currency='ILS',events,isCurrent=()=>true,onUpdate=async()=>{},now=()=>Date.now()}=options;
  if(!isEnabled(options.enabled))return {status:'disabled',processed:0};
  if(!client||typeof client.rpc!=='function'||!userId||!Array.isArray(events))return {status:'unavailable',processed:0};
  if(!isCurrent())return {status:'stale',processed:0};

  const attemptAt=now();
  const today=new Date(attemptAt).toISOString().slice(0,10);
  let changed=0;
  for(const event of events){
   if(!event||!['pending','deferred'].includes(event.status)||!validDate(event.date))continue;
   if(event.date>today&&event.status==='pending'){
    event.status='deferred';
    event.nextAttemptAt=null;
    event.lastError='Future-dated entry is planned, not a cash event yet.';
    changed++;
   }else if(event.date<=today&&event.status==='deferred'){
    event.status='pending';
    event.nextAttemptAt=null;
    event.lastError=null;
    changed++;
   }
  }
  if(changed&&isCurrent()){
   for(const event of events.filter(item=>item&&(['pending','deferred'].includes(item.status)))){
    if(event.date>today||event.date<=today)await onUpdate(event);
   }
  }
  const pending=events.filter(event=>event&&event.status==='pending'&&event.date<=today
   &&(!event.nextAttemptAt||!Number.isFinite(Date.parse(event.nextAttemptAt))||Date.parse(event.nextAttemptAt)<=attemptAt));
  if(!pending.length)return {status:changed?'deferred_updated':'empty',processed:0};
  let businessId;
  try{
   const result=await client.rpc('mt_get_or_create_workspace_business',{
    p_name:String(businessName||'').trim()||'MONEYTRACE Business',
    p_currency:currency
   });
   if(result?.error)throw result.error;
   businessId=result?.data;
   if(typeof businessId!=='string'||!businessId)throw new Error('The ledger business could not be resolved.');
  }catch(error){
   const message=String(error?.message||error).slice(0,500);
   for(const event of pending){
    event.attempts=Math.max(0,Number(event.attempts)||0)+1;
    event.lastAttemptAt=new Date(attemptAt).toISOString();
    event.lastError=message;
    event.nextAttemptAt=retryAt(event.attempts,attemptAt);
    if(isCurrent())await onUpdate(event);
   }
   return {status:'retry_scheduled',processed:0,error:message};
  }
  if(!isCurrent())return {status:'stale',processed:0};

  let processed=0;
  for(const event of pending){
   if(!isCurrent())return {status:'stale',processed};
   const eventAttemptAt=now();
   event.attempts=Math.max(0,Number(event.attempts)||0)+1;
   event.lastAttemptAt=new Date(eventAttemptAt).toISOString();
   event.lastError=null;
   let result;
   try{
    result=await client.rpc('mt_post_business_source_event',{
     p_business_id:businessId,
     p_source_type:event.sourceType,
     p_source_id:event.sourceId,
     p_entry_date:event.date,
     p_memo:event.memo,
     p_amount:event.amount
    });
    if(result?.error)throw result.error;
    if(typeof result?.data!=='string'||!result.data)throw new Error('The ledger did not acknowledge the journal entry.');
   }catch(error){
    const permanent=isPermanent(error);
    event.status=permanent?'blocked':'pending';
    event.lastError=String(error?.message||error).slice(0,500);
    event.nextAttemptAt=permanent?null:retryAt(event.attempts,eventAttemptAt);
    if(isCurrent())await onUpdate(event);
    return {status:permanent?'blocked':'retry_scheduled',processed,error:event.lastError};
   }

   if(!isCurrent())return {status:'stale',processed};
   event.status='posted';
   event.journalEntryId=result.data;
   event.postedAt=new Date(now()).toISOString();
   event.lastError=null;
   event.nextAttemptAt=null;
   processed++;
   await onUpdate(event);
  }
  return {status:'complete',processed};
 }

 return {SOURCE_TYPES,isEnabled,normalizeSource,stage,drain};
});
