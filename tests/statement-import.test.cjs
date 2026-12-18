const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const imp=require('../statement-import.js');
const review=require('../transaction-import-review.js');
let seq=0;
const opts=(extra={})=>({createId:()=>'id-'+(++seq),...extra});

test('bank CSV: preamble rows, semicolon delimiter, debit/credit/balance columns',()=>{
 const csv=[
  'בנק לדוגמה;דף חשבון',
  'מספר חשבון;123456',
  'מתאריך;01/12/2026;עד תאריך;31/12/2026',
  '',
  'תאריך;תאריך ערך;תיאור;אסמכתא;חובה;זכות;יתרה',
  '02/12/2026;02/12/2026;שופרסל דיל;1001;234.50;;5,000.00',
  '03/12/2026;03/12/2026;משכורת חודשית;1002;;12,000.00;17,000.00',
  '04/12/2026;04/12/2026;חברת החשמל;1003;310.20;;16,689.80',
  'סה"כ;;;;544.70;12,000.00;',
 ].join('\n');
 const result=imp.parseCsvStatement(csv,opts());
 assert.equal(result.layout,'bank');
 assert.equal(result.delimiter,';');
 assert.equal(result.headerRowIndex,4);
 assert.equal(result.transactions.length,3);
 assert.deepEqual(result.transactions.map(t=>[t.description,t.type,t.amount,t.category]),[
  ['שופרסל דיל','expense',234.5,'אוכל'],
  ['משכורת חודשית','income',12000,'משכורת'],
  ['חברת החשמל','expense',310.2,'חשבונות'],
 ]);
 assert.equal(result.skipped.footer,1);
});

test('card CSV: positive charges are expenses, negative and זיכוי rows are refunds',()=>{
 const csv=[
  'ישראכרט - פירוט חיובים',
  'שם בית עסק,תאריך עסקה,מועד חיוב,סכום עסקה,קטגוריה',
  'NETFLIX.COM,05/12/2026,10/12/2026,54.90,',
  'שופרסל,06/12/2026,10/12/2026,412.30,',
  'זיכוי שופרסל,07/12/2026,10/12/2026,-50.00,',
  'החזר אמזון,08/12/2026,10/12/2026,-120.00,',
 ].join('\n');
 const result=imp.parseCsvStatement(csv,opts());
 assert.equal(result.layout,'card');
 assert.deepEqual(result.transactions.map(t=>[t.type,t.amount,t.date]),[
  ['expense',54.9,'2026-12-05'],
  ['expense',412.3,'2026-12-06'],
  ['income',50,'2026-12-07'],
  ['income',120,'2026-12-08'],
 ]);
 assert.equal(result.transactions[0].category,'מנויים');
});

test('windows-1255 Hebrew CSV bytes decode correctly; UTF-8 BOM still works',()=>{
 const text='תאריך,תיאור,סכום\n02/12/2026,שופרסל,-100.50\n03/12/2026,משכורת,5000';
 // Encode as Windows-1255 (Hebrew block maps to 0xE0-0xFA).
 const bytes=new Uint8Array([...text].map(ch=>{
  const code=ch.codePointAt(0);
  if(code>=0x05D0&&code<=0x05EA)return 0xE0+(code-0x05D0);
  return code<128?code:0x3F;
 }));
 assert.match(imp.decodeStatementBytes(bytes),/שופרסל/);
 const result=imp.parseCsvStatement(bytes,opts());
 assert.equal(result.transactions.length,2);
 assert.equal(result.transactions[0].description,'שופרסל');
 assert.equal(result.transactions[0].type,'expense');
 assert.equal(result.transactions[1].type,'income');
 const bom=new Uint8Array([0xEF,0xBB,0xBF,...new TextEncoder().encode(text)]);
 assert.equal(imp.parseCsvStatement(bom,opts()).transactions.length,2);
});

