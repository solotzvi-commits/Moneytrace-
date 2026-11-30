/* MONEYTRACE business payment helpers.
   Operational cash-basis records only; these are not statutory accounting entries. */
(function(root){
'use strict';
function isIsoDate(value){
  if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(String(value||'')))return false;
  const date=new Date(value+'T00:00:00.000Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
function cents(value){
  const number=Number(value);
  return Number.isFinite(number)?Math.round((number+Number.EPSILON)*100):NaN;
}
function defaultId(){
  if(typeof crypto!=='undefined'&&typeof crypto.randomUUID==='function')return crypto.randomUUID();
  return 'receipt-'+Date.now()+'-'+Math.random().toString(36).slice(2);
}
function recordInvoiceCollection(data,invoiceId,paidOn,idFactory=defaultId){
  if(!data||!Array.isArray(data.invoices)||!Array.isArray(data.entries)){
    throw new TypeError('Business invoice and entry data are unavailable.');
  }
  const invoice=data.invoices.find(item=>String(item.id)===String(invoiceId));
  if(!invoice)throw new Error('The payment request could not be found.');
  // Older records may have been marked paid without any receipt entry.
  // Preserve that historical state; do not invent a payment date or duplicate income.
  if(invoice.status==='paid')return{changed:false,reason:'already_paid',entry:null};
  const amountCents=cents(invoice.amount);
  if(!Number.isInteger(amountCents)||amountCents<=0)throw new Error('The payment request amount is invalid.');
  if(!isIsoDate(paidOn))throw new Error('Enter a valid payment date.');
  const existing=data.entries.find(entry=>String(entry.invoiceId||entry.sourceInvoiceId||'')===String(invoice.id));
  if(existing){
    if(existing.kind!=='income'||cents(existing.amount)!==amountCents){
      throw new Error('A conflicting income entry already references this payment request. Review it before proceeding.');
    }
    invoice.status='paid';
    invoice.paidAt=existing.date||paidOn;
    invoice.incomeEntryId=existing.id;
    return{changed:true,reused:true,entry:existing};
  }
  const id=String(idFactory()||'');
  if(!id||data.entries.some(entry=>String(entry.id)===id)){
    throw new Error('Could not create a unique payment record. Please try again.');
  }
  const customer=String(invoice.customer||'').trim();
  const title=String(invoice.title||'').trim();
  const entry={
    id,
    kind:'income',
    title:'תקבול מלקוח: '+(customer||'לקוח')+(title?' — '+title:''),
    category:'לקוחות',
    amount:amountCents/100,
    date:paidOn,
    customer,
    invoiceId:String(invoice.id),
    sourceType:'customer_invoice_receipt',
    createdAt:new Date().toISOString()
  };
  data.entries.push(entry);
  invoice.status='paid';
  invoice.paidAt=paidOn;
  invoice.incomeEntryId=id;
  return{changed:true,reused:false,entry};
}
const api={isIsoDate,recordInvoiceCollection};
root.MTBusinessPayments=api;
if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
