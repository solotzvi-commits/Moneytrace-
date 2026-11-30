const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const migration=fs.readFileSync(require.resolve('../supabase/migrations/20261130190000_business_accounting_reversal_date.sql'),'utf8');
const client=fs.readFileSync(require.resolve('../business-accounting-ledger.js'),'utf8');

test('dated reversal RPC validates and persists the requested reversal date',()=>{
 assert.match(migration,/function public\.mt_reverse_journal_entry_on_date\(/);
 assert.match(migration,/p_reversal_date date/);
 assert.match(migration,/p_reversal_date is null or p_reversal_date in \('infinity'::date,'-infinity'::date\)/);
 assert.match(migration,/'reversal_date',p_reversal_date/);
 assert.match(migration,/values\s*\(\s*p_business_id,p_reversal_date,/);
 assert.match(migration,/revoke all on function public\.mt_reverse_journal_entry_on_date/);
 assert.match(migration,/grant execute on function public\.mt_reverse_journal_entry_on_date/);
});

test('relational ledger client passes the reversal date to the date-preserving RPC',()=>{
 assert.match(client,/mt_reverse_journal_entry_on_date/);
 assert.match(client,/p_reversal_date:reversalDate/);
});