test('quoted fields with embedded commas/newlines and tab-delimited files',()=>{
 const csv='תאריך,תיאור,סכום\n02/12/2026,"קפה, מאפה\nושתייה",-45.00\n03/12/2026,"אמר ""שלום""",-10';
 const result=imp.parseCsvStatement(csv,opts());
 assert.equal(result.transactions.length,2);
 assert.match(result.transactions[0].description,/קפה, מאפה/);
 assert.match(result.transactions[1].description,/אמר "שלום"/);
 const tsv='תאריך\tתיאור\tסכום\n02/12/2026\tדלק פז\t-200';
 const tabbed=imp.parseCsvStatement(tsv,opts());
 assert.equal(tabbed.delimiter,'\t');
 assert.equal(tabbed.transactions[0].category,'תחבורה');
 assert.equal(tabbed.transactions[0].amount,200);
});

test('amount formats: parentheses, trailing minus, decimal comma, currency',()=>{
 assert.equal(imp.parseAmount('(1,234.56)'),-1234.56);
 assert.equal(imp.parseAmount('123.45-'),-123.45);
 assert.equal(imp.parseAmount('1.234,56'),1234.56);
 assert.equal(imp.parseAmount('123,45'),123.45);
 assert.equal(imp.parseAmount('₪1,234.56'),1234.56);
 assert.equal(imp.parseAmount('1 234.56 ש"ח'),1234.56);
 assert.equal(imp.parseAmount('$99.90'),99.9);
 assert.equal(imp.parseAmount('+500'),500);
 assert.equal(imp.parseAmount(''),null);
 assert.equal(imp.parseAmount('abc'),null);
 assert.equal(imp.parseAmount('0'),0);
});

test('dates: 2-digit years, dotted, ISO, and date+time cells',()=>{
 assert.equal(imp.parseImportedDate('31/12/26'),'2026-12-31');
 assert.equal(imp.parseImportedDate('31.12.2026'),'2026-12-31');
 assert.equal(imp.parseImportedDate('2026-12-31'),'2026-12-31');
 assert.equal(imp.parseImportedDate('31/12/2026 14:05'),'2026-12-31');
 assert.equal(imp.parseImportedDate('31/02/2026'),null);
 const csv='תאריך,תיאור,סכום\n31/12/26,שופרסל,-10\n31/02/2026,שגוי,-10\nלא תאריך,שגוי,-10\n01/01/2027,,0';
 const result=imp.parseCsvStatement(csv,opts());
 assert.equal(result.transactions.length,1);
 assert.equal(result.transactions[0].date,'2026-12-31');
 assert.equal(result.skipped.invalidDate,2);
});

test('footer/total rows skipped and invalid amounts counted',()=>{
 const csv=[
  'תאריך,תיאור,חובה,זכות,יתרה',
  '02/12/2026,שופרסל,100,,900',
  '03/12/2026,סכום שגוי,abc,,900',
  'סך הכל,,100,,',
  'יתרה לסגירה,,,,900',
 ].join('\n');
 const result=imp.parseCsvStatement(csv,opts());
 assert.equal(result.transactions.length,1);
 assert.equal(result.skipped.footer,2);
 assert.equal(result.skipped.invalidAmount,1);
});

test('categorization: learned merchant beats rules, rules hit, unknown falls back',()=>{
 const existing=[
  {description:'שופרסל דיל 123',category:'קניות',type:'expense',amount:10,date:'2026-11-01'},
  {description:'שופרסל דיל 456',category:'קניות',type:'expense',amount:20,date:'2026-11-02'},
  {description:'שופרסל דיל',category:'אוכל',type:'expense',amount:30,date:'2026-11-03'},
 ];
 assert.equal(imp.guessCategory('שופרסל דיל 789',{existingTransactions:existing,type:'expense'}),'קניות');
 assert.equal(imp.guessCategory('סופר פארם',{type:'expense'}),'בריאות');
 assert.equal(imp.guessCategory('ארנונה עיריית תל אביב',{type:'expense'}),'חשבונות');
 assert.equal(imp.guessCategory('משיכת מזומן כספומט',{type:'expense'}),'אחר');
 assert.equal(imp.guessCategory('משהו לא מוכר',{type:'expense'}),'אחר');
 assert.equal(imp.guessCategory('שופרסל',{explicitCategory:'בילויים',existingTransactions:existing,type:'expense'}),'בילויים');
 assert.equal(imp.guessCategory('שופרסל',{explicitCategory:'לא קיים',type:'expense'}),'אוכל');
});

