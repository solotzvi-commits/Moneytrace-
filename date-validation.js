/* Strict calendar-date validation for imported and manually entered dates. */
(function(root,factory){
 'use strict';
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.MoneytraceDates=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(){
 'use strict';
 function isValidIsoDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const [year,month,day]=value.split('-').map(Number);
  const date=new Date(Date.UTC(year,month-1,day));
  return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day;
 }
 // Calendar keys in the user's local timezone. Date-only values in the app
 // (transaction dates, due dates, budget months) are local calendar dates,
 // so deriving "today" from toISOString() (UTC) is yesterday for the first
 // hours after local midnight east of UTC (2-3h in Israel).
 function localDateKey(date=new Date()){
  if(!(date instanceof Date)||Number.isNaN(date.getTime()))return null;
  return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
 }
 function localMonthKey(date=new Date()){
  const key=localDateKey(date);
  return key?key.slice(0,7):null;
 }
 // Local calendar arithmetic: adding 86400000ms per day lands on the wrong
 // date across DST transitions; setDate() moves by calendar days.
 function localDateKeyAfterDays(days,from=new Date()){
  if(!(from instanceof Date)||Number.isNaN(from.getTime())||!Number.isFinite(Number(days)))return null;
  const date=new Date(from.getFullYear(),from.getMonth(),from.getDate());
  date.setDate(date.getDate()+Math.trunc(Number(days)));
  return localDateKey(date);
 }
 // Calendar keys in the user's local timezone. Date-only values in the app
 // (transaction dates, due dates, budget months) are local calendar dates,
 // so deriving "today" from toISOString() (UTC) is yesterday for the first
 // hours after local midnight east of UTC (2-3h in Israel).
 function localDateKey(date=new Date()){
  if(!(date instanceof Date)||Number.isNaN(date.getTime()))return null;
  return date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
 }
 function localMonthKey(date=new Date()){
  const key=localDateKey(date);
  return key?key.slice(0,7):null;
 }
 // Local calendar arithmetic: adding 86400000ms per day lands on the wrong
 // date across DST transitions; setDate() moves by calendar days.
 function localDateKeyAfterDays(days,from=new Date()){
  if(!(from instanceof Date)||Number.isNaN(from.getTime())||!Number.isFinite(Number(days)))return null;
  const date=new Date(from.getFullYear(),from.getMonth(),from.getDate());
  date.setDate(date.getDate()+Math.trunc(Number(days)));
  return localDateKey(date);
 }
 function parseImportedDate(value){
  // Accept an optional trailing time (statement cells often carry one) and
  // 2-digit years (31/12/26 -> 2026-12-31); calendar validity stays strict.
  const text=String(value??'').trim().replace(/[ T]\d{1,2}:\d{2}(?::\d{2})?$/,'');
  if(isValidIsoDate(text))return text;
  let match=text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/);
  if(match){
   const year=match[3].length===2?'20'+match[3]:match[3];
   const iso=`${year}-${match[2].padStart(2,'0')}-${match[1].padStart(2,'0')}`;
   return isValidIsoDate(iso)?iso:null;
  }
  match=text.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
  if(match){
   const iso=`${match[1]}-${match[2].padStart(2,'0')}-${match[3].padStart(2,'0')}`;
   return isValidIsoDate(iso)?iso:null;
  }
  return null;
 }
 return Object.freeze({isValidIsoDate,parseImportedDate,localDateKey,localMonthKey,localDateKeyAfterDays});
});
