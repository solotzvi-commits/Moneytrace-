(()=>{'use strict';
const heShow='הצגת סיסמה',heHide='הסתרת סיסמה';
function translated(text){return window.MoneytraceLanguage?.translate(text)||text}
function setVisible(input,button,visible){
 input.type=visible?'text':'password';
 button.setAttribute('aria-label',translated(visible?heHide:heShow));
 button.setAttribute('aria-pressed',String(visible));
 button.dataset.visible=String(visible);
 const icon=button.querySelector('svg');if(icon)icon.innerHTML=visible?'<path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c5 0 9 4 10 7-.4 1.3-1.4 2.7-2.8 3.8M6.2 6.2C4.4 7.4 3.3 9.2 2 12c1 3 5 7 10 7 1 0 2-.2 2.9-.5"/>':'<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>';
}
function enhance(input){
 if(input.dataset.passwordVisibility==='ready'||input.type!=='password')return;
 input.dataset.passwordVisibility='ready';
 const wrapper=document.createElement('span');wrapper.className='password-field';
 input.parentNode.insertBefore(wrapper,input);wrapper.appendChild(input);
 const button=document.createElement('button');button.type='button';button.className='password-visibility-toggle';button.setAttribute('aria-label',translated(heShow));button.setAttribute('aria-pressed','false');button.setAttribute('aria-controls',input.id||'');
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');button.appendChild(svg);wrapper.appendChild(button);
 setVisible(input,button,false);
 button.addEventListener('click',()=>setVisible(input,button,input.type==='password'));
}
function scan(root){if(root?.matches?.('input[type="password"]'))enhance(root);root?.querySelectorAll?.('input[type="password"]').forEach(enhance)}
scan(document);
if(window.MutationObserver){const observer=new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(node=>{if(node.nodeType===1)scan(node)})));observer.observe(document.documentElement,{childList:true,subtree:true})}
window.addEventListener('mt:language-changed',()=>document.querySelectorAll('.password-visibility-toggle').forEach(button=>{const input=button.parentElement?.querySelector('input');if(input)setVisible(input,button,input.type==='text')}));
window.MoneytracePasswordVisibility={setVisible};
})();
