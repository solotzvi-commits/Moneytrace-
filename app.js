let KEY=null;
function newTransactionId(){return 'mt_'+(window.mtUser?.id||'account')+'_'+(crypto.randomUUID?crypto.randomUUID():Date.now()+'_'+Math.random().toString(36).slice(2))}
const colors=['#55d6a5','#8ba7ff','#f1b86b','#c19bff','#f17e86','#59c6d6','#a6c66b','#df9dca'];
// Financial data is never loaded into an unauthenticated browser session.
// The signed-in account's cloud/local cache is initialized only after auth succeeds.
let transactions=[];let isDemo=false;
function save(){
 if(!requireAuthenticatedAccess())return false;
 localStorage.setItem(KEY,JSON.stringify(transactions));window.mtLocalTransactionsChangedAt=Date.now();isDemo=false;$('#dataMode').textContent='הנתונים שלך';
 if(window.mtPersonalTransactionSync){window.mtPersonalTransactionSync.captureChanges(transactions);syncAll().catch(()=>showToast('נשמר במכשיר; הסנכרון ממתין לחיבור'))}
 return true;
}
const $=s=>document.querySelector(s);const money=n=>(window.moneyTraceFormatCurrency?window.moneyTraceFormatCurrency(n):'₪'+Number(n||0).toLocaleString('he-IL',{minimumFractionDigits:2,maximumFractionDigits:2}));
const cats=['אוכל','תחבורה','בילויים','מנויים','קניות','חשבונות','בריאות','דיור','משכורת','אחר'];
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function localMonthKey(d=new Date()){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')}
function currentMonth(t){return String(t.date||'').slice(0,7)===localMonthKey()}
function totals(){const month=transactions.filter(currentMonth);const income=month.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0);const expenses=month.filter(t=>t.type!=='income').reduce((s,t)=>s+t.amount,0);return{income,expenses,balance:income-expenses,count:month.length}}
function recurring(){const groups={};transactions.filter(t=>t.type==='expense').forEach(t=>{const key=String(t.description||'').toLowerCase().trim();(groups[key]??=[]).push(t)});const subscriptionWords=/netflix|spotify|disney|youtube|apple|icloud|google one|prime|amazon prime|chatgpt|openai|מנוי|סלקום tv|יס פלוס|פרטנר tv|הוט/iu;return Object.entries(groups).map(([name,items])=>{const sorted=items.slice().sort((a,b)=>String(a.date).localeCompare(String(b.date)));const amounts=items.map(x=>Number(x.amount)||0);const avg=amounts.reduce((a,b)=>a+b,0)/Math.max(amounts.length,1);const spread=(Math.max(...amounts)-Math.min(...amounts))/Math.max(avg,1);const dates=sorted.map(x=>new Date(x.date+'T12:00:00').getTime()).filter(Number.isFinite).sort((a,b)=>a-b);let cadence=false;if(dates.length>=2){const gaps=[];for(let i=1;i<dates.length;i++)gaps.push((dates[i]-dates[i-1])/86400000);cadence=gaps.some(g=>g>=25&&g<=35)||gaps.some(g=>g>=6&&g<=8)}const monthly=cadence&&spread<.18&&items.length>=2;const marked=items.some(x=>/מנויים|מנוי|subscriptions?/i.test(String(x.category||'')));const known=subscriptionWords.test(name);return{name,items,avg,monthly,possible:monthly||marked||known}}).filter(g=>g.possible).sort((a,b)=>b.avg-a.avg)}
function render(){const t=totals(),subs=recurring();$('#balance').textContent=money(t.balance);$('#income').textContent=money(t.income);$('#expenses').textContent=money(t.expenses);$('#expenseCount').textContent=t.count+' תנועות החודש';const subTotal=subs.reduce((s,x)=>s+x.avg,0);$('#subscriptionTotal').textContent=money(subTotal);$('#subscriptionCount').textContent=subs.length+' חיובים חוזרים אפשריים';$('#donutTotal').textContent=money(t.expenses);$('#subMonthly').textContent=money(subTotal);$('#subYearly').textContent=money(subTotal*12);
 const by={};transactions.filter(x=>currentMonth(x)&&x.type==='expense').forEach(x=>by[x.category]=(by[x.category]||0)+x.amount);const entries=Object.entries(by).sort((a,b)=>b[1]-a[1]);let cursor=0;const total=entries.reduce((s,x)=>s+x[1],0);const stops=entries.map(([k,v],i)=>{const start=cursor;cursor+=total?v/total*100:0;return `${colors[cats.indexOf(k)%colors.length]} ${start}% ${cursor}%`}).join(', ');$('#donut').style.background=entries.length?`conic-gradient(${stops})`:'conic-gradient(#26354a 0 100%)';$('#categoryLegend').innerHTML=entries.length?entries.map(([k,v])=>`<div class="legend-item"><span class="legend-name"><i class="legend-dot" style="background:${colors[cats.indexOf(k)%colors.length]}"></i><span data-mt-user-content>${esc(k)}</span></span><b>${money(v)}</b></div>`).join(''):'<span class="muted">אין עדיין הוצאות החודש</span>';
 const insight=entries[0];$('#topInsight').innerHTML=insight?`<b><span data-mt-user-content>${esc(insight[0])}</span> היא הקטגוריה המובילה שלך</b><p>הוצאת ${money(insight[1])} בקטגוריה הזו החודש. בדוק אם יש הוצאה אחת שאפשר לצמצם.</p>`:'<b>מתחילים בקטן</b><p>הוסף או ייבא תנועות כדי לקבל תובנות אישיות.</p>';
 $('#recentRows').innerHTML=transactions.slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5).map(rowHtml).join('')||'<tr><td colspan="4">אין תנועות עדיין</td></tr>';
 $('#transactionRows').innerHTML=filtered().map(x=>rowHtml(x,true)).join('');$('#emptyTransactions').classList.toggle('hidden',filtered().length>0);
 const catsUsed=[...new Set(transactions.map(x=>x.category))];$('#categoryFilter').innerHTML='<option value="all">כל הקטגוריות</option>'+catsUsed.map(c=>`<option data-mt-user-content value="${esc(c)}">${esc(c)}</option>`).join('');
 $('#subscriptionList').innerHTML=subs.map(s=>`<div class="subscription-item"><div class="subscription-left"><div class="subscription-logo">↻</div><div><b data-mt-user-content>${esc(s.name)}</b><small>${s.monthly?s.items.length+' חיובים · זוהה לפי דפוס חוזר':s.items.length+' חיוב'+(s.items.length===1?'':'ים')+' · מנוי אפשרי, ממתין לאימות'}</small></div></div><div class="subscription-price">${money(s.avg)}<small>לחודש בקירוב</small></div></div>`).join('');$('#emptySubs').classList.toggle('hidden',subs.length>0);
 const insights=[];if(entries.length){insights.push({icon:'◉',title:'הקטגוריה היקרה ביותר',body:`<span data-mt-user-content>${esc(entries[0][0])}</span> מובילה את ההוצאות החודשיות שלך.`,value:money(entries[0][1])})}if(subs.length){insights.push({icon:'⟳',title:'תשלומים חוזרים',body:`זוהו ${subs.length} חיובים חוזרים. בדוק אם כל השירותים עדיין נחוצים.`,value:money(subTotal)+' / חודש'})}const count=transactions.filter(currentMonth).length;insights.push({icon:'▤',title:'מעקב טוב יותר',body:count<10?'כדאי לייבא עוד תנועות כדי לזהות דפוסים אמינים.':'יש מספיק תנועות ראשוניות לניתוח בסיסי.',value:count+' תנועות החודש'});$('#insightGrid').innerHTML=insights.map(i=>`<div class="insight-card"><span class="i-icon">${i.icon}</span><h3>${i.title}</h3><p>${i.body}</p><strong>${i.value}</strong></div>`).join('');$('#dataMode').textContent=isDemo?'נתוני הדגמה':'הנתונים שלך';}
