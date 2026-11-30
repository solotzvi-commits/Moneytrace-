/* Shared duplicate review for personal CSV and PDF imports. */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.MoneytraceImportReview=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
 'use strict';
 function normalizeDescription(value){
  return String(value??'').normalize('NFKC').toLocaleLowerCase('he-IL')
   .replace(/[\u0591-\u05C7]/g,'')
   .replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
 }
 function tokenDice(a,b){
  const left=new Set(a.split(' ').filter(Boolean)),right=new Set(b.split(' ').filter(Boolean));
  if(!left.size||!right.size)return 0;
  let shared=0;for(const token of left)if(right.has(token))shared++;
  return (2*shared)/(left.size+right.size);
 }
 function bigrams(value){
  const compact=value.replace(/\s+/g,' '),result=[];
  for(let i=0;i<compact.length-1;i++)result.push(compact.slice(i,i+2));
  return result;
 }
 function bigramDice(a,b){
  const left=bigrams(a),right=bigrams(b);if(!left.length||!right.length)return 0;
  const counts=new Map();for(const item of left)counts.set(item,(counts.get(item)||0)+1);
  let shared=0;for(const item of right){const count=counts.get(item)||0;if(count){shared++;counts.set(item,count-1);}}
  return (2*shared)/(left.length+right.length);
 }
 function similarDescription(left,right){
  const a=normalizeDescription(left),b=normalizeDescription(right);
  if(!a||!b)return false;if(a===b)return true;
  const shorter=a.length<=b.length?a:b,longer=a.length<=b.length?b:a;
  if(shorter.length>=4&&longer.includes(shorter))return true;
  return tokenDice(a,b)>=0.72||bigramDice(a,b)>=0.80;
 }
 function comparable(a,b){
  if(!a||!b)return false;
  const dateA=String(a.date||'').slice(0,10),dateB=String(b.date||'').slice(0,10);
  if(!dateA||dateA!==dateB)return false;
  const amountA=Math.round(Math.abs(Number(a.amount))*100),amountB=Math.round(Math.abs(Number(b.amount))*100);
  if(!Number.isFinite(amountA)||!Number.isFinite(amountB)||amountA!==amountB)return false;
  if(String(a.type||'expense').toLowerCase()!==String(b.type||'expense').toLowerCase())return false;
  if(a.currency&&b.currency&&String(a.currency).toUpperCase()!==String(b.currency).toUpperCase())return false;
  const accountA=a.accountId||a.account_id||a.account||'',accountB=b.accountId||b.account_id||b.account||'';
  if(accountA&&accountB&&String(accountA)!==String(accountB))return false;
  return similarDescription(a.description,b.description);
 }
 function createReview(incoming,existing){
  const source=Array.isArray(incoming)?incoming:[],saved=Array.isArray(existing)?existing:[],earlierInFile=[];
  const items=source.map((transaction,index)=>{
   let match=saved.find(candidate=>comparable(transaction,candidate)),matchType=match?'existing':null;
   if(!match){match=earlierInFile.find(candidate=>comparable(transaction,candidate));if(match)matchType='file';}
   earlierInFile.push(transaction);
   return {index,transaction,isDuplicate:Boolean(match),matchType,matchedTransaction:match||null,selected:!match};
  });
  const duplicateCount=items.filter(item=>item.isDuplicate).length;
  return Object.freeze({items:Object.freeze(items),totalCount:items.length,duplicateCount,newCount:items.length-duplicateCount});
 }
 return Object.freeze({normalizeDescription,similarDescription,comparable,createReview});
});
