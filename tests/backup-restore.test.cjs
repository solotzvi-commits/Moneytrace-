const test=require('node:test');
const assert=require('node:assert/strict');
const {create,parse,preview,apply,FORMAT,VERSION}=require('../backup-restore.js');

class MemoryStorage{
 constructor(values={}){this.values=new Map(Object.entries(values).map(([key,value])=>[key,String(value)]))}
 getItem(key){return this.values.has(key)?this.values.get(key):null}
 setItem(key,value){this.values.set(key,String(value))}
 removeItem(key){this.values.delete(key)}
}
const tx=[{id:'mt_user-a_1',description:'Consulting',category:'Income',date:'2026-11-05',type:'income',amount:1250.5}];

test('versioned full export restores transactions, settings and Business Mode data',()=>{
 const original=new MemoryStorage({
  'moneytrace_transactions_v1_user_user-a':JSON.stringify(tx),
  moneytrace_budgets_v1:JSON.stringify({'2026-11':{Food:500}}),
  mt_month_limit:'9000',
  'moneytrace_business_profile_v1_user_user-a':JSON.stringify({name:'Studio',type:'freelance'}),
  'moneytrace_business_data_v1_user_user-a':JSON.stringify({customers:[{id:'c1',name:'Client'}],entries:[]}),
  'moneytrace_preferences_v1_user_user-a':JSON.stringify({theme:'dark'}),
  'moneytrace_preferences_v1_user-a':JSON.stringify({theme:'light',currency:'USD'}),
  'moneytrace_workspace_v1_user-a':'business',
  moneytrace_ui_language_v1:'en'
 });
 const backup=create(original,'user-a');
 assert.deepEqual({format:backup.format,version:backup.version},{format:FORMAT,version:VERSION});
 const target=new MemoryStorage({'moneytrace_business_data_v1_user_user-a':JSON.stringify({customers:[{id:'existing'}]})});
 const parsed=parse(JSON.stringify(backup),'user-a'),summary=preview(parsed,target);
 assert.equal(summary.counts.personalTransactions,1);
 assert.ok(summary.counts.settings>=2);
 assert.ok(summary.counts.businessRecords>=2);
 assert.ok(summary.overwrites.includes('moneytrace_business_data_v1_user_user-a'));
 apply(parsed,target);
 assert.deepEqual(JSON.parse(target.getItem('moneytrace_transactions_v1_user_user-a')),tx);
 assert.deepEqual(JSON.parse(target.getItem('moneytrace_business_data_v1_user_user-a')).customers,[{id:'c1',name:'Client'}]);
 assert.equal(target.getItem('mt_month_limit'),'9000');
 assert.deepEqual(JSON.parse(target.getItem('moneytrace_preferences_v1_user-a')),{theme:'light',currency:'USD'});
 assert.equal(target.getItem('moneytrace_workspace_v1_user-a'),'business');
 assert.equal(target.getItem('moneytrace_ui_language_v1'),'en');
});

test('malformed backup data is rejected before any existing value changes',()=>{
 const target=new MemoryStorage({'moneytrace_transactions_v1_user_user-a':JSON.stringify(tx),mt_month_limit:'123'});
 const before=[...target.values];
 assert.throws(()=>parse({format:FORMAT,version:VERSION,data:{storage:{
  'moneytrace_transactions_v1_user_user-a':JSON.stringify([{...tx[0],date:'2026-02-30'}]),
  mt_month_limit:'999'
 }}},'user-a'),/invalid transaction/i);
 assert.deepEqual([...target.values],before);
 assert.throws(()=>parse('{not json','user-a'),/not valid JSON/i);
});

test('unsupported backup versions fail clearly',()=>{
 assert.throws(()=>parse({format:FORMAT,version:99,data:{storage:{}}},'user-a'),/not supported/i);
 assert.throws(()=>parse({format:'MONEYTRACE_FULL_BACKUP',version:2,data:{}},'user-a'),/not supported/i);
});

test('older full and personal transaction backup formats remain restorable',()=>{
 const full=parse({format:'MONEYTRACE_FULL_BACKUP',version:1,userId:'user-a',data:{
  'moneytrace_transactions_v1_user_user-a':tx,
  'moneytrace_business_data_v1_user_user-a':{customers:[],entries:[]},
  mt_month_limit:'5000'
 }},'user-a');
 assert.equal(full.storage['moneytrace_transactions_v1_user_user-a'].length,1);
 const personal=parse({app:'MONEYTRACE',version:3,transactions:tx,preferences:{mt_bank_balance:'1400'}},'user-a');
 assert.equal(personal.storage['moneytrace_transactions_v1_user_user-a'].length,1);
 assert.equal(personal.storage.mt_bank_balance,'1400');
});

test('account switching does not import another account pending cloud revision metadata',()=>{
 const parsed=parse({format:FORMAT,version:VERSION,userId:'local',data:{storage:{
  'moneytrace_business_data_v1_user_local':{customers:[],entries:[]},
  'moneytrace_business_pending_sync_v1_user_local':{version:1,baseRevision:0,snapshot:{profile:null,data:{customers:[]}}}
 } }},'user-a');
 assert.ok(parsed.storage['moneytrace_business_data_v1_user_user-a']);
 assert.equal(parsed.storage['moneytrace_business_pending_sync_v1_user_user-a'],undefined);
});

test('restore writes only included keys and retains unrelated existing data',()=>{
 const target=new MemoryStorage({
  'moneytrace_transactions_v1_user_user-a':JSON.stringify([{...tx[0],id:'current'}]),
  'moneytrace_business_data_v1_user_user-a':JSON.stringify({customers:[{id:'keep'}]}),
  mt_month_limit:'1000',unrelated_secret:'preserved'
 });
 const parsed=parse({app:'MONEYTRACE',version:3,transactions:tx,preferences:{mt_month_limit:'2000'}},'user-a');
 apply(parsed,target);
 assert.equal(JSON.parse(target.getItem('moneytrace_transactions_v1_user_user-a'))[0].id,tx[0].id);
 assert.equal(target.getItem('mt_month_limit'),'2000');
 assert.deepEqual(JSON.parse(target.getItem('moneytrace_business_data_v1_user_user-a')),{customers:[{id:'keep'}]});
 assert.equal(target.getItem('unrelated_secret'),'preserved');
});