window.renderMoneytrace=render;
function rowHtml(x,withDelete=false){const isIncome=x.type==='income';return `<tr><td><div class="merchant"><span class="merchant-icon">${isIncome?'↙':'↗'}</span><span data-mt-user-content>${esc(x.description)}</span></div></td><td><span class="category-tag" data-mt-user-content>${esc(x.category)}</span></td><td data-mt-user-content>${esc(x.date)}</td>${withDelete?`<td>${isIncome?'הכנסה':'הוצאה'}</td>`:''}<td class="${isIncome?'amount-income':'amount-expense'}">${isIncome?'+':'−'}${money(x.amount)}</td>${withDelete?`<td><button class="text-button delete-row" data-id="${esc(x.id)}">מחיקה</button></td>`:''}</tr>`}
function filtered(){const q=($('#searchTransactions')?.value||'').toLowerCase(),type=$('#typeFilter')?.value||'all',cat=$('#categoryFilter')?.value||'all';return transactions.filter(x=>(!q||x.description.toLowerCase().includes(q))&&(type==='all'||x.type===type)&&(cat==='all'||x.category===cat)).sort((a,b)=>b.date.localeCompare(a.date))}
function showToast(s){const el=$('#toast');el.textContent=s;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),2400)}
function hasAuthenticatedCloudSession(){return Boolean(window.mtUser?.id&&window.mtCloudSyncEnabled)}
function requireAuthenticatedAccess(){if(hasAuthenticatedCloudSession())return true;showToast('יש להתחבר לחשבון כדי להשתמש בנתונים פיננסיים.');return false}
function go(view){if(!requireAuthenticatedAccess())return;document.querySelectorAll('.view').forEach(x=>x.classList.toggle('active',x.id==='view-'+view));document.querySelectorAll('[data-view]').forEach(x=>x.classList.toggle('active',x.dataset.view===view));const names={overview:'בית',trail:'השביל',transactions:'יומן המשלחת',subscriptions:'מחנות קבועים',insights:'מזג אוויר פיננסי',savings:'הפסגה · חיסכון',budgets:'תקציבים',connect:'חיבור חשבון',business:'מחנה בסיס · עסק'};$('#pageTitle').textContent=names[view]||'MONEYTRACE';render();if(view==='business'&&window.renderBusinessMode)window.renderBusinessMode()}
document.querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.view)));document.querySelectorAll('[data-go]').forEach(b=>b.addEventListener('click',()=>go(b.dataset.go)));
function openModal(){if(!requireAuthenticatedAccess())return;const f=$('#transactionForm');f.date.value=window.MoneytraceDates.localDateKey();$('#modal').classList.remove('hidden')}function closeModal(){$('#modal').classList.add('hidden')}
$('#quickAdd').onclick=openModal;$('#addTransaction').onclick=openModal;$('#closeModal').onclick=closeModal;$('#modal').addEventListener('click',e=>{if(e.target.id==='modal')closeModal()});$('#transactionForm').addEventListener('submit',e=>{e.preventDefault();if(!requireAuthenticatedAccess())return;const f=e.target,description=f.description.value.trim(),amount=Number(f.amount.value),type=f.type.value,category=f.category.value,date=f.date.value;const validDate=window.MoneytraceDates.isValidIsoDate(date);if(!description||description.length>120||!Number.isFinite(amount)||amount<=0||amount>100000000||!['income','expense'].includes(type)||!cats.includes(category)||!validDate){showToast('בדוק את פרטי התנועה: תיאור עד 120 תווים וסכום תקין.');return}const duplicate=transactions.find(t=>String(t.description||'').trim().toLocaleLowerCase('he-IL')===description.toLocaleLowerCase('he-IL')&&Number(t.amount)===amount&&t.type===type&&t.date===date);if(duplicate&&!confirm('נמצאה תנועה דומה באותו תאריך ובאותו סכום. להוסיף בכל זאת?'))return;transactions.push({id:newTransactionId(),description,amount,type,category,date});save();document.dispatchEvent(new CustomEvent('mt:transaction-saved'));render();closeModal();f.reset();showToast('התנועה נשמרה בהצלחה')});
document.addEventListener('click',e=>{const b=e.target.closest('.delete-row');if(b){const id=b.dataset.id;transactions=transactions.filter(x=>String(x.id)!==id);save();render();showToast('התנועה נמחקה')}});
['searchTransactions','typeFilter','categoryFilter'].forEach(id=>$('#'+id).addEventListener('input',()=>{$('#transactionRows').innerHTML=filtered().map(x=>rowHtml(x,true)).join('');$('#emptyTransactions').classList.toggle('hidden',filtered().length>0)}));
$('#savingAmount').addEventListener('input',calcSaving);$('#savingPercent').addEventListener('input',calcSaving);function calcSaving(){const a=Number($('#savingAmount').value)||0,p=Number($('#savingPercent').value)||0;$('#savingPercentLabel').textContent=p+'%';$('#savingResult').textContent=money(a*p/100*12)}
$('#csvInput').addEventListener('change',async e=>{if(!requireAuthenticatedAccess()){e.target.value='';return}const file=e.target.files[0];if(!file)return;try{const result=window.MoneytraceStatementImport.parseCsvStatement(await file.arrayBuffer(),{existingTransactions:transactions,categories:cats,createId:newTransactionId});const rows=result.transactions;rows.skipped=result.skipped;rows.invalidDateCount=result.invalidDateCount;if(!rows.length)throw Error(rows.invalidDateCount?`לא יובאו תנועות: נמצאו ${rows.invalidDateCount} תאריכים לא תקינים.`:'לא נמצאו שורות תקינות');showImportReview(rows,'CSV',rows.invalidDateCount||0)}catch(err){showToast(err.message||'שגיאה בקריאת הקובץ')}e.target.value=''});$('#connectCsv').onclick=()=>{if(requireAuthenticatedAccess())$('#csvInput').click()};

function parseCSV(text){const result=window.MoneytraceStatementImport.parseCsvStatement(text,{existingTransactions:transactions,categories:cats,createId:newTransactionId});const rows=result.transactions;rows.skipped=result.skipped;rows.invalidDateCount=result.invalidDateCount;return rows}