test('PDF items: header columns assign debit/credit/balance, balance is not the amount',()=>{
 const seg=(str,x,y=700,page=1)=>({str,x,y,width:str.length*5,page});
 const items=[
  seg('תאריך',520),seg('תיאור',400),seg('חובה',250),seg('זכות',160),seg('יתרה',60),
  seg('02/12/2026',520,680),seg('שופרסל',400,680),seg('234.50',250,680),seg('5,000.00',60,680),
  seg('03/12/2026',520,660),seg('משכורת',400,660),seg('12,000.00',160,660),seg('17,000.00',60,660),
 ];
 const result=imp.parsePdfItems(items,opts());
 assert.equal(result.transactions.length,2);
 assert.deepEqual(result.transactions.map(t=>[t.description,t.type,t.amount]),[
  ['שופרסל','expense',234.5],
  ['משכורת','income',12000],
 ]);
});

test('PDF lines: 3-amount line picks the transaction, not the running balance',()=>{
 const result=imp.parsePdfLines([
  '02/12/2026 שופרסל דיל 1001 234.50 5,000.00',
  '03/12/2026 חברת החשמל 1002 310.20 4,689.80',
 ],opts());
 assert.equal(result.transactions.length,2);
 assert.equal(result.transactions[0].amount,234.5);
 assert.equal(result.transactions[1].amount,310.2);
 assert.equal(result.transactions[1].type,'expense');
});

test('PDF RTL segment order: Hebrew description reconstructed right-to-left',()=>{
 const seg=(str,x,y=700)=>({str,x,y,width:str.length*5,page:1});
 const items=[
  seg('תאריך',520),seg('תיאור',400),seg('חובה',200),seg('יתרה',60),
  // Visual order left-to-right: balance, amount, "דיל", "שופרסל", date.
  // Reading order (RTL) is "שופרסל דיל".
  seg('5,000.00',60,680),seg('234.50',200,680),seg('דיל',330,680),seg('שופרסל',400,680),seg('02/12/2026',520,680),
 ];
 const result=imp.parsePdfItems(items,opts());
 assert.equal(result.transactions.length,1);
 assert.equal(result.transactions[0].description,'שופרסל דיל');
 assert.equal(result.transactions[0].amount,234.5);
});

test('PDF y-tolerance grouping keeps slightly offset segments on one line',()=>{
 const seg=(str,x,y)=>({str,x,y,width:str.length*5,page:1});
 const items=[
  seg('תאריך',520,700),seg('תיאור',400,701),seg('חובה',200,699),seg('יתרה',60,700),
  seg('02/12/2026',520,680),seg('שופרסל',400,681.5),seg('100.00',200,679),seg('900.00',60,680),
 ];
 const result=imp.parsePdfItems(items,opts());
 assert.equal(result.transactions.length,1);
 assert.equal(result.transactions[0].amount,100);
});

test('re-import dedupe still works through createReview with parsed rows',()=>{
 const csv='תאריך,תיאור,סכום\n02/12/2026,שופרסל,-100.50\n03/12/2026,קפה ארומה,-18';
 const first=imp.parseCsvStatement(csv,opts()).transactions;
 const second=imp.parseCsvStatement(csv,opts()).transactions;
 const result=review.createReview(second,first);
 assert.equal(result.duplicateCount,2);
 assert.deepEqual(result.items.map(item=>item.selected),[false,false]);
});

test('app wiring uses the statement import module and keeps PDF.js lazy',()=>{
 const app=fs.readFileSync(require.resolve('../app.js'),'utf8');
 const index=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const worker=fs.readFileSync(require.resolve('../sw.js'),'utf8');
 assert.match(app,/MoneytraceStatementImport\.parseCsvStatement/);
 assert.match(app,/MoneytraceStatementImport\.parsePdfItems/);
 assert.match(app,/arrayBuffer\(\)/);
 assert.match(index,/<script src="statement-import\.js"><\/script>\s*<script src="device-data-wipe\.js"><\/script>\s*<script src="app\.js"><\/script>/);
 assert.match(worker,/'\.\/statement-import\.js'/);
 assert.match(app,/mtLoadPdf/);
});
