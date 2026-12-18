/* Israeli bank / credit-card statement import (CSV + PDF text), fully local.
 *
 * Sign conventions implemented here:
 *  - Separate debit (חובה) / credit (זכות) columns: debit = expense,
 *    credit = income. A balance (יתרה) column is never used as the amount.
 *  - Card layout (detected from בית עסק / מועד חיוב / תאריך עסקה headers or
 *    card-company names in the preamble): positive charge = expense,
 *    negative amount or a זיכוי marker = income (refund/credit).
 *  - Bank/generic single signed amount: negative = expense, positive =
 *    income, unless an explicit type column (סוג / חובה-זכות) says otherwise.
 *  - PDF: debit/credit column assignment wins; keywords are only a fallback.
 *    The running balance is never taken as the transaction amount.
 */
(function(root,factory){
 'use strict';
 let dates=null,review=null;
 if(typeof module==='object'&&module.exports){
  try{dates=require('./date-validation.js');}catch(error){dates=null;}
  try{review=require('./transaction-import-review.js');}catch(error){review=null;}
 }
 const api=factory(root,dates,review);
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.MoneytraceStatementImport=api;
})(typeof globalThis!=='undefined'?globalThis:null,function(root,datesModule,reviewModule){
 'use strict';

 const DEFAULT_CATEGORIES=['אוכל','תחבורה','בילויים','מנויים','קניות','חשבונות','בריאות','דיור','משכורת','אחר'];
 const MAX_AMOUNT=100000000;
 const MAX_DESCRIPTION=120;

 function datesApi(){return datesModule||(root&&root.MoneytraceDates)||null;}
 function reviewApi(){return reviewModule||(root&&root.MoneytraceImportReview)||null;}

 /* ---------- dates ---------- */
 function isValidIso(year,month,day){
  const date=new Date(Date.UTC(year,month-1,day));
  return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day;
 }
 function parseImportedDate(value){
  const api=datesApi();
  if(api&&api.parseImportedDate){
   const parsed=api.parseImportedDate(value);
   if(parsed)return parsed;
  }
  const text=String(value??'').trim();
  let match=text.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/);
  if(match){
   const year=+match[1],month=+match[2],day=+match[3];
   if(isValidIso(year,month,day))return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
   return null;
  }
  match=text.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/);
  if(match){
   const day=+match[1],month=+match[2];
   const year=match[3].length===2?2000+ +match[3]:+match[3];
   if(isValidIso(year,month,day))return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
  }
  return null;
 }

 /* ---------- encoding ---------- */
 function hebrewScore(text){
  let hebrew=0,replacement=0;
  for(const ch of text){
   const code=ch.codePointAt(0);
   if(code>=0x0590&&code<=0x05FF)hebrew++;
   else if(code===0xFFFD)replacement++;
  }
  return {hebrew,replacement};
 }
 function decodeStatementBytes(input){
  let bytes;
  if(input instanceof Uint8Array)bytes=input;
  else if(input instanceof ArrayBuffer)bytes=new Uint8Array(input);
  else if(ArrayBuffer.isView(input))bytes=new Uint8Array(input.buffer,input.byteOffset,input.byteLength);
  else return String(input??'');
  if(typeof TextDecoder==='undefined'){
   let out='';for(const byte of bytes)out+=String.fromCharCode(byte);return out;
  }
  // UTF-16 BOMs (some Excel exports).
  if(bytes.length>=2&&bytes[0]===0xFF&&bytes[1]===0xFE){
   try{return new TextDecoder('utf-16le').decode(bytes);}catch(error){/* fall through */}
  }
  if(bytes.length>=2&&bytes[0]===0xFE&&bytes[1]===0xFF){
   try{return new TextDecoder('utf-16be').decode(bytes);}catch(error){/* fall through */}
  }
  let utf8=null;
  try{utf8=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch(error){utf8=null;}
  if(utf8!==null){
   const score=hebrewScore(utf8);
   if(score.replacement===0)return utf8.replace(/^\uFEFF/,'');
  }
  // Israeli bank CSVs are frequently Windows-1255. If UTF-8 failed or produced
  // replacement characters, prefer the 1255 decoding when it yields Hebrew.
  try{
   const legacy=new TextDecoder('windows-1255').decode(bytes);
   const legacyScore=hebrewScore(legacy);
   if(utf8===null||legacyScore.hebrew>hebrewScore(utf8).hebrew)return legacy.replace(/^\uFEFF/,'');
  }catch(error){/* label unsupported in this runtime */}
  if(utf8!==null)return utf8.replace(/^\uFEFF/,'');
  return new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/,'');
 }

 /* ---------- amounts ---------- */
 function parseAmount(value){
  if(typeof value==='number')return Number.isFinite(value)?roundMoney(value):null;
  let text=String(value??'').replace(/[\u00A0\u202F]/g,' ').trim();
  if(!text)return null;
  let negative=false;
  if(/^\(.*\)$/.test(text)){negative=true;text=text.slice(1,-1).trim();}
  text=text.replace(/₪|\$|€|£/g,' ')
   .replace(/ש["״']?ח/g,' ')
   .replace(/\b(?:ILS|NIS|USD|EUR|GBP)\b/gi,' ')
   .trim();
  if(/-$/.test(text)){negative=true;text=text.slice(0,-1).trim();}
  if(/^\+/.test(text))text=text.slice(1).trim();
  if(/^-/.test(text)){negative=true;text=text.slice(1).trim();}
  text=text.replace(/[\s']/g,'');
  if(!/^\d+(?:[.,]\d+)*$/.test(text))return null;
  const hasDot=text.includes('.'),hasComma=text.includes(',');
  if(hasDot&&hasComma){
   // Last separator is the decimal separator; the other is thousands.
   if(text.lastIndexOf(',')>text.lastIndexOf('.'))text=text.replace(/\./g,'').replace(',','.');
   else text=text.replace(/,/g,'');
  }else if(hasComma){
   if(/^\d{1,3}(?:,\d{3})+$/.test(text))text=text.replace(/,/g,'');
   else text=text.replace(',','.');
  }else if(hasDot){
   if(/^\d{1,3}(?:\.\d{3})+$/.test(text)&&!/\.\d{1,2}$/.test(text))text=text.replace(/\./g,'');
  }
  const amount=Number(text);
  if(!Number.isFinite(amount))return null;
  return roundMoney(negative?-amount:amount);
 }
 function roundMoney(value){return Math.round(value*100)/100;}

 /* ---------- categorization ---------- */
 const CATEGORY_RULES=[
  ['משכורת',/משכורת|שכר עבודה|שכר חודשי|salary|payroll|קצבת|קצבה/iu],
  ['מנויים',/netflix|spotify|disney|youtube|apple|icloud|google one|amazon prime|chatgpt|openai|מנוי|סלקום ?tv|יס פלוס|פרטנר ?tv|הוט ?(tv|vod)|stremio|hbo|paramount/iu],
  ['בריאות',/סופר ?פארם|super.?pharm|be פארם|בית מרקחת|pharmacy|מכבי|כללית|מאוחדת|לאומית|מרפאה|אסותא|רופא|שיניים|אופטיקה|טרם|ביקורופא/iu],
  ['תחבורה',/דלק|פז\b|סונול|דור אלון|yellow|רב ?קו|אגד|דן\b|רכבת|מונית|גט טקסי|gett|חניה|פנגו|סלופארק|כביש 6|מנהרות הכרמל|אובר|uber|bolt/iu],
  ['חשבונות',/חברת החשמל|חשמל|תאגיד.*מים|מי .*תאגיד|ארנונה|עירי[יה]|בזק|סלקום|פרטנר|פלאפון|הוט מובייל|גולן טלקום|אמישראגז|סופרגז|פזגז|ביטוח|הראל|מגדל|כלל|מנורה|הפניקס|איילון|מס הכנסה|מע["״']?מ|ביטוח לאומי|רשות המסים|עמלה|עמלות|דמי ניהול|דמי כרטיס/iu],
  ['דיור',/שכר דירה|שכ["״']?ד|ועד בית|משכנתא|דמי שכירות/iu],
  ['אוכל',/שופרסל|רמי לוי|ויקטורי|יוחננוף|אושר עד|טיב טעם|am:?pm|סופר|מכולת|שוק|קרפור|carrefour|מגה|חצי חינם|סטופ מרקט|קשת טעמים/iu],
  ['בילויים',/מסעד|קפה|ארומה|לנדוור|wolt|וולט|תן ביס|משלוחה|קולנוע|סינמה|תיאטרון|פאב|\bבר\b|restaurant|cafe|coffee/iu],
  ['קניות',/אמזון|amazon|ebay|aliexpress|עלי ?אקספרס|זארה|zara|h&m|קסטרו|פוקס|איקאה|ikea|\bksp\b|אייבורי|מחסני חשמל|שקם אלקטריק|ביג|קניון|shein|שיין|next\b|אסוס|asos/iu],
 ];
 function normalizeDescription(value){
  const api=reviewApi();
  if(api&&api.normalizeDescription)return api.normalizeDescription(value);
  return String(value??'').normalize('NFKC').toLocaleLowerCase('he-IL')
   .replace(/[\u0591-\u05C7]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
 }
 function merchantKey(description){
  return normalizeDescription(description).replace(/\b\d+\b/g,' ').trim().replace(/\s+/g,' ');
 }
 function buildCategoryLearner(existingTransactions,categories){
  const known=new Set(categories&&categories.length?categories:DEFAULT_CATEGORIES);
  const counts=new Map();
  for(const tx of Array.isArray(existingTransactions)?existingTransactions:[]){
   if(!tx||!known.has(tx.category))continue;
   const key=merchantKey(tx.description);
   if(key.length<2)continue;
   for(const scoped of [(tx.type||'expense')+'|'+key,'*|'+key]){
    if(!counts.has(scoped))counts.set(scoped,new Map());
    const byCategory=counts.get(scoped);
    byCategory.set(tx.category,(byCategory.get(tx.category)||0)+1);
   }
  }
  return function learnedCategory(description,type){
   const key=merchantKey(description);
   if(key.length<2)return null;
   for(const scoped of [(type||'expense')+'|'+key,'*|'+key]){
    const byCategory=counts.get(scoped);
    if(!byCategory)continue;
    let best=null,bestCount=0;
    for(const [category,count] of byCategory){
     if(count>bestCount){best=category;bestCount=count;}
    }
    if(best)return best;
   }
   return null;
  };
 }
 function guessCategory(description,options){
  const opts=options||{};
  const categories=opts.categories&&opts.categories.length?opts.categories:DEFAULT_CATEGORIES;
  const known=new Set(categories);
  if(opts.explicitCategory&&known.has(String(opts.explicitCategory).trim()))return String(opts.explicitCategory).trim();
  const learner=opts.learner||(opts.existingTransactions?buildCategoryLearner(opts.existingTransactions,categories):null);
  if(learner){
   const learned=learner(description,opts.type);
   if(learned&&known.has(learned))return learned;
  }
  const text=String(description??'');
  for(const [category,pattern] of CATEGORY_RULES){
   if(known.has(category)&&pattern.test(text))return category;
  }
  return known.has('אחר')?'אחר':categories[categories.length-1];
 }

 /* ---------- CSV tokenizer ---------- */
 function tokenizeDelimited(text,delimiter){
  const rows=[];let row=[],cell='',inQuotes=false;
  const source=String(text??'').replace(/^\uFEFF/,'');
  for(let i=0;i<source.length;i++){
   const ch=source[i];
   if(inQuotes){
    if(ch==='"'){
     if(source[i+1]==='"'){cell+='"';i++;}
     else inQuotes=false;
    }else cell+=ch;
   }else if(ch==='"'&&cell.trim()===''){
    inQuotes=true;cell='';
   }else if(ch===delimiter){
    row.push(cell.trim());cell='';
   }else if(ch==='\n'||ch==='\r'){
    if(ch==='\r'&&source[i+1]==='\n')i++;
    row.push(cell.trim());cell='';
    rows.push(row);row=[];
   }else cell+=ch;
  }
  if(cell!==''||row.length){row.push(cell.trim());rows.push(row);}
  return rows;
 }

 /* ---------- header / column mapping ---------- */
 function normalizeHeader(value){
  return String(value??'').normalize('NFKC').toLocaleLowerCase('he-IL')
   .replace(/["״'׳`]/g,'').replace(/[^\p{L}\p{N}/]+/gu,' ').trim().replace(/\s+/g,' ');
 }
 const HEADER_PATTERNS=[
  // [role, exact-or-contains patterns, weight] — evaluated in order per cell.
  ['valueDate',[/^תאריך ערך$/,/^value date$/],6],
  ['chargeDate',[/^מועד חיוב$/,/^תאריך חיוב$/,/^billing date$/,/^charge date$/],6],
  ['date',[/^תאריך עסקה$/,/^תאריך רכישה$/,/^תאריך פעולה$/,/^תאריך$/,/^transaction date$/,/^purchase date$/,/^date$/,/תאריך/],6],
  ['balance',[/^יתרה/,/^balance/,/running balance/],5],
  ['debit',[/^חובה$/,/^חיוב$/,/^debit$/,/^משיכה$/,/^withdrawal$/],6],
  ['credit',[/^זכות$/,/^זיכוי$/,/^credit$/,/^הפקדה$/,/^deposit$/],6],
  ['amount',[/^סכום עסקה$/,/^סכום העסקה$/,/^סכום חיוב$/,/^סכום$/,/^amount$/,/^transaction amount$/,/^charge amount$/,/סכום/],6],
  ['description',[/^שם בית עסק$/,/^בית עסק$/,/^תיאור הפעולה$/,/^תיאור$/,/^פרטים$/,/^פעולה$/,/^merchant$/,/^description$/,/^details$/,/^payee$/,/בית עסק/,/תיאור/],6],
  ['category',[/^קטגוריה$/,/^category$/,/^ענף$/,/^sector$/],4],
  ['type',[/^סוג$/,/^type$/,/^חובה\/זכות$/,/^debit\/credit$/],4],
  ['reference',[/^אסמכתא$/,/^reference$/,/^מספר כרטיס$/,/^כרטיס$/,/^מטבע$/,/^currency$/],2],
 ];
 function mapColumns(row){
  const columns={};let score=0;
  (row||[]).forEach((cell,index)=>{
   const header=normalizeHeader(cell);
   if(!header)return;
   for(const [role,patterns,weight] of HEADER_PATTERNS){
    if(columns[role]!==undefined)continue;
    if(patterns.some(pattern=>pattern.test(header))){
     columns[role]=index;score+=weight;break;
    }
   }
  });
  const hasAmount=columns.amount!==undefined||columns.debit!==undefined||columns.credit!==undefined;
  const usable=columns.description!==undefined&&
   (columns.date!==undefined||columns.chargeDate!==undefined)&&hasAmount;
  return {columns,score:usable?score:0,usable};
 }
 function findHeaderRow(rows){
  let best=null;
  const limit=Math.min(rows.length,25);
  for(let i=0;i<limit;i++){
   const mapped=mapColumns(rows[i]);
   if(mapped.usable&&(!best||mapped.score>best.score))best={index:i,...mapped};
  }
  return best;
 }
 function detectDelimiter(text){
  let best=null;
  for(const delimiter of [';',',','\t']){
   const rows=tokenizeDelimited(text,delimiter);
   const header=findHeaderRow(rows);
   const score=(header?header.score*10:0)+Math.min(rows.length,50)/100;
   if(!best||score>best.score)best={delimiter,rows,header,score};
  }
  return best;
 }

 const FOOTER_PATTERN=/סה["״']?כ|סך הכל|סך הכול|יתרה לסגירה|יתרת סגירה|יתרת פתיחה|יתרה קודמת|סיכום|grand total|^total\b|balance forward|opening balance|closing balance/iu;
 const INCOME_PATTERN=/זיכוי|הפקדה|משכורת|העברה נכנסת|קצבה|החזר|refund|salary|deposit|credit/iu;
 const CARD_PATTERN=/ישראכרט|isracard|כאל|\bcal\b|מקס|\bmax\b|אמריקן אקספרס|american express|amex|כרטיס אשראי|credit card/iu;

 function cleanDescription(value){
  return String(value??'').replace(/\s+/g,' ').trim().slice(0,MAX_DESCRIPTION);
 }
 function emptySkipped(){return {invalidDate:0,invalidAmount:0,footer:0,empty:0,other:0};}

 function parseCsvStatement(input,options){
  const opts=options||{};
  const categories=opts.categories&&opts.categories.length?opts.categories:DEFAULT_CATEGORIES;
  const learner=buildCategoryLearner(opts.existingTransactions||[],categories);
  const createId=typeof opts.createId==='function'?opts.createId:()=>'mt_import_'+Math.random().toString(36).slice(2)+Date.now().toString(36);
  const text=typeof input==='string'?input:decodeStatementBytes(input);
  if(!text.trim())throw new Error('הקובץ ריק או חסרות בו שורות');
  const detected=detectDelimiter(text);
  const {rows,header,delimiter}=detected;
  if(!header)throw new Error('נדרשות עמודות תיאור, תאריך וסכום (אפשר גם באנגלית)');
  const cols=header.columns;
  const preamble=rows.slice(0,header.index).map(row=>row.join(' ')).join(' ');
  const headerText=rows[header.index].join(' ');
  const isCard=cols.debit===undefined&&cols.credit===undefined&&
   (CARD_PATTERN.test(preamble)||CARD_PATTERN.test(headerText)||
    cols.chargeDate!==undefined||/בית עסק/.test(headerText));
  const layout=(cols.debit!==undefined||cols.credit!==undefined)?'bank':(isCard?'card':'bank');
  const skipped=emptySkipped();
  const transactions=[];
  for(let i=header.index+1;i<rows.length;i++){
   const row=rows[i];
   if(!row.some(cell=>String(cell).trim())){skipped.empty++;continue;}
   if(mapColumns(row).usable){skipped.other++;continue;} // repeated header
   const description=cleanDescription(row[cols.description]);
   const joined=row.join(' ');
   if(FOOTER_PATTERN.test(description)||(!description&&FOOTER_PATTERN.test(joined))){skipped.footer++;continue;}
   if(!description){skipped.other++;continue;}
   const rawDate=row[cols.date!==undefined?cols.date:cols.chargeDate];
   const date=parseImportedDate(rawDate);
   if(!date){skipped.invalidDate++;continue;}
   let type=null,amount=null;
   const typeCell=cols.type!==undefined?String(row[cols.type]||''):'' ;
   if(/הכנסה|זכות|זיכוי|credit|income/i.test(typeCell))type='income';
   else if(/הוצאה|חובה|חיוב|debit|expense/i.test(typeCell))type='expense';
   if(cols.debit!==undefined||cols.credit!==undefined){
    const debit=cols.debit!==undefined?parseAmount(row[cols.debit]):null;
    const credit=cols.credit!==undefined?parseAmount(row[cols.credit]):null;
    if(credit!==null&&credit!==0&&(debit===null||debit===0)){type='income';amount=Math.abs(credit);}
    else if(debit!==null&&debit!==0){type='expense';amount=Math.abs(debit);}
    else if(credit!==null&&credit!==0){type='income';amount=Math.abs(credit);}
   }else{
    const signed=parseAmount(row[cols.amount]);
    if(signed!==null&&signed!==0){
     amount=Math.abs(signed);
     if(!type){
      if(layout==='card')type=signed<0||INCOME_PATTERN.test(description)?'income':'expense';
      else type=signed<0?'expense':'income';
     }
    }
   }
   if(amount===null||!Number.isFinite(amount)||amount<=0||amount>MAX_AMOUNT){skipped.invalidAmount++;continue;}
   const explicitCategory=cols.category!==undefined?row[cols.category]:null;
   transactions.push({
    id:createId(),description,date,type:type||'expense',amount,
    category:guessCategory(description,{categories,learner,type:type||'expense',explicitCategory}),
   });
  }
  return {transactions,skipped,layout,delimiter,headerRowIndex:header.index,
   invalidDateCount:skipped.invalidDate};
 }

 /* ---------- PDF ---------- */
 const PDF_AMOUNT_PATTERN=/(?<![\d.,])\(?-?(?:\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+\.\d{1,2}|\d+,\d{1,2}|\d+)-?\)?(?![\d])/g;
 function amountTokensInText(text){
  const tokens=[];
  for(const match of String(text??'').matchAll(PDF_AMOUNT_PATTERN)){
   const raw=match[0];
   // Avoid bare years / reference fragments without separators or decimals
   // unless they stand alone as a plausible amount.
   const value=parseAmount(raw);
   if(value===null||value===0)continue;
   tokens.push({raw,value,index:match.index});
  }
  return tokens;
 }
 function groupPdfItems(items,tolerance){
  const tol=typeof tolerance==='number'?tolerance:2.5;
  const normalized=(Array.isArray(items)?items:[])
   .map(item=>({
    str:String(item.str??item.text??'').trim(),
    x:Number(item.x??(item.transform?item.transform[4]:0))||0,
    y:Number(item.y??(item.transform?item.transform[5]:0))||0,
    width:Number(item.width)||0,
    page:Number(item.page)||1,
   }))
   .filter(item=>item.str);
  normalized.sort((a,b)=>a.page-b.page||b.y-a.y||a.x-b.x);
  const lines=[];
  for(const item of normalized){
   const line=lines.length?lines[lines.length-1]:null;
   if(line&&line.page===item.page&&Math.abs(line.y-item.y)<=tol){
    line.segments.push(item);
    line.y=(line.y*(line.segments.length-1)+item.y)/line.segments.length;
   }else{
    lines.push({page:item.page,y:item.y,segments:[item]});
   }
  }
  for(const line of lines){
   line.segments.sort((a,b)=>a.x-b.x);
   line.text=line.segments.map(segment=>segment.str).join(' ');
  }
  return lines;
 }
 function pdfHeaderColumns(line){
  const columns={};
  for(const segment of line.segments||[]){
   const header=normalizeHeader(segment.str);
   if(!header)continue;
   for(const [role,patterns] of HEADER_PATTERNS){
    if(columns[role]!==undefined)continue;
    if(patterns.some(pattern=>pattern.test(header))){
     columns[role]=segment.x+(segment.width?segment.width/2:0);
     break;
    }
   }
  }
  const hasMoney=columns.debit!==undefined||columns.credit!==undefined||columns.amount!==undefined;
  return hasMoney&&(columns.date!==undefined||columns.description!==undefined)?columns:null;
 }
 function reconstructDescription(segments,usedIndexes){
  const parts=(segments||[]).filter((segment,index)=>!usedIndexes.has(index));
  const hasHebrew=parts.some(segment=>/[\u0590-\u05FF]/.test(segment.str));
  // Hebrew runs right-to-left: rightmost segment is read first. Numbers and
  // dates inside a segment keep their own LTR order.
  const ordered=hasHebrew?[...parts].sort((a,b)=>b.x-a.x):[...parts].sort((a,b)=>a.x-b.x);
  return cleanDescription(ordered.map(segment=>segment.str).join(' ')
   .replace(/\b\d{1,2}[./-]\d{1,2}[./-](?:\d{2}|\d{4})\b/g,' ')
   .replace(/\s+/g,' '));
 }
 function parsePdfLinesInternal(lines,options){
  const opts=options||{};
  const categories=opts.categories&&opts.categories.length?opts.categories:DEFAULT_CATEGORIES;
  const learner=buildCategoryLearner(opts.existingTransactions||[],categories);
  const createId=typeof opts.createId==='function'?opts.createId:()=>'mt_import_'+Math.random().toString(36).slice(2)+Date.now().toString(36);
  const skipped=emptySkipped();
  const transactions=[];
  let columns=null;
  let previousBalance=null;
  const allText=lines.map(line=>line.text||'').join(' ');
  const isCard=CARD_PATTERN.test(allText)||/בית עסק|מועד חיוב/.test(allText);
  for(const line of lines){
   const text=String(line.text||'').trim();
   if(!text){skipped.empty++;continue;}
   const headerColumns=line.segments?pdfHeaderColumns(line):null;
   if(headerColumns){columns=headerColumns;continue;}
   if(FOOTER_PATTERN.test(text)){skipped.footer++;continue;}
   const dateMatch=text.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})\b|\b(\d{4})-(\d{2})-(\d{2})\b/);
   if(!dateMatch)continue;
   const date=parseImportedDate(dateMatch[0]);
   if(!date){skipped.invalidDate++;continue;}
   // Collect amount tokens with x positions (when segments are available),
   // excluding the date itself and bare reference numbers next to אסמכתא.
   const tokens=[];
   const usedSegments=new Set();
   if(line.segments){
    line.segments.forEach((segment,segmentIndex)=>{
     if(segment.str.includes(dateMatch[0]))usedSegments.add(segmentIndex);
     for(const token of amountTokensInText(segment.str)){
      if(segment.str.slice(token.index,token.index+token.raw.length)===dateMatch[0])continue;
      // Skip fragments of the date (day/month/year pieces).
      if(dateMatch[0].includes(token.raw)&&/^\d{1,4}$/.test(token.raw))continue;
      const charWidth=segment.width&&segment.str.length?segment.width/segment.str.length:4;
      tokens.push({...token,segmentIndex,
       x:segment.x+(token.index+token.raw.length/2)*charWidth});
     }
    });
   }else{
    for(const token of amountTokensInText(text.replace(dateMatch[0],' '))){
     tokens.push({...token,x:token.index,segmentIndex:-1});
    }
   }
   if(!tokens.length){skipped.invalidAmount++;continue;}
   let type=null,amount=null,balance=null;
   const moneyColumns=columns?['debit','credit','balance','amount'].filter(role=>columns[role]!==undefined):[];
   if(moneyColumns.length){
    const assigned={};
    for(const token of tokens){
     let nearest=null,nearestDistance=Infinity;
     for(const role of moneyColumns){
      const distance=Math.abs(token.x-columns[role]);
      if(distance<nearestDistance){nearestDistance=distance;nearest=role;}
     }
     if(nearest&&!assigned[nearest])assigned[nearest]=token;
     else if(nearest&&nearest!=='balance'&&!assigned.amount&&columns.amount!==undefined)assigned.amount=token;
    }
    if(assigned.balance)balance=Math.abs(assigned.balance.value);
    if(assigned.credit&&assigned.credit.value!==0){type='income';amount=Math.abs(assigned.credit.value);usedSegments.add(assigned.credit.segmentIndex);}
    else if(assigned.debit&&assigned.debit.value!==0){type='expense';amount=Math.abs(assigned.debit.value);usedSegments.add(assigned.debit.segmentIndex);}
    else if(assigned.amount&&assigned.amount.value!==0){
     amount=Math.abs(assigned.amount.value);usedSegments.add(assigned.amount.segmentIndex);
     type=assigned.amount.value<0?(isCard?'income':'expense'):(isCard?'expense':'income');
    }
    for(const role of moneyColumns)if(assigned[role])usedSegments.add(assigned[role].segmentIndex);
   }
   if(amount===null){
    // No usable column headers: never blindly take the last amount — on
    // Israeli statements that is usually the running balance.
    const ordered=[...tokens].sort((a,b)=>a.x-b.x);
    let chosen=null;
    if(previousBalance!==null&&ordered.length>=2){
     // The running balance sits at a visual extreme (leftmost in RTL
     // layouts, last in text order); constraining candidates to the
     // extremes avoids spurious arithmetic matches with reference numbers.
     const balanceCandidates=[ordered[0],ordered[ordered.length-1]];
     outer:
     for(const balanceToken of balanceCandidates){
      for(const txnToken of ordered){
       if(balanceToken===txnToken)continue;
       const candidateBalance=Math.abs(balanceToken.value),candidateAmount=Math.abs(txnToken.value);
       if(Math.abs(previousBalance+candidateAmount-candidateBalance)<0.011){
        chosen={token:txnToken,type:'income',balance:candidateBalance};break outer;
       }
       if(Math.abs(previousBalance-candidateAmount-candidateBalance)<0.011){
        chosen={token:txnToken,type:'expense',balance:candidateBalance};break outer;
       }
      }
     }
    }
    if(!chosen){
     if(ordered.length>=3){
      // Middle amount is the transaction; an extreme is the balance.
      chosen={token:ordered[1],balance:Math.abs(ordered[ordered.length-1].value)};
     }else if(ordered.length===2){
      chosen={token:ordered[0],balance:Math.abs(ordered[1].value)};
     }else{
      chosen={token:ordered[0],balance:null};
     }
    }
    amount=Math.abs(chosen.token.value);
    balance=chosen.balance;
    type=chosen.type||null;
    usedSegments.add(chosen.token.segmentIndex);
    for(const token of ordered)usedSegments.add(token.segmentIndex);
   }
   if(balance!==null&&Number.isFinite(balance))previousBalance=balance;
   if(!amount||amount<=0||amount>MAX_AMOUNT){skipped.invalidAmount++;continue;}
   let description;
   if(line.segments){
    // Drop segments that are only amounts/dates from the description.
    line.segments.forEach((segment,index)=>{
     const stripped=segment.str.replace(PDF_AMOUNT_PATTERN,'').replace(/[₪$€\s.,/-]/g,'');
     if(!stripped)usedSegments.add(index);
    });
    description=reconstructDescription(line.segments,usedSegments);
   }else{
    description=cleanDescription(text.replace(dateMatch[0],' ')
     .replace(PDF_AMOUNT_PATTERN,' ').replace(/[₪]/g,' ').replace(/\s+/g,' '));
   }
   if(description.length<2){skipped.other++;continue;}
   if(!type)type=INCOME_PATTERN.test(description)?'income':'expense';
   transactions.push({
    id:createId(),description,date,type,amount,
    category:guessCategory(description,{categories,learner,type}),
   });
  }
  return {transactions,skipped,layout:isCard?'card':'bank',
   invalidDateCount:skipped.invalidDate};
 }
 function parsePdfItems(items,options){
  return parsePdfLinesInternal(groupPdfItems(items),options);
 }
 function parsePdfLines(lines,options){
  const normalized=(Array.isArray(lines)?lines:[]).map(line=>
   typeof line==='string'?{text:line,segments:null}:line);
  return parsePdfLinesInternal(normalized,options);
 }

 return Object.freeze({
  DEFAULT_CATEGORIES,decodeStatementBytes,tokenizeDelimited,detectDelimiter,
  parseAmount,parseImportedDate,guessCategory,buildCategoryLearner,
  normalizeDescription,merchantKey,parseCsvStatement,
  groupPdfItems,parsePdfItems,parsePdfLines,
 });
});
