(()=>{'use strict';
const byId=id=>document.getElementById(id);
function currentChecks(){
 let idle=15;
 try{idle=Number(localStorage.getItem('moneytrace_idle_lock_minutes_v1')||15)}catch{}
 const secure=window.isSecureContext===true;
 const auth=!!window.mtSupabase;
 const sw='serviceWorker' in navigator;
 return [
  ['חיבור HTTPS',secure,secure?'החיבור מאובטח (Secure Context)':'הדף אינו נטען בהקשר מאובטח'],
  ['שירות התחברות',auth,auth?'Supabase נטען; יש לוודא RLS בצד השרת':'Supabase לא נטען'],
  ['נעילה אוטומטית',idle>0,idle>0?'נעילה לאחר '+idle+' דקות':'הנעילה כבויה'],
  ['עדכוני אפליקציה',sw,sw?'Service Worker נתמך בדפדפן':'אין תמיכה ב-Service Worker']
 ];
}
function run(){
 const results=byId('mtSecurityResults');
 const status=byId('mtSecurityStatus');
 const button=byId('mtSecurityRefresh');
 if(!results)return;
 if(button){button.disabled=true;button.textContent='בודק…'}
 results.replaceChildren();
 currentChecks().forEach(([name,ok,detail])=>{
  const p=document.createElement('p'),b=document.createElement('b'),small=document.createElement('small');
  b.textContent=(ok?'✓ ':'⚠ ')+name;small.textContent=detail;
  p.append(b,document.createElement('br'),small);results.appendChild(p);
 });
 if(status)status.textContent='נבדק לאחרונה: '+new Date().toLocaleString('he-IL');
 if(button){button.disabled=false;button.textContent='בדיקה מחדש'}
}
function bindButton(){
 const button=byId('mtSecurityRefresh');
 if(!button)return;
 // Assigning onclick makes binding idempotent even if Settings is opened repeatedly.
 button.onclick=event=>{event.preventDefault();run()};
}
function passkeyMessage(error){
 const code=error?.code||error?.error_code;
 if(code==='passkey_disabled')return 'מפתחות גישה עדיין לא הופעלו בשירות. אפשר להמשיך להתחבר עם אימייל וסיסמה או Google.';
 if(error?.name==='NotAllowedError')return 'האימות בוטל או שלא הושלם. אפשר לנסות שוב.';
 return 'לא ניתן להשלים את פעולת מפתח הגישה כרגע. אפשר להמשיך להתחבר עם אימייל או Google.';
}
async function refreshPasskeys(){
 const list=byId('mtPasskeyList'),status=byId('mtPasskeyStatus'),toggle=byId('mtPasskeyToggle');
 if(!list||!status||!toggle)return;
 const client=window.mtSupabase,user=window.mtUser,api=window.MoneytracePasskeys;
 list.replaceChildren();
 if(!client||!user){toggle.disabled=true;status.textContent='יש להתחבר לחשבון MONEYTRACE כדי להגדיר מפתח גישה.';return}
 toggle.disabled=true;toggle.checked=false;
 status.textContent='בודק מפתחות גישה בחשבון…';
 try{
  const keys=await api.list(client,user.id);
  if(window.mtUser?.id!==user.id)return;
  if(!keys.length&&api.isUnlockRequired(user.id))api.setUnlockRequired(user.id,false);
  const enabledHere=api.isUnlockRequired(user.id);
  toggle.checked=enabledHere;
  const platformAvailable=await api.platformAuthenticatorAvailable();
  toggle.disabled=!platformAvailable&&!enabledHere;
  status.textContent=keys.length?'קיים מפתח גישה בחשבון. ההגדרה הזו דורשת אימות במפתח גישה בפתיחת MONEYTRACE במכשיר הזה.':'לא הוגדר עדיין מפתח גישה.';
  if(!platformAvailable)status.textContent='הדפדפן או המכשיר אינם מציעים אימות ביומטרי או נעילת מסך למפתחות גישה.';
  for(const key of keys){
   const row=document.createElement('div');row.className='settings-actions';row.style.alignItems='center';
   const label=document.createElement('span');label.textContent=key.friendly_name||'מפתח גישה';
   const remove=document.createElement('button');remove.type='button';remove.className='secondary';remove.dataset.passkeyRemove=key.id;remove.textContent='כיבוי מפתח הגישה';
   row.append(label,remove);list.appendChild(row);
  }
 }catch(error){status.textContent=passkeyMessage(error);toggle.disabled=true}
 window.MoneytraceLanguage?.apply();
}
function bindPasskeys(){
 const toggle=byId('mtPasskeyToggle'),list=byId('mtPasskeyList');
 if(toggle)toggle.onchange=async()=>{
  const client=window.mtSupabase,user=window.mtUser,api=window.MoneytracePasskeys,status=byId('mtPasskeyStatus');
  if(!client||!user||!api){if(status)status.textContent='יש להתחבר לחשבון MONEYTRACE לפני הפעלת מפתח גישה.';toggle.checked=false;return}
  const wanted=toggle.checked;toggle.disabled=true;
  try{
   if(wanted){
    if(status)status.textContent='אשר את הבקשה בחלון האבטחה של המכשיר…';
    const keys=await api.list(client,user.id);
    if(!keys.length){await api.register(client,user.id);if(status)status.textContent='מפתח הגישה נוסף לחשבונך.'}
    if(!api.setUnlockRequired(user.id,true))throw new Error('Could not save unlock preference');
   }else{
    if(!api.setUnlockRequired(user.id,false))throw new Error('Could not save unlock preference');
    if(status)status.textContent='נעילת מפתח הגישה במכשיר הזה כובתה. המפתח נשאר רשום בחשבון.';
   }
  }catch(error){toggle.checked=!wanted;if(status)status.textContent=passkeyMessage(error);window.MoneytraceLanguage?.apply()}
  finally{await refreshPasskeys()}
 };
 if(list)list.onclick=async event=>{
  const button=event.target.closest('[data-passkey-remove]');if(!button)return;
  const client=window.mtSupabase,user=window.mtUser,api=window.MoneytracePasskeys;
  const prompt=window.MoneytraceLanguage?.getLanguage()==='en'?'Remove this passkey from your MONEYTRACE account? Devices that sync this passkey will no longer use it to sign in.':'להסיר את מפתח הגישה מחשבון MONEYTRACE? מכשירים שמסנכרנים את המפתח לא יוכלו עוד להתחבר באמצעותו.';
  if(!window.confirm(prompt))return;
  button.disabled=true;
  try{await api.remove(client,user?.id,button.dataset.passkeyRemove);const status=byId('mtPasskeyStatus');if(status)status.textContent='מפתח הגישה הוסר מהחשבון.';await refreshPasskeys()}
  catch(error){const status=byId('mtPasskeyStatus');if(status)status.textContent=passkeyMessage(error);window.MoneytraceLanguage?.apply()}
 };
}
function add(){
 const card=document.querySelector('#settingsOverlay .settings-card');
 if(!card)return;
 let section=byId('mtSecurityPanel');
 if(!section){
  section=document.createElement('section');section.id='mtSecurityPanel';
  section.style.cssText='border-top:1px solid var(--line,#334155);margin-top:18px;padding-top:16px';
  section.innerHTML='<h3>מרכז אבטחה</h3><div id="mtSecurityResults" aria-live="polite"></div><p><small>הבדיקה מציגה מצב דפדפן בלבד. היא אינה סריקת חדירה ואינה מוכיחה שהמערכת חסינה מפריצות. יש לבצע בדיקות RLS ושרת לפני השקה.</small></p><p id="mtSecurityStatus" role="status" aria-live="polite"></p><button type="button" class="secondary" id="mtSecurityRefresh">בדיקה מחדש</button><div class="mt-passkey-panel" style="border-top:1px solid var(--line,#334155);margin-top:18px;padding-top:16px"><h3>התחברות ביומטרית ומפתחות גישה</h3><p><small>מפתח גישה מאומת על ידי Supabase Auth והדפדפן. המכשיר עשוי להשתמש ב-Face ID, בטביעת אצבע או בנעילת המסך. MONEYTRACE אינה מקבלת או שומרת נתוני פנים או טביעות אצבע.</small></p><label style="display:flex;align-items:center;gap:9px"><input id="mtPasskeyToggle" type="checkbox"><span>דרישת מפתח גישה לפתיחת MONEYTRACE במכשיר הזה</span></label><p id="mtPasskeyStatus" role="status" aria-live="polite"></p><div id="mtPasskeyList"></div></div>';
  card.appendChild(section);window.MoneytraceLanguage?.apply();
 }
 bindButton();bindPasskeys();run();refreshPasskeys();
}
// Capture phase ensures the settings action is observed even if another handler stops bubbling.
document.addEventListener('click',event=>{
 const target=event.target;
 if(target&&typeof target.closest==='function'&&target.closest('[data-profile-action="settings"]'))setTimeout(add,0);
 if(target&&typeof target.closest==='function'&&target.closest('#mtSecurityRefresh')){event.preventDefault();run()}
},true);
document.addEventListener('DOMContentLoaded',add);
window.addEventListener('mt:user-ready',add);
window.addEventListener('pageshow',add);
window.addEventListener('mt:language-changed',()=>window.MoneytraceLanguage?.apply());
add();
})();
