const test=require('node:test');
const assert=require('node:assert/strict');
const {parse,preview,apply,FORMAT,VERSION}=require('../backup-restore.js');

class MemoryStorage{
 constructor(values={}){this.values=new Map(Object.entries(values).map(([key,value])=>[key,String(value)]))}
 getItem(key){return this.values.has(key)?this.values.get(key):null}
 setItem(key,value){this.values.set(key,String(value))}
 removeItem(key){this.values.delete(key)}
}
const tx={id:'mt_user-a_1',description:'Consulting',category:'Income',date:'2026-11-05',type:'income',amount:1250.5};
const backupWith=storage=>({format:FORMAT,version:VERSION,userId:'user-a',data:{storage}});
const txKey='moneytrace_transactions_v1_user_user-a';
const bizKey='moneytrace_business_data_v1_user_user-a';

test('duplicate transaction ids and coercive amounts are rejected',()=>{
 assert.throws(()=>parse(backupWith({[txKey]:[tx,{...tx,description:'Copy'}]}),'user-a'),/duplicate transactions/i);
 for(const amount of [true,'0x10','1e3',' 12 ','',null,[],{}])
  assert.throws(()=>parse(backupWith({[txKey]:[{...tx,amount}]}),'user-a'),/invalid transaction/i,`amount ${JSON.stringify(amount)}`);
 // Numeric strings from older backups remain valid.
 assert.equal(parse(backupWith({[txKey]:[{...tx,amount:'1250.50'}]}),'user-a').storage[txKey].length,1);
 assert.throws(()=>parse(backupWith({[txKey]:[{...tx,id:{evil:1}}]}),'user-a'),/invalid transaction/i);
 assert.throws(()=>parse(backupWith({[txKey]:[{...tx,description:'bad\u0007bell'}]}),'user-a'),/invalid transaction/i);
});

test('oversized and deeply nested backups are rejected before parsing work explodes',()=>{
 assert.throws(()=>parse(' '.repeat(10*1024*1024+1),'user-a'),/larger than supported/i);
 let deep={customers:[]},cursor=deep;
 for(let i=0;i<30;i++){cursor.nested={};cursor=cursor.nested}
 assert.throws(()=>parse(backupWith({[bizKey]:deep}),'user-a'),/nested or large/i);
 assert.throws(()=>parse(backupWith({[bizKey]:{customers:[{id:'c1',notes:'x'.repeat(20001)}]}}),'user-a'),/text beyond/i);
 const cyclic={customers:[]};cyclic.self=cyclic;
 assert.throws(()=>parse(backupWith({[bizKey]:cyclic}),'user-a'),/nested or large|unsupported/i);
});

test('prototype-polluting keys anywhere in nested data are rejected',()=>{
 const polluted=JSON.parse('{"customers":[{"id":"c1","__proto__":{"polluted":true}}]}');
 assert.throws(()=>parse(backupWith({[bizKey]:polluted}),'user-a'),/invalid field name/i);
 assert.equal({}.polluted,undefined);
 assert.throws(()=>parse(backupWith({[txKey]:[{...tx,constructor:{prototype:{}}}]}),'user-a'),/invalid field name/i);
});

test('business collections, profile and pending-sync shapes are validated',()=>{
 assert.throws(()=>parse(backupWith({[bizKey]:{customers:'not-a-list'}}),'user-a'),/malformed Business Mode data/i);
 assert.throws(()=>parse(backupWith({[bizKey]:{invoices:[42]}}),'user-a'),/malformed Business Mode data/i);
 assert.throws(()=>parse(backupWith({[bizKey]:{revision:-1}}),'user-a'),/malformed Business Mode data/i);
 // Unknown future fields stay allowed within structural caps.
 assert.ok(parse(backupWith({[bizKey]:{customers:[{id:'c1'}],futureField:{a:1}}}),'user-a').storage[bizKey]);
 const profileKey='moneytrace_business_profile_v1_user_user-a';
 assert.throws(()=>parse(backupWith({[profileKey]:{name:'Studio',vat:180}}),'user-a'),/malformed Business Mode profile/i);
 assert.throws(()=>parse(backupWith({[profileKey]:{name:'Studio',modules:'all'}}),'user-a'),/malformed Business Mode profile/i);
 assert.ok(parse(backupWith({[profileKey]:{name:'סטודיו',type:'freelance',vat:18,modules:['invoices']}}),'user-a').storage[profileKey]);
 const pendingKey='moneytrace_business_pending_sync_v1_user_user-a';
 assert.throws(()=>parse(backupWith({[pendingKey]:{version:1,baseRevision:-2,snapshot:{data:{customers:'x'}}}}),'user-a'),/malformed/i);
 assert.ok(parse(backupWith({[pendingKey]:{version:1,baseRevision:3,snapshot:{profile:{name:'S',vat:18},data:{customers:[],entries:[]}}}}),'user-a').storage[pendingKey]);
});

