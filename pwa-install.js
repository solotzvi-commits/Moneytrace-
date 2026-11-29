(()=>{'use strict';
let installPrompt=null;
let installedEvent=false;
const byId=id=>document.getElementById(id);
const isIOS=()=>/iPhone|iPad|iPod/i.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1;
const isInstalled=()=>installedEvent||window.matchMedia?.('(display-mode: standalone)').matches===true||navigator.standalone===true;
function label(value){return window.MoneytraceLanguage?.translate(value)||value}
function render(){
 const installed=isInstalled(),ios=isIOS(),available=!!installPrompt;
 for(const [buttonId,statusId] of [['gateInstallApp','gateInstallStatus'],['profileInstallApp','profileInstallStatus']]){
  const button=byId(buttonId),status=byId(statusId);if(!button||!status)continue;
  button.hidden=installed||(!ios&&!available);
  status.hidden=!installed;
  status.textContent=installed?label('MONEYTRACE הותקן במכשיר הזה.'):'';
 }
}
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;render()});
window.addEventListener('appinstalled',()=>{installedEvent=true;installPrompt=null;render()});
try{window.matchMedia('(display-mode: standalone)').addEventListener('change',render)}catch{}
document.addEventListener('click',async event=>{
 const button=event.target.closest?.('#gateInstallApp,#profileInstallApp');if(!button)return;
 if(isInstalled()){render();return}
 if(isIOS()){const dialog=byId('installHelpDialog');if(dialog&&!dialog.open)dialog.showModal();return}
 const prompt=installPrompt;if(!prompt)return;
 installPrompt=null;render();
 try{await prompt.prompt();await prompt.userChoice}catch{}
 render();
});
document.addEventListener('click',event=>{if(event.target.closest?.('#closeInstallHelp'))byId('installHelpDialog')?.close()});
document.addEventListener('DOMContentLoaded',()=>{render();byId('installHelpDialog')?.addEventListener('click',event=>{if(event.target===event.currentTarget)event.currentTarget.close()})},{once:true});
window.addEventListener('mt:language-changed',render);
render();
})();
