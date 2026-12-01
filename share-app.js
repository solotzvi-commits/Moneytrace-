(()=>{'use strict';
const APP_URL='https://solotzvi-commits.github.io/Moneytrace-/';
const byId=id=>document.getElementById(id);
function label(value){return window.MoneytraceLanguage?.translate(value)||value}
function toast(message){
 if(window.showToast){window.showToast(message);return}
 const el=byId('toast');if(el){el.textContent=message;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2400)}
}
async function copyLink(){
 if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(APP_URL);return true}
 const field=document.createElement('textarea');field.value=APP_URL;field.setAttribute('readonly','');
 field.style.position='fixed';field.style.opacity='0';document.body.appendChild(field);field.select();
 let copied=false;try{copied=document.execCommand('copy')}catch{}field.remove();
 if(!copied&&window.prompt)window.prompt(label('העתק את הקישור הבא:'),APP_URL);
 return copied;
}
document.addEventListener('click',async event=>{
 const button=event.target.closest?.('#gateShareApp,#profileShareApp');if(!button)return;
 byId('profileMenu')?.classList.add('hidden');
 const shareData={title:'MONEYTRACE',text:label('הכסף שלך. בשליטה שלך.'),url:APP_URL};
 if(typeof navigator.share==='function'){
  try{await navigator.share(shareData);return}
  catch(error){if(error?.name==='AbortError')return}
 }
 try{const copied=await copyLink();if(copied)toast(label('קישור MONEYTRACE הועתק.'));else toast(label('לא ניתן לשתף כרגע. אפשר להעתיק את הקישור ידנית.'))}
 catch{toast(label('לא ניתן לשתף כרגע. אפשר להעתיק את הקישור ידנית.'))}
});
})();