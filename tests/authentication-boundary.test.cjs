const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const transactions=fs.readFileSync(path.join(root,'supabase/migrations/20261108000000_personal_data_foundation.sql'),'utf8');
const settings=fs.readFileSync(path.join(root,'supabase/migrations/20261109002219_add_user_financial_settings_sync.sql'),'utf8');

test('unauthenticated startup has no demo or legacy unscoped financial cache',()=>{
 assert.match(app,/let KEY=null;/);
 assert.match(app,/let transactions=\[\];let isDemo=false;/);
 assert.doesNotMatch(app,/const demo=\[/);
 assert.match(html,/id="mainApp" style="display:none"/);
});

test('the app shell only opens after an authenticated cloud session is ready',()=>{
 assert.match(app,/function hasAuthenticatedCloudSession\(\)\{return Boolean\(window\.mtUser\?\.id&&window\.mtCloudSyncEnabled\)\}/);
 assert.match(app,/function requireAuthenticatedAccess\(\)\{if\(hasAuthenticatedCloudSession\(\)\)return true;/);
 assert.match(app,/function showApp\(\)\{if\(!window\.mtUser\?\.id\|\|!window\.mtCloudSyncEnabled\)/);
 assert.match(app,/function go\(view\)\{if\(!requireAuthenticatedAccess\(\)\)return;/);
});

test('financial writes, transaction entry, imports and backups require authentication',()=>{
 assert.match(app,/function save\(\)\{\s*if\(!requireAuthenticatedAccess\(\)\)return false;/);
 assert.match(app,/function openModal\(\)\{if\(!requireAuthenticatedAccess\(\)\)return;/);
 assert.match(app,/transactionForm'\)\.addEventListener\('submit',e=>\{e\.preventDefault\(\);if\(!requireAuthenticatedAccess\(\)\)return;/);
 assert.match(app,/function showImportReview\(rows,source,invalidDateCount\)\{\s*if\(!requireAuthenticatedAccess\(\)\)return;/);
 assert.match(app,/backupJson'\)\.addEventListener\('click',\(\)=>\{\s*if\(!requireAuthenticatedAccess\(\)\)return;/);
 assert.match(app,/backupInput'\)\.addEventListener\('change',async e=>\{\s*if\(!requireAuthenticatedAccess\(\)\)/);
});

test('personal transactions are protected by authenticated-only row-level security',()=>{
 assert.match(transactions,/alter table public\.transactions enable row level security/);
 for(const action of ['select','insert','update','delete'])assert.match(transactions,new RegExp('for '+action+' to authenticated'));
 assert.match(transactions,/auth\.uid\(\) = user_id/);
 assert.match(transactions,/revoke all on table public\.transactions from public, anon, authenticated/);
 assert.match(transactions,/grant select, insert, update, delete on table public\.transactions to authenticated/);
});

test('financial settings are protected by authenticated-only row-level security',()=>{
 assert.match(settings,/alter table public\.user_financial_settings enable row level security/);
 for(const action of ['select','insert','update'])assert.match(settings,new RegExp('for '+action+'\\s+to authenticated'));
 assert.match(settings,/auth\.uid\(\) = user_id/);
 assert.match(settings,/revoke all on table public\.user_financial_settings from public, anon, authenticated/);
});