test('user-scoped preferences/workspace and falsy invalid fields are validated',()=>{
 assert.throws(()=>parse(backupWith({'moneytrace_preferences_v1_user_user-a':{theme:0}}),'user-a'),/invalid app preferences/i);
 assert.throws(()=>parse(backupWith({'moneytrace_preferences_v1_user-a':{currency:false}}),'user-a'),/invalid app preferences/i);
 assert.throws(()=>parse(backupWith({'moneytrace_workspace_v1_user_user-a':'admin'}),'user-a'),/invalid workspace/i);
 assert.ok(parse(backupWith({'moneytrace_workspace_v1_user_user-a':'both'}),'user-a').storage['moneytrace_workspace_v1_user_user-a']);
});

test('budgets, goals and savings ledger entries are deep-validated',()=>{
 const months={};for(let i=0;i<241;i++)months[`${2000+Math.floor(i/12)}-${String(i%12+1).padStart(2,'0')}`]={Food:100};
 assert.throws(()=>parse(backupWith({moneytrace_budgets_v1:months}),'user-a'),/malformed budget/i);
 assert.throws(()=>parse(backupWith({moneytrace_budgets_v1:{'2026-11':{Food:true}}}),'user-a'),/invalid budget value/i);
 assert.throws(()=>parse(backupWith({moneytrace_goals_v1:[{id:'g1',name:'Trip',target:1000},{id:'g1',name:'Copy',target:5}]}),'user-a'),/invalid savings goal/i);
 assert.throws(()=>parse(backupWith({moneytrace_goals_v1:[{name:'Trip',target:'1e3'}]}),'user-a'),/invalid savings goal/i);
 assert.ok(parse(backupWith({moneytrace_goals_v1:[{id:'g1',name:'טיול',target:1000,saved:250}]}),'user-a').storage.moneytrace_goals_v1);
 assert.throws(()=>parse(backupWith({moneytrace_savings_ledger_v1:[{week:'2026-02-30',total:10,changes:[]}]}),'user-a'),/malformed savings ledger/i);
 assert.throws(()=>parse(backupWith({moneytrace_savings_ledger_v1:[{week:'2026-11-02',total:-5,changes:[]}]}),'user-a'),/malformed savings ledger/i);
 assert.ok(parse(backupWith({moneytrace_savings_ledger_v1:[{week:'2026-11-02',total:42,changes:[{name:'Food',amount:42,suggestion:'Cook'}]}]}),'user-a').storage.moneytrace_savings_ledger_v1);
 assert.throws(()=>parse(backupWith({mt_month_limit:true}),'user-a'),/invalid financial setting/i);
});

test('backup metadata must match the shapes create() writes',()=>{
 assert.throws(()=>parse({format:FORMAT,version:VERSION,userId:{id:'user-a'},data:{storage:{mt_month_limit:'5'}}},'user-a'),/account metadata is invalid/i);
 assert.throws(()=>parse({format:FORMAT,version:VERSION,userId:'user a',data:{storage:{mt_month_limit:'5'}}},'user-a'),/account metadata is invalid/i);
 assert.throws(()=>parse({...backupWith({mt_month_limit:'5'}),createdAt:'not-a-date'},'user-a'),/creation date is invalid/i);
 assert.ok(parse({...backupWith({mt_month_limit:'5'}),createdAt:'2026-12-18T10:00:00.000Z'},'user-a'));
});

test('apply and preview re-validate hand-built objects instead of trusting parse',()=>{
 const target=new MemoryStorage({mt_month_limit:'100'});
 assert.throws(()=>apply({storage:{evil_key:'x',mt_month_limit:'999'}},target),/unsupported data field/i);
 assert.throws(()=>apply({storage:{[txKey]:[{...tx,amount:-1}]}},target),/invalid transaction/i);
 assert.throws(()=>preview({storage:{[bizKey]:{customers:'x'}}},target),/malformed Business Mode data/i);
 assert.equal(target.getItem('mt_month_limit'),'100');
 assert.equal(target.getItem('evil_key'),null);
});

test('a write that lands then throws is still rolled back',()=>{
 class FlakyStorage extends MemoryStorage{
  setItem(key,value){super.setItem(key,value);if(key==='mt_bank_balance')throw new Error('quota')}
 }
 const target=new FlakyStorage({mt_month_limit:'100',mt_bank_balance:'50'});
 const parsed=parse(backupWith({mt_month_limit:'200',mt_bank_balance:'75'}),'user-a');
 assert.throws(()=>apply(parsed,target),/could not be completed/i);
 assert.equal(target.getItem('mt_month_limit'),'100');
 assert.equal(target.getItem('mt_bank_balance'),'50');
});
