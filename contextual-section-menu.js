/* Contextual shortcuts for existing views. The primary and bottom navigation stay unchanged. */
(()=>{'use strict';
const main=document.querySelector('.main');if(!main)return;
const dialog=document.createElement('dialog');dialog.id='contextSectionMenu';dialog.className='context-section-menu';
dialog.setAttribute('aria-labelledby','contextSectionMenuTitle');
dialog.innerHTML='<div class="context-section-menu-head"><h2 id="contextSectionMenuTitle"></h2><button type="button" class="context-section-menu-close" aria-label="סגירה">×</button></div><div class="context-section-menu-body"></div>';
document.body.appendChild(dialog);
const body=dialog.querySelector('.context-section-menu-body'),closeButton=dialog.querySelector('.context-section-menu-close');
let serial=0,currentTrigger=null;
const isHidden=el=>!el||el.hidden||!!el.closest('[hidden],.hidden,[aria-hidden="true"]');
const clean=text=>String(text||'').replace(/\s+/g,' ').trim();
const isUserContent=el=>!!el.closest('[data-mt-user-content],[data-user-content],.merchant,.business-user-data');
function ensureTarget(el){if(el.id)return el.id;el.id=`mtContextTarget${++serial}`;el.tabIndex=-1;return el.id}
function targetForHeading(heading){return heading.closest('.feature-card,.business-section,.business-form,.personal-module,.personal-metric,.personal-welcome,.personal-balance-panel,.panel,.stat-card,article,form,section')||heading}
function addGroup(title,items,onSelect){
 if(!items.length)return;
 const group=document.createElement('section');group.className='context-section-menu-group';
 const heading=document.createElement('h3');heading.textContent=title;group.appendChild(heading);
 const list=document.createElement('div');list.className='context-section-menu-items';
 for(const item of items){
  const button=document.createElement('button');button.type='button';button.className='context-section-menu-item';button.textContent=item.label;
  button.addEventListener('click',()=>{closeMenu();onSelect(item)});list.appendChild(button);
 }
 group.appendChild(list);body.appendChild(group);
}
function headingItems(view){
 const seen=new Set(),items=[];
 for(const h of view.querySelectorAll('h2,h3,h4')){
  if(isHidden(h)||isUserContent(h)||h.closest('.section-intro,.welcome-row,.business-tabs,[role="dialog"]'))continue;
  const label=clean(h.textContent);if(label.length<2||seen.has(label))continue;
  const target=targetForHeading(h);if(isHidden(target))continue;
  seen.add(label);items.push({label,targetId:ensureTarget(target)});
 }
 return items;
}
function businessItems(view){
 return [...view.querySelectorAll('.business-tabs [data-biz-view]')].filter(b=>!isHidden(b)).map(b=>({label:clean(b.textContent),button:b})).filter(x=>x.label);
}
function toolItems(view){
 const items=[],seen=new Set();
 for(const el of view.querySelectorAll('button[id],form[id],input[type="file"][id],[data-biz-view]')){
  if(isHidden(el)||isUserContent(el)||el.closest('.context-section-menu,.business-tabs,[role="dialog"]'))continue;
  if(el.matches('[data-biz-view]')&&!el.closest('.business-dashboard-quick-actions'))continue;
  let label='';
  if(el.tagName==='FORM')label=clean(el.querySelector('h3,h4,legend')?.textContent)||clean(el.getAttribute('aria-label'));
  else if(el.type==='file')label=clean(el.closest('label')?.textContent)||clean(el.getAttribute('aria-label'));
  else label=clean(el.getAttribute('aria-label')||el.title||el.textContent);
  if(label.length<2||seen.has(label))continue;
  const target=el.tagName==='FORM'?el:(el.type==='file'?el.closest('label')||el:el);
  seen.add(label);items.push({label,targetId:ensureTarget(target)});
 }
 return items;
}
function openMenu(trigger){
 const view=trigger.closest('.view');if(!view)return;
 currentTrigger=trigger;body.replaceChildren();
 const title=document.getElementById('pageTitle')?.textContent||view.querySelector('h1,h2')?.textContent||'';
 dialog.querySelector('#contextSectionMenuTitle').textContent=title;
 const tabs=businessItems(view);
 addGroup('מודולים עסקיים',tabs,item=>item.button.click());
 const sections=headingItems(view);
 addGroup('מקטעים בעמוד',sections,item=>{
  const target=document.getElementById(item.targetId);if(!target)return;
  target.scrollIntoView({behavior:'smooth',block:'start'});target.focus({preventScroll:true});
 });
 const tools=toolItems(view);
 addGroup('כלים במקטע',tools,item=>{
  const target=document.getElementById(item.targetId);if(!target)return;
  target.scrollIntoView({behavior:'smooth',block:'center'});
  if(target.matches('form'))target.querySelector('input:not([type="hidden"]),select,textarea,button')?.focus({preventScroll:true});
  else target.focus({preventScroll:true});
 });
 if(!body.children.length){const empty=document.createElement('p');empty.className='context-section-menu-empty';empty.textContent='אין מקטעים או כלים נוספים בעמוד הזה.';body.appendChild(empty)}
 trigger.setAttribute('aria-expanded','true');
 if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
 closeButton.focus();
}
function closeMenu(){if(dialog.open&&typeof dialog.close==='function')dialog.close();else dialog.removeAttribute('open');if(currentTrigger){currentTrigger.setAttribute('aria-expanded','false');currentTrigger.focus?.({preventScroll:true})}currentTrigger=null}
function attach(view){
 if(!view.matches('.view')||view.querySelector(':scope > .context-section-menu-trigger'))return;
 const button=document.createElement('button');button.type='button';button.className='context-section-menu-trigger';button.setAttribute('aria-label','פתיחת תפריט מקטע');button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls',dialog.id);button.setAttribute('aria-expanded','false');button.title='תפריט מקטע';
 const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');icon.setAttribute('focusable','false');
 for(const y of [5,12,19]){const line=document.createElementNS('http://www.w3.org/2000/svg','path');line.setAttribute('d',`M4 ${y}h16`);icon.appendChild(line)}
 button.appendChild(icon);button.addEventListener('click',()=>openMenu(button));
 const intro=view.querySelector(':scope > .section-intro,:scope > .welcome-row');
 if(intro)intro.appendChild(button);else view.insertBefore(button,view.firstChild);
}
function scan(root=main){if(root.matches?.('.view'))attach(root);root.querySelectorAll?.('.view').forEach(attach)}
closeButton.addEventListener('click',closeMenu);
dialog.addEventListener('close',()=>{if(currentTrigger)currentTrigger.setAttribute('aria-expanded','false');currentTrigger=null});
dialog.addEventListener('click',event=>{if(event.target===dialog)closeMenu()});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&dialog.open)closeMenu()});
new MutationObserver(records=>{for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1)scan(node)}).observe(main,{childList:true,subtree:true});
scan();
})();

