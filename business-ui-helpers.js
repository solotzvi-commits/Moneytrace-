/* MONEYTRACE Business Mode UI helpers — pure, stateless rendering/team
   helpers extracted from business-mode.js (behavior-preserving split).
   No access to business state, storage, or the network. */
(function(root,factory){
 'use strict';
 let dates=null;
 if(typeof module==='object'&&module.exports){
  try{dates=require('./date-validation.js');}catch(error){dates=null;}
 }
 const api=factory(root,dates);
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.MTBusinessUi=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(root,datesModule){
 'use strict';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const userContent=s=>'<span data-mt-user-content>'+esc(s)+'</span>';
const datesApi=()=>datesModule||(root&&root.MoneytraceDates)||null;
const localKey=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const today=()=>datesApi()?.localDateKey?.()||localKey(new Date()), month=()=>today().slice(0,7);
const dateAfterDays=(days,from=new Date())=>{const api=datesApi();if(api?.localDateKeyAfterDays)return api.localDateKeyAfterDays(days,from);const d=new Date(from.getFullYear(),from.getMonth(),from.getDate());d.setDate(d.getDate()+Math.trunc(Number(days)||0));return localKey(d)};
function sum(arr,fn){return arr.reduce((n,x)=>n+fn(x),0)}
function stat(label,value,note=''){return `<article class="business-stat"><small>${label}</small><strong>${value}</strong><div class="business-kpi-note">${note}</div></article>`}
function listRows(items,empty,renderer){return items.length?`<div class="business-list">${items.map(renderer).join('')}</div>`:`<div class="business-empty">${empty}</div>`}
function teamDate(value){if(!value)return '—';const date=new Date(value);return Number.isNaN(date.getTime())?'—':date.toLocaleDateString('he-IL')}
function teamRoleLabel(role){return ({owner:'בעלים',admin:'מנהל',accountant:'רואה חשבון',bookkeeper:'מנהל חשבונות',viewer:'צפייה בלבד'})[role]||role||'—'}
// Mirrors the server rules for mt_remove_business_member /
// mt_set_business_member_role; the server remains the authority.
function canManageTeamMember(actorRole,member,actorId){
 if(!member||member.role==='owner'||String(member.userId)===String(actorId||''))return false;
 if(actorRole==='owner')return true;
 return actorRole==='admin'&&member.role!=='admin';
}
function teamMemberRoleOptions(actorRole){
 const roles=[['accountant','רואה חשבון'],['bookkeeper','מנהל חשבונות'],['viewer','צפייה בלבד']];
 return actorRole==='owner'?[['admin','מנהל'],...roles]:roles;
}
function invitationEmailErrorMessage(error){
 if(error?.code==='invitation_rate_limited'){
  const seconds=Math.max(1,Number(error.retryAfterSeconds)||60);
  const wait=seconds<90?'דקה':seconds<3600?Math.ceil(seconds/60)+' דקות':Math.ceil(seconds/3600)+' שעות';
  return 'נשלחו יותר מדי הזמנות. נסה שוב בעוד '+wait+'.';
 }
 return error?.message||'לא ניתן לשלוח את דוא״ל ההזמנה.';
}

 return Object.freeze({esc,userContent,today,month,dateAfterDays,sum,stat,listRows,teamDate,teamRoleLabel,canManageTeamMember,teamMemberRoleOptions,invitationEmailErrorMessage});
});