function showImportReview(rows,source,invalidDateCount){
 if(!requireAuthenticatedAccess())return;
 const english=window.MoneytraceLanguage?.getLanguage()==='en';
 const api=window.MoneytraceImportReview;
 if(!api||!Array.isArray(rows)||!rows.length)throw new Error(english?'No valid transactions were found.':'לא נמצאו תנועות תקינות.');
 const review=api.createReview(rows,transactions);
 const dialog=$('#importReviewDialog'),list=$('#importReviewItems'),summary=$('#importReviewSummary');
 const apply=$('#importReviewApply'),cancel=$('#importReviewCancel');
 if(!dialog||!list||!summary||!apply||!cancel)throw new Error('Import review interface is unavailable.');
 list.replaceChildren();
 const selected=[];
 const selectedCountText=count=>english?('Import selected ('+count+')'):('ייבוא תנועות מסומנות ('+count+')');
 const updateButton=()=>{const count=selected.filter(item=>item.checked).length;apply.textContent=selectedCountText(count);apply.disabled=count===0;};
 const duplicateText=review.duplicateCount===1?(english?'1 possible duplicate':'חשד אחד לכפילות'):(english?(review.duplicateCount+' possible duplicates'):(review.duplicateCount+' חשדות לכפילות'));
 const newText=english?(review.newCount+' new'):(review.newCount+' חדשות');
 const skipped=rows.skipped||{};const skippedParts=[];if(invalidDateCount)skippedParts.push(english?invalidDateCount+' invalid dates':invalidDateCount+' תאריכים לא תקינים');if(skipped.invalidAmount)skippedParts.push(english?skipped.invalidAmount+' invalid amounts':skipped.invalidAmount+' סכומים לא תקינים');if(skipped.footer)skippedParts.push(english?skipped.footer+' total/footer rows':skipped.footer+' שורות סיכום');
 summary.textContent=(english?'Found ':'נמצאו ')+review.totalCount+(english?' transactions: ':' תנועות: ')+newText+', '+duplicateText+'. '+(english?'Possible duplicates are unchecked by default.':'תנועות החשודות ככפולות אינן מסומנות כברירת מחדל.')+(skippedParts.length?(english?' Skipped: ':' דולגו: ')+skippedParts.join(', ')+'.':'');
 $('#importReviewTitle').textContent=english?('Review '+source+' import'):'בדיקת ייבוא '+source;
 review.items.forEach(item=>{
  const row=document.createElement('div');row.className='import-review-row'+(item.isDuplicate?' is-duplicate':'');
  const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.checked=item.selected;
  checkbox.setAttribute('aria-label',english?'Import this transaction':'ייבוא תנועה זו');
  const label=document.createElement('label'),description=document.createElement('span'),meta=document.createElement('span');
  description.className='import-review-description';description.textContent=String(item.transaction.description||'');
  meta.className='import-review-meta';
  meta.textContent=[item.transaction.date,money(item.transaction.amount),item.transaction.type==='income'?(english?'Income':'הכנסה'):(english?'Expense':'הוצאה')].join(' · ');
  label.append(description,meta);
  if(item.isDuplicate){
   const match=document.createElement('span');match.className='import-review-match';
   if(item.matchType==='existing'){
    const matched=item.matchedTransaction||{};
    match.textContent=english?('Possible match in your transactions: '+String(matched.description||'')+' · '+String(matched.date||'')):('חשד לכפילות מול תנועה קיימת: '+String(matched.description||'')+' · '+String(matched.date||''));
   }else match.textContent=english?'Possible duplicate of another row in this file.':'חשד לכפילות מול שורה אחרת בקובץ.';
   label.append(match);
  }
  checkbox.id='import-review-'+item.index+'-'+selected.length;label.htmlFor=checkbox.id;checkbox.addEventListener('change',updateButton);row.append(checkbox,label);list.append(row);selected.push(checkbox);
 });
 cancel.textContent=english?'Cancel':'ביטול';updateButton();
 if(dialog.open)dialog.close();dialog.showModal();
 cancel.onclick=()=>dialog.close();
 apply.onclick=()=>{
  const chosen=review.items.filter((item,index)=>selected[index].checked).map(item=>item.transaction);
  if(!chosen.length)return;
  transactions.push(...chosen);save();render();dialog.close();
  showToast(english?('Imported '+chosen.length+' transactions from '+source+'.'):('יובאו '+chosen.length+' תנועות מקובץ '+source));
 };
}

function parseDate(s){return window.MoneytraceDates.parseImportedDate(s)}
function guessCategory(s){return window.MoneytraceStatementImport.guessCategory(s,{existingTransactions:transactions,categories:cats})}

/* PDF statement import: text is extracted locally in the browser, not uploaded. */
$('#pdfInput')?.addEventListener('change',async e=>{
 if(!requireAuthenticatedAccess()){e.target.value='';return}
 const file=e.target.files[0];if(!file)return;
 try{
  if(!window.pdfjsLib){if(!window.mtLoadPdf)throw new Error('רכיב קריאת PDF אינו זמין.');await window.mtLoadPdf();}
  const pdf=await pdfjsLib.getDocument({data:new Uint8Array(await file.arrayBuffer())}).promise;const items=[];
  for(let p=1;p<=pdf.numPages;p++){
   const page=await pdf.getPage(p),content=await page.getTextContent();
   content.items.filter(x=>x.str&&x.str.trim()).forEach(x=>items.push({str:x.str.trim(),x:x.transform[4],y:x.transform[5],width:x.width||0,page:p}));
  }
  const result=window.MoneytraceStatementImport.parsePdfItems(items,{existingTransactions:transactions,categories:cats,createId:newTransactionId});
  const parsed=result.transactions;parsed.skipped=result.skipped;parsed.invalidDateCount=result.invalidDateCount;
  if(!parsed.length)throw new Error('לא זוהו תנועות בקובץ. ייתכן שזה PDF סרוק או פורמט שונה. אפשר לנסות CSV.');
  showImportReview(parsed,'PDF',parsed.invalidDateCount||0);
 }catch(err){showToast(err.message||'לא ניתן לקרוא את קובץ ה-PDF')}finally{e.target.value=''}
});
function parseBankPdfLines(lines){const result=window.MoneytraceStatementImport.parsePdfLines(lines,{existingTransactions:transactions,categories:cats,createId:newTransactionId});const rows=result.transactions;rows.skipped=result.skipped;rows.invalidDateCount=result.invalidDateCount;return rows}

$('#downloadCsv').onclick=()=>{const rows=[['תיאור','קטגוריה','תאריך','סוג','סכום'],...transactions.map(t=>[t.description,t.category,t.date,t.type,t.amount])];const csv=window.MoneytraceCsv.encode(rows);const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='moneytrace-transactions.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)};
$('#providerInfo').onclick=()=>showToast('שלב הבא: בדיקת ספק Open Banking מורשה והסכם אינטגרציה');
$('#todayLabel').textContent=new Intl.DateTimeFormat('he-IL',{weekday:'long',day:'numeric',month:'long'}).format(new Date());
if('serviceWorker'in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('./sw.js').catch(()=>{});
render();calcSaving();


// Versioned local backup/restore. Validation and preview finish before any write.
$('#backupJson').addEventListener('click',()=>{
 if(!requireAuthenticatedAccess())return;
 const payload=window.MoneytraceBackup.create(localStorage,window.mtUser?.id||'local');
 const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download='moneytrace-backup-'+window.MoneytraceDates.localDateKey()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);showToast('קובץ הגיבוי הורד למכשיר');
});
$('#backupInput').addEventListener('change',async e=>{
 if(!requireAuthenticatedAccess()){e.target.value='';return}
 const file=e.target.files[0];if(!file)return;
 try{
  const english=window.MoneytraceLanguage?.getLanguage()==='en';
  if(file.size>10*1024*1024)throw new Error(english?'Backup file is too large (10 MB maximum).':'קובץ הגיבוי גדול מדי (מקסימום 10MB).');
  const parsed=window.MoneytraceBackup.parse(await file.text(),window.mtUser?.id||'local');
  const preview=window.MoneytraceBackup.preview(parsed,localStorage),counts=preview.counts;
  const sections=[];
  if(counts.personalTransactions)sections.push(english?`${counts.personalTransactions} personal transactions`:`${counts.personalTransactions} תנועות אישיות`);
  if(counts.settings)sections.push(english?`${counts.settings} financial and app settings`:`${counts.settings} הגדרות פיננסיות ואפליקציה`);
  if(counts.businessRecords)sections.push(english?`${counts.businessRecords} Business Mode sections`:`${counts.businessRecords} חלקי סביבת עסק`);
  if(counts.other)sections.push(english?`${counts.other} other items`:`${counts.other} פריטים נוספים`);
  const overwrite=preview.overwrites.length?(english?`\n\nExisting on-device values in these sections will be replaced only if you confirm (${preview.overwrites.length} items).`:`\n\nהנתונים הקיימים במכשיר במקטעים אלה יוחלפו רק לאחר אישורך (${preview.overwrites.length} פריטים).`):(english?'\n\nNo existing on-device values were found in the included sections.':'\n\nלא נמצאו פריטים קיימים במכשיר במקטעים שבקובץ.');
  const previewText=english?`Backup preview (${parsed.sourceFormat}, version ${parsed.sourceVersion??'unspecified'}):\n${sections.join('\n')||'No data sections found.'}${overwrite}\n\nContinue with restore?`:`תצוגה מקדימה של הגיבוי (${parsed.sourceFormat}, גרסה ${parsed.sourceVersion??'לא צוינה'}):\n${sections.join('\n')||'לא נמצאו נתונים לשחזור.'}${overwrite}\n\nלהמשיך בשחזור?`;
  if(!confirm(previewText))return;
  const restoredTransactions=parsed.storage[`moneytrace_transactions_v1_user_${window.mtUser?.id||'local'}`]??parsed.storage.moneytrace_transactions_v1;
  window.MoneytraceBackup.apply(parsed,localStorage);
  if(restoredTransactions!==undefined){transactions=window.MoneytraceBackup.validateTransactions(restoredTransactions);save();render()}
  window.dispatchEvent(new CustomEvent('mt:financial-settings-loaded',{detail:{userId:window.mtUser?.id||null}}));
  window.dispatchEvent(new CustomEvent('mt:backup-restored'));
  showToast(english?'Backup restored. Business data was restored locally and will use the existing cloud conflict checks.':'הגיבוי שוחזר. נתוני העסק שוחזרו מקומית וייבדקו מול מנגנון מניעת ההתנגשויות הקיים בענן.');
 }catch(err){showToast(err.message||'לא ניתן לשחזר את קובץ הגיבוי')}
 finally{e.target.value=''}
});


// Supabase authentication and account-isolated cloud sync (v2).
(function initCloud(){
 const status=$('#cloudStatus'),form=$('#authForm'),email=$('#authEmail'),password=$('#authPassword');
 const gate=$('#loginGate'),gateForm=$('#loginGateForm'),gateEmail=$('#gateEmail'),gatePassword=$('#gatePassword'),gateStatus=$('#gateStatus'),gateSignup=$('#gateSignup'),mainApp=$('#mainApp'),mobileNav=$('#mainMobileNav');
 const gateSocialActions=$('#gateSocialActions'),gateDivider=$('#gateSocialDivider'),gateFootnote=$('#gateFootnote'),gateTitle=gate.querySelector('h2'),gateIntro=gateTitle?.nextElementSibling;
 function showGate(message){gate.style.display='flex';mainApp.style.display='none';mobileNav.style.display='none';gateForm.hidden=false;if(gateSocialActions)gateSocialActions.hidden=false;if(gateDivider)gateDivider.hidden=false;if(gateFootnote)gateFootnote.hidden=false;const passkeyButton=$('#gatePasskey');if(passkeyButton)passkeyButton.hidden=!window.MoneytracePasskeys?.isSupported();const useAnother=$('#gateUseAnotherAccount');if(useAnother)useAnother.hidden=!window.mtLockedUserId;if(gateTitle)gateTitle.textContent=window.mtLockedUserId?'אימות לפתיחת MONEYTRACE':'ברוך הבא';if(gateIntro)gateIntro.textContent=window.mtLockedUserId?'אמת את זהותך באמצעות מפתח הגישה או התחבר שוב בדרך הרגילה.':'התחבר או צור חשבון כדי להיכנס למרכז הפיננסי האישי שלך.';if(message)gateStatus.textContent=message}
 function showGateLoading(message='משלים את ההתחברות…'){gate.style.display='flex';mainApp.style.display='none';mobileNav.style.display='none';gateForm.hidden=true;if(gateSocialActions)gateSocialActions.hidden=true;if(gateDivider)gateDivider.hidden=true;if(gateFootnote)gateFootnote.hidden=true;if(gateTitle)gateTitle.textContent='רק רגע…';if(gateIntro)gateIntro.textContent='אנחנו מאמתים את החשבון וטוענים את הנתונים שלך.';gateStatus.textContent=message}
 function showApp(){if(!window.mtUser?.id||!window.mtCloudSyncEnabled){showGate('יש להתחבר לחשבון כדי להיכנס ל־MONEYTRACE.');return}gate.style.display='none';mainApp.style.display='';mobileNav.style.display=''}
 // Never flash the sign-in form while Supabase is restoring an existing OAuth session.
 showGateLoading('בודק התחברות…');
 if(!window.supabase||!window.MONEYTRACE_SUPABASE_URL||!window.MONEYTRACE_SUPABASE_PUBLISHABLE_KEY){status.textContent='שירות הענן לא נטען. בדוק חיבור לאינטרנט.';showGate('לא ניתן לטעון את שירות ההתחברות. בדוק אינטרנט ורענן את הדף.');return}
 // Persist the Supabase session so OAuth callbacks and installed PWAs can resume
 // after the browser returns from Google. Sign-out clears the stored session.
 const client=window.supabase.createClient(window.MONEYTRACE_SUPABASE_URL,window.MONEYTRACE_SUPABASE_PUBLISHABLE_KEY,{
  auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:'pkce',storage:window.localStorage,experimental:{passkey:true}}
 });
 client.auth.onAuthStateChange((event,session)=>{
  if(session?.provider_token&&sessionStorage.getItem('moneytrace_pending_invitation_email_v1'))sessionStorage.setItem('moneytrace_google_mail_access_token_v1',session.provider_token);
  if(event==='SIGNED_OUT'){
   sessionStorage.removeItem('moneytrace_google_mail_access_token_v1');
   sessionStorage.removeItem('moneytrace_pending_invitation_email_v1');
  }
 });
 window.mtSupabase=client;window.mtUser=null;window.mtCloudSyncEnabled=false;
 const logout=$('#authLogout'),logoutClearDevice=$('#authLogoutClearDevice'),submit=$('#authSubmit'),signup=$('#authSignup');
 let pollHandle=null, authInitialized=false, cloudLoadGeneration=0, transactionSync=null;
 function setSignedIn(user){window.mtUser=user;window.mtCloudSyncEnabled=false;window.dispatchEvent(new Event("mt:user-ready"));const logged=!!user;status.textContent=logged?'מחובר לחשבון. טוען נתונים…':'עדיין לא מחובר לחשבון ענן.';email.disabled=logged;password.disabled=logged;submit.classList.toggle('hidden',logged);signup.classList.toggle('hidden',logged);logout.classList.toggle('hidden',!logged);logoutClearDevice?.classList.toggle('hidden',!logged);if(!logged)showGate('התחבר או צור חשבון כדי להיכנס ל־MONEYTRACE.');}
 function cacheCurrent(){localStorage.setItem(KEY,JSON.stringify(transactions));isDemo=false;render()}
 const preferenceKeys=['moneytrace_budgets_v1','moneytrace_goals_v1','moneytrace_savings_pool_v1','moneytrace_savings_ledger_v1','moneytrace_savings_destination_v1','moneytrace_last_processed_week_v1','mt_month_limit','mt_bank_balance','mt_challenge_goal'];
 let settingsSyncTimer=null,applyingRemoteSettings=false,settingsSyncing=false;
 function readPreferenceSnapshot(){const settings={};for(const key of preferenceKeys){const value=localStorage.getItem(key);if(value!==null)settings[key]=value}return settings}
 async function syncFinancialSettings(){
  if(!window.mtUser||!window.mtCloudSyncEnabled||applyingRemoteSettings)return;
  if(settingsSyncing){settingsSyncTimer=setTimeout(syncFinancialSettings,1200);return}
  settingsSyncing=true;
  try{const {error}=await client.from('user_financial_settings').upsert({user_id:window.mtUser.id,settings:readPreferenceSnapshot(),updated_at:new Date().toISOString()},{onConflict:'user_id'});if(error)throw error;status.textContent='מחובר כ־'+window.mtUser.email+' · הנתונים מסונכרנים';}
  catch(e){status.textContent='הנתונים נשמרו במכשיר; סנכרון ההגדרות נכשל: '+e.message}
  finally{settingsSyncing=false}
 }
 async function loadFinancialSettings(user,generation){
  const isCurrent=()=>generation===cloudLoadGeneration&&window.mtUser?.id===user.id;
  if(!isCurrent())return false;
  const ownerKey='moneytrace_financial_settings_owner_v1';
  // Store only a one-way fingerprint locally, never the raw account identifier.
  const ownerDigest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(user.id));
  const ownerFingerprint=Array.from(new Uint8Array(ownerDigest),b=>b.toString(16).padStart(2,'0')).join('');
  if(!isCurrent())return false;
  const previousOwner=localStorage.getItem(ownerKey);
  const {data,error}=await client.from('user_financial_settings').select('settings').eq('user_id',user.id).maybeSingle();
  if(error)throw error;
  if(!isCurrent())return false;
  applyingRemoteSettings=true;
  try{
   const settings=data?.settings;
   if(settings&&typeof settings==='object'&&!Array.isArray(settings)){
    for(const key of preferenceKeys){if(Object.prototype.hasOwnProperty.call(settings,key))localStorage.setItem(key,String(settings[key]));else localStorage.removeItem(key)}
   }else{
    // Never copy settings left by a different signed-in account into a new account.
    const initial=previousOwner===null||previousOwner===ownerFingerprint?readPreferenceSnapshot():{};
    if(previousOwner!==null&&previousOwner!==ownerFingerprint){for(const key of preferenceKeys)localStorage.removeItem(key)}
    const {error:saveError}=await client.from('user_financial_settings').upsert({user_id:user.id,settings:initial,updated_at:new Date().toISOString()},{onConflict:'user_id'});
    if(saveError)throw saveError;
   }
   if(!isCurrent())return false;
   localStorage.setItem(ownerKey,ownerFingerprint);
   window.dispatchEvent(new CustomEvent('mt:financial-settings-loaded',{detail:{userId:user.id}}));
   return true;
  }finally{applyingRemoteSettings=false}
 }
 const originalStorageSetItem=Storage.prototype.setItem;
 Storage.prototype.setItem=function(key,value){const result=originalStorageSetItem.call(this,key,value);if(this===localStorage&&preferenceKeys.includes(String(key))&&window.mtCloudSyncEnabled&&!applyingRemoteSettings){clearTimeout(settingsSyncTimer);settingsSyncTimer=setTimeout(()=>syncFinancialSettings(),700)}return result};
 function renderTransactionSyncConflicts(){
  const host=$('#transactionSyncConflicts');if(!host)return;
  host.replaceChildren();
  const conflicts=transactionSync?.getConflicts()||[];
  if(!conflicts.length)return;
  const heading=document.createElement('p');heading.textContent='נמצאו שינויים מקבילים. שתי הגרסאות נשמרו; בחר איזו גרסה להשאיר לכל תנועה.';host.appendChild(heading);
  for(const conflict of conflicts){
   const card=document.createElement('section');card.className='transaction-sync-conflict';
   const title=document.createElement('b');title.dataset.mtUserContent='';title.textContent=conflict.row?.description||conflict.remote?.description||'תנועה שנמחקה';card.appendChild(title);
   const actions=document.createElement('div');actions.className='business-actions';
   for(const [choice,label] of [['local','השאר את הגרסה במכשיר'],['cloud','השתמש בגרסה שבענן']]){
    const button=document.createElement('button');button.type='button';button.className='secondary';button.dataset.syncConflictId=conflict.id;button.dataset.syncConflictChoice=choice;button.textContent=label;actions.appendChild(button);
   }
   card.appendChild(actions);host.appendChild(card);
  }
 }
 $('#transactionSyncConflicts')?.addEventListener('click',async event=>{
  const button=event.target.closest('[data-sync-conflict-id]');if(!button||!transactionSync)return;
  const userId=window.mtUser?.id,sync=transactionSync;
  try{
   const result=sync.resolveConflict(button.dataset.syncConflictId,button.dataset.syncConflictChoice);
   transactions=result.transactions;cacheCurrent();renderTransactionSyncConflicts();
   if(button.dataset.syncConflictChoice==='local')await syncAll();
  }catch(error){if(window.mtUser?.id===userId)status.textContent='לא ניתן להשלים את בחירת גרסת התנועה. השינויים נשמרו במכשיר.'}
 });
 async function syncAll(){
  const userId=window.mtUser?.id,sync=transactionSync;
  if(!userId||!window.mtCloudSyncEnabled||!sync)return;
  try{
   const result=await sync.sync();
   if(window.mtUser?.id!==userId||transactionSync!==sync||!window.mtCloudSyncEnabled)return;
   transactions=result.transactions;cacheCurrent();renderTransactionSyncConflicts();
   if(result.conflicts.length)status.textContent='נדרשת בחירה בין גרסאות של תנועות. פתח את חיבור החשבון כדי לפתור.';
   else if(result.hasPending)status.textContent='השינויים נשמרו במכשיר; הסנכרון ינסה שוב כשהחיבור יחזור.';
   else status.textContent='מחובר כ־'+window.mtUser.email+' · הסנכרון פעיל';
  }catch(error){
   if(window.mtUser?.id===userId&&transactionSync===sync){
    transactions=sync.getTransactions();cacheCurrent();renderTransactionSyncConflicts();
    status.textContent='השינויים נשמרו במכשיר; הסנכרון ממתין לחיבור.';
   }
   throw error;
  }
 }
 window.syncAll=syncAll;
 const legacyRecoveryMessages={
  he:{title:'נמצאו תנועות מקומיות',summary:(count,income,expenses)=>`נמצאו ${count} תנועות מהמכשיר הזה. הכנסות: ${money(income)} · הוצאות: ${money(expenses)}.`,note:'בדוק את התצוגה המקדימה ובחר אם לייבא לחשבון המחובר. העותק המקורי במכשיר לא יימחק. תנועות עם מזהה מתנגש יישמרו בנפרד; מחיקות מקומיות ממתינות יישארו מחוקות.',import:'ייבא לחשבון',later:'לא עכשיו',more:n=>`ועוד ${n} תנועות`,invalid:'נמצאו נתונים מקומיים, אך הם פגומים או לא נתמכים. לא שינינו אותם. שמור עותק גיבוי ופנה לתמיכה לפני ניסיון שחזור.',busy:'מייבא ומסנכרן תנועות…',success:n=>`יובאו ${n} תנועות לחשבון. העותק המקורי נשאר במכשיר.`,pending:'הייבוא נשמר במכשיר אך עדיין לא אושר בענן. העותק המקורי נשמר; בדוק את החיבור ונסה שוב.',error:'לא ניתן להשלים את הייבוא. העותק המקומי והשינויים הממתינים נשמרו; נסה שוב לאחר בדיקת החיבור.'},
  en:{title:'Local transactions found',summary:(count,income,expenses)=>`${count} transactions were found on this device. Income: ${money(income)} · expenses: ${money(expenses)}.`,note:'Review the preview and choose whether to import into the signed-in account. The original device copy will not be deleted. Conflicting IDs are kept as separate transactions; pending local deletions stay deleted.',import:'Import to account',later:'Not now',more:n=>`and ${n} more transactions`,invalid:'Local transaction data was found, but it is malformed or unsupported. Nothing was changed. Save a backup copy and contact support before attempting recovery.',busy:'Importing and syncing transactions…',success:n=>`${n} transactions imported into your account. The original copy remains on this device.`,pending:'The import is saved on this device but is not yet confirmed in the cloud. The original copy is preserved; check the connection and try again.',error:'The import could not be completed. The local copy and pending edits were preserved; check the connection and retry.'}
 };
 function showLegacyTransactionRecovery(user,generation){
  if(!window.mtCloudSyncEnabled||window.mtUser?.id!==user.id||generation!==cloudLoadGeneration||!window.MoneytraceLegacyTransactionRecovery)return;
  const recovery=window.MoneytraceLegacyTransactionRecovery;
  const preview=recovery.inspect({storage:localStorage,userId:user.id,validateTransactions:window.MoneytraceBackup.validateTransactions});
  const language=window.MoneytraceLanguage?.getLanguage()==='en'?'en':'he',copy=legacyRecoveryMessages[language];
  if(preview.status==='not-found'||preview.status==='already-imported'||preview.status==='empty')return;
  if(preview.status==='invalid'){showToast(copy.invalid);return}
  const dialog=document.createElement('dialog');dialog.className='legacy-recovery-dialog';dialog.setAttribute('aria-labelledby','legacyRecoveryTitle');
  const heading=document.createElement('h2');heading.id='legacyRecoveryTitle';heading.textContent=copy.title;dialog.appendChild(heading);
  const income=preview.rows.filter(row=>row.type==='income').reduce((sum,row)=>sum+row.amount,0),expenses=preview.rows.filter(row=>row.type==='expense').reduce((sum,row)=>sum+row.amount,0);
  const summary=document.createElement('p');summary.textContent=copy.summary(preview.rows.length,income,expenses);dialog.appendChild(summary);
  const list=document.createElement('ul');list.className='legacy-recovery-preview';
  for(const row of preview.rows.slice(0,10)){const item=document.createElement('li');item.textContent=`${row.date} · ${row.description} · ${money(row.amount)}`;list.appendChild(item)}
  if(preview.rows.length>10){const more=document.createElement('li');more.textContent=copy.more(preview.rows.length-10);list.appendChild(more)}
  dialog.appendChild(list);
  const note=document.createElement('p');note.className='legacy-recovery-note';note.textContent=copy.note;dialog.appendChild(note);
  const statusLine=document.createElement('p');statusLine.className='legacy-recovery-status';statusLine.setAttribute('aria-live','polite');dialog.appendChild(statusLine);
  const actions=document.createElement('div');actions.className='legacy-recovery-actions';
  const cancel=document.createElement('button');cancel.type='button';cancel.className='secondary';cancel.textContent=copy.later;cancel.addEventListener('click',()=>dialog.close());
  const importButton=document.createElement('button');importButton.type='button';importButton.className='primary';importButton.textContent=copy.import;
  importButton.addEventListener('click',async()=>{
   if(!window.mtCloudSyncEnabled||window.mtUser?.id!==user.id||transactionSync===null){statusLine.textContent=copy.error;return}
   importButton.disabled=true;cancel.disabled=true;statusLine.textContent=copy.busy;let recoveryUploadPending=false;
   try{
    const result=await recovery.importIntoAccount({storage:localStorage,userId:user.id,legacyRows:preview.rows,sourceRaw:preview.sourceRaw,currentRows:transactions,pendingOperations:transactionSync.getPendingOperations(),validateTransactions:window.MoneytraceBackup.validateTransactions,saveAndSync:async(mergedRows,importedRows,preservedDeletes)=>{
     if(!window.mtCloudSyncEnabled||window.mtUser?.id!==user.id||generation!==cloudLoadGeneration)throw new Error('The signed-in account changed before recovery completed.');
     transactions=mergedRows;transactionSync.captureChanges(transactions);localStorage.setItem(KEY,JSON.stringify(transactions));window.mtLocalTransactionsChangedAt=Date.now();cacheCurrent();
     try{await syncAll()}catch{}
     if(!window.mtCloudSyncEnabled||window.mtUser?.id!==user.id||generation!==cloudLoadGeneration)throw new Error('The signed-in account changed before recovery completed.');
     recoveryUploadPending=importedRows.some(row=>transactionSync.hasPending(row.id))||preservedDeletes.some(id=>transactionSync.hasPending(id));
     if(recoveryUploadPending)throw new Error('Some recovered transactions or preserved deletions are still pending.');
    }});
    if(result.status==='imported'){dialog.close();showToast(copy.success(result.importedCount))}
   }catch(error){statusLine.textContent=recoveryUploadPending?copy.pending:copy.error;importButton.disabled=false;cancel.disabled=false}
  });
  actions.append(cancel,importButton);dialog.appendChild(actions);document.body.appendChild(dialog);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  if(typeof dialog.showModal==='function')dialog.showModal();else{dialog.setAttribute('open','');dialog.setAttribute('role','dialog')}
 }
 async function loadCloud(user){
  if(window.mtLockedUserId&&window.mtLockedUserId!==user.id){gateStatus.textContent='יש לאמת את החשבון שנשאר מחובר במכשיר הזה. אפשר לבחור שימוש בחשבון אחר.';await client.auth.signOut();return}
  if(window.mtLockedUserId===user.id)window.mtLockedUserId=null;
  if(window.mtLoadingUser===user.id)return;
  const generation=++cloudLoadGeneration;
  window.mtLoadingUser=user.id;window.mtCloudSyncEnabled=false;setSignedIn(user);
  // Every account has its own local cache. The cloud is authoritative; never upload
  // the previous browser user's local rows into a newly selected account.
  KEY='moneytrace_transactions_v1_user_'+user.id;
  try{
   const {data:remote,error}=await client.from('transactions').select('id,description,category,date,type,amount').eq('user_id',user.id);
   if(error)throw error;
   if(generation!==cloudLoadGeneration||window.mtUser?.id!==user.id)return;
   transactionSync=window.MoneytraceTransactionSync.create({client,userId:user.id,storage:localStorage});
   window.mtPersonalTransactionSync=transactionSync;
   window.MoneytraceLegacyTransactionRecovery.preservePendingDeletions({storage:localStorage,userId:user.id,validateTransactions:window.MoneytraceBackup.validateTransactions});
   transactions=transactionSync.initialize(remote||[]);
   const settingsLoaded=await loadFinancialSettings(user,generation);
   if(!settingsLoaded||generation!==cloudLoadGeneration||window.mtUser?.id!==user.id)return;
   cacheCurrent();window.mtCloudSyncEnabled=true;
   status.textContent='מחובר כ־'+user.email+' · '+transactions.length+' תנועות נטענו מהענן';
   gateStatus.textContent='';showApp();renderTransactionSyncConflicts();
   if(transactionSync.hasPending())syncAll().catch(()=>{}).finally(()=>showLegacyTransactionRecovery(user,generation));
   else showLegacyTransactionRecovery(user,generation);
   if(pollHandle)clearInterval(pollHandle);
   pollHandle=setInterval(()=>{if(!document.hidden)syncAll().catch(()=>{})},15000);
  }catch(e){if(generation===cloudLoadGeneration&&window.mtUser?.id===user.id){window.mtCloudSyncEnabled=false;status.textContent='התחברת, אך טעינת הענן נכשלה: '+e.message;showGate('ההתחברות הצליחה, אך טעינת הנתונים נכשלה: '+e.message);}}
  finally{if(window.mtLoadingUser===user.id)window.mtLoadingUser=null;}
 }
 function validGateEmail(){
  gateEmail.value=gateEmail.value.trim();
  if(!gateEmail.value||!gateEmail.checkValidity()){gateEmail.reportValidity();gateStatus.textContent='הזן כתובת אימייל תקינה, למשל name@example.com.';return false}
  return true;
 }
 function authRedirectUrl(){
  const url=new URL('https://solotzvi-commits.github.io/Moneytrace-/');
  const inviteToken=new URLSearchParams(window.location.search).get('mt_invite')||'';
  if(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(inviteToken))url.searchParams.set('mt_invite',inviteToken);
  return url.toString();
 }
 function authMessage(error,action){
  const message=String(error?.message||'');
  if(/rate.?limit|too many requests|email rate limit/i.test(message))return 'נשלחו יותר מדי בקשות בזמן קצר. המתן כמה דקות לפני ניסיון נוסף, או השתמש בהתחברות עם Google.';
  if(/invalid email|email address is invalid/i.test(message))return 'כתובת האימייל לא התקבלה. בדוק שאין רווחים ושיש כתובת מלאה כמו name@example.com.';
  if(/already registered|user already registered/i.test(message))return 'כבר קיים חשבון עם האימייל הזה. נסה להתחבר במקום להירשם.';
  if(/provider is not enabled|unsupported provider/i.test(message))return 'Google sign-in עדיין לא הופעל בפרויקט Supabase. נדרשת הפעלת Google Provider והגדרת OAuth credentials.';
  return (action==='signup'?'ההרשמה נכשלה: ':'ההתחברות נכשלה: ')+message;
 }
 gateForm.addEventListener('submit',async e=>{e.preventDefault();if(!validGateEmail())return;const btn=$('#gateLogin');btn.disabled=true;gateStatus.textContent='מתחבר…';try{const {data,error}=await client.auth.signInWithPassword({email:gateEmail.value,password:gatePassword.value});if(error)throw error;if(data.user)await loadCloud(data.user)}catch(err){gateStatus.textContent=authMessage(err,'login')}finally{btn.disabled=false}});
 $('#gatePasskey')?.addEventListener('click',async event=>{const button=event.currentTarget;button.disabled=true;gateStatus.textContent='ממתין לאימות במכשיר…';try{const {data,error}=await window.MoneytracePasskeys.signIn(client);if(error)throw error;if(data?.user)await loadCloud(data.user)}catch(error){const code=error?.code||error?.error_code;gateStatus.textContent=code==='passkey_disabled'?'התחברות במפתח גישה עדיין לא הופעלה בשירות. אפשר להתחבר עם אימייל, Google או Apple.':error?.name==='NotAllowedError'?'האימות בוטל או שלא הושלם. אפשר לנסות שוב או להתחבר עם אימייל וסיסמה או Google.':'לא ניתן להתחבר עם מפתח הגישה כרגע. אפשר להשתמש באימייל, Google או Apple.'}finally{button.disabled=false}});
 $('#gateUseAnotherAccount')?.addEventListener('click',async event=>{const button=event.currentTarget;button.disabled=true;try{const {error}=await client.auth.signOut();if(error)throw error;window.mtLockedUserId=null;setSignedIn(null);showGate('התנתקת. התחבר לחשבון אחר באמצעות אימייל, Google או Apple.')}catch{gateStatus.textContent='לא ניתן להתנתק כרגע. נסה שוב.'}finally{button.disabled=false}});
 gateSignup.addEventListener('click',async()=>{if(!validGateEmail())return;if(gatePassword.value.length<8){gatePassword.setCustomValidity('הסיסמה חייבת לכלול לפחות 8 תווים.');gatePassword.reportValidity();gatePassword.setCustomValidity('');gateStatus.textContent='הזן סיסמה של לפחות 8 תווים.';return}const btn=$('#gateSignup');btn.disabled=true;gateStatus.textContent='יוצר חשבון…';try{const {data,error}=await client.auth.signUp({email:gateEmail.value,password:gatePassword.value,options:{emailRedirectTo:authRedirectUrl()}});if(error)throw error;if(data.session&&data.user)await loadCloud(data.user);else gateStatus.textContent='נשלח אימייל אימות אם ניתן ליצור חשבון. בדוק את תיבת הדואר לפני ניסיון נוסף.'}catch(err){gateStatus.textContent=authMessage(err,'signup')}finally{btn.disabled=false}});
 async function startSocialSignIn(button,provider,label){
  if(!button)return;
  button.disabled=true;gateStatus.textContent='מעביר להתחברות עם '+(provider==='apple'?'Apple':'Google')+'…';
  try{const {error}=await client.auth.signInWithOAuth({provider,options:{redirectTo:authRedirectUrl()}});if(error)throw error}
  catch(err){gateStatus.textContent=authMessage(err,'login');button.disabled=false}
 }
 const googleButton=$('#gateGoogle'),appleButton=$('#gateApple');
 googleButton?.addEventListener('click',()=>startSocialSignIn(googleButton,'google','Google'));
 appleButton?.addEventListener('click',()=>startSocialSignIn(appleButton,'apple','Apple'));
 form.addEventListener('submit',async e=>{e.preventDefault();submit.disabled=true;try{const {data,error}=await client.auth.signInWithPassword({email:email.value.trim(),password:password.value});if(error)throw error;if(data.user)await loadCloud(data.user)}catch(err){status.textContent='שגיאת התחברות: '+err.message}finally{submit.disabled=false}});
 signup.addEventListener('click',async()=>{if(!email.value.trim()||password.value.length<8){status.textContent='הזן אימייל וסיסמה של לפחות 8 תווים.';return}signup.disabled=true;try{const {data,error}=await client.auth.signUp({email:email.value.trim(),password:password.value,options:{emailRedirectTo:authRedirectUrl()}});if(error)throw error;if(data.session&&data.user)await loadCloud(data.user);else status.textContent='נשלח אליך אימייל לאימות. פתח אותו ואז חזור לאתר והתחבר.'}catch(err){status.textContent='שגיאת הרשמה: '+err.message}finally{signup.disabled=false}});
 logout.addEventListener('click',async()=>{cloudLoadGeneration++;window.mtCloudSyncEnabled=false;if(pollHandle)clearInterval(pollHandle);const {error}=await client.auth.signOut();if(error){status.textContent='שגיאה בהתנתקות: '+error.message;return}transactionSync=null;window.mtPersonalTransactionSync=null;setSignedIn(null);showToast('התנתקת מהחשבון')});
 /* H3: separate "sign out and clear this device". Normal logout above keeps
    the local cache; this erases the local copy only. Account/cloud data is
    untouched, so signing in on any device downloads everything again. */
 logoutClearDevice?.addEventListener('click',async()=>{
  const api=window.MoneytraceDeviceWipe;
  if(!api){status.textContent='רכיב מחיקת הנתונים מהמכשיר אינו זמין כרגע.';return}
  if(logoutClearDevice.disabled)return;
  logoutClearDevice.disabled=true;
  try{
   /* Best-effort flush first so the unsynced warning is rarely needed.
      Business pending state has no flush API here; it is detected below. */
   if(transactionSync?.hasPending())await syncAll().catch(()=>{});
   await syncFinancialSettings().catch(()=>{});
   const hasPending=api.detectPendingKeys(localStorage).length>0||Boolean(transactionSync?.hasPending());
   if(!confirm(api.confirmationText(hasPending)))return;
   const wasSyncEnabled=window.mtCloudSyncEnabled;
   cloudLoadGeneration++;window.mtCloudSyncEnabled=false;
   if(pollHandle){clearInterval(pollHandle);pollHandle=null;}
   if(settingsSyncTimer){clearTimeout(settingsSyncTimer);settingsSyncTimer=null;}
   /* Local-scope sign-out (already used by passkey lock): clears this
      device's session without revoking other devices, works offline. */
   const {error}=await client.auth.signOut({scope:'local'});
   if(error){
    const {data}=await client.auth.getSession().catch(()=>({data:{session:null}}));
    if(data?.session?.user){
     window.mtCloudSyncEnabled=wasSyncEnabled;
     status.textContent='שגיאה בהתנתקות: '+error.message;
     return;
    }
    /* Session is gone despite the error; completing the local wipe is safe. */
   }
   await api.wipeDeviceData({localStorage,sessionStorage,caches:window.caches,indexedDB:window.indexedDB});
   transactions=[];transactionSync=null;window.mtPersonalTransactionSync=null;
   window.mtLockedUserId=null;window.mtLoadingUser=null;window.mtUser=null;
   /* Reload into a clean signed-out state; language preference is kept,
      and nothing re-creates wiped keys before user sign-in. */
   location.reload();
  }catch(error){
   status.textContent='לא ניתן להשלים את ההתנתקות ומחיקת הנתונים מהמכשיר: '+(error?.message||error);
  }finally{
   logoutClearDevice.disabled=false;
  }
 });
 client.auth.onAuthStateChange((event,session)=>{
  // Defer follow-up Supabase requests until the auth callback has released its internal lock.
  if(event==='SIGNED_IN'&&session?.user&&window.mtUser?.id!==session.user.id){
   setTimeout(()=>loadCloud(session.user),0);
  }
  if(event==='SIGNED_OUT'&&authInitialized){
   // Confirm the session is still absent before switching the UI to signed-out.
   setTimeout(async()=>{
    const {data}=await client.auth.getSession().catch(()=>({data:{session:null}}));
    if(data?.session?.user)return;
    cloudLoadGeneration++;
    window.mtCloudSyncEnabled=false;
    if(pollHandle){clearInterval(pollHandle);pollHandle=null;}
    transactionSync=null;window.mtPersonalTransactionSync=null;
    window.mtUser=null;window.mtLoadingUser=null;setSignedIn(null);
   },0);
  }
 });
 (async()=>{
  // Supabase JS handles the PKCE code exchange during client initialization.
  // Waiting on getSession() ensures the callback has completed before cloud loading.
  const callbackError=new URLSearchParams(location.search).get('error_description')||new URLSearchParams(location.search).get('error');
  if(callbackError){
   window.history.replaceState({},document.title,location.pathname+location.hash);
   authInitialized=true;setSignedIn(null);
   gateStatus.textContent='Google sign-in failed: '+callbackError;return;
  }
  const {data,error}=await client.auth.getSession();
  authInitialized=true;
  if(error){
   status.textContent='לא ניתן לבדוק התחברות: '+error.message;
   gateStatus.textContent='לא ניתן לאמת את ההתחברות כרגע. בדוק חיבור ונסה לרענן.';return;
  }
  if(data.session?.user){
   if(window.MoneytracePasskeys?.isUnlockRequired(data.session.user.id)){
    const lockedUserId=data.session.user.id;
    window.mtLockedUserId=lockedUserId;
    try{
     // A hidden sign-in screen is not a security boundary while a valid Supabase
     // session remains in browser storage. Revoke this browser session so every
     // protected request requires a fresh passkey or credential sign-in.
     await window.MoneytracePasskeys.lockSession(client,lockedUserId);
    }catch(lockError){
     setSignedIn(null);
     showGate('לא הצלחנו לנעול את ההפעלה המקומית בצורה בטוחה. בדוק את החיבור ונסה לרענן לפני פתיחת החשבון.');
     gateStatus.textContent='נעילת החשבון נכשלה: '+String(lockError?.message||'שגיאת אימות');
     return;
    }
    setSignedIn(null);
    showGate('יש לאמת את זהותך כדי לפתוח את החשבון. אפשר להשתמש במפתח הגישה או להתחבר שוב באימייל ובסיסמה או ב-Google.');
    return;
   }
   if(new URLSearchParams(location.search).has('reset-password')){
    await loadCloud(data.session.user);window.dispatchEvent(new Event('mt:password-recovery'));return;
   }
   await loadCloud(data.session.user);
  }else setSignedIn(null);
 })().catch(err=>{
  authInitialized=true;setSignedIn(null);
  gateStatus.textContent='Google sign-in callback error: '+(err?.message||'Unknown error');
 });;
})();
