const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const source=fs.readFileSync(require.resolve('../business-mode.js'),'utf8');
const config=fs.readFileSync(require.resolve('../supabase-config.js'),'utf8');
const loader=fs.readFileSync(require.resolve('../js/runtime/feature-loader.js'),'utf8');

test('shared Business Mode is enabled through its authenticated access gate',()=>{
 assert.match(config,/MONEYTRACE_SHARED_BUSINESS_WORKSPACES_ENABLED=true/);
 assert.match(source,/const sharedWorkspacesEnabled=\(\)=>window\.MONEYTRACE_SHARED_BUSINESS_WORKSPACES_ENABLED===true/);
 assert.match(source,/if\(sharedWorkspacesEnabled\(\)\)return hydrateSharedWorkspace\(\)/);
});

test('shared workspace client and session load before Business Mode',()=>{
 const businessGroup=loader.slice(loader.indexOf('business:['),loader.indexOf('],',loader.indexOf('business:[')));
 assert.ok(businessGroup.indexOf('business-shared-workspaces.js')<businessGroup.indexOf('business-mode.js'));
 assert.ok(businessGroup.indexOf('business-shared-workspace-session.js')<businessGroup.indexOf('business-mode.js'));
});

test('company switching and creation use the business-scoped session manager',()=>{
 assert.match(source,/id="bizWorkspaceSelect"/);
 assert.match(source,/id="bizCreateWorkspace"/);
 assert.match(source,/session\.selectBusiness\(id\)/);
 assert.match(source,/session\.createBusiness\(name,'ILS',snapshot\)/);
 assert.match(source,/workspaceSelect=e\.target\.closest\('#bizWorkspaceSelect'\)/);
});

test('shared saves route through the business session and return before the legacy user-keyed table',()=>{
 const save=source.slice(source.indexOf('function save(){'),source.indexOf('function accountingLedgerRuntimeReady'));
 assert.ok(save.indexOf('session.save(snapshot)')>=0);
 assert.ok(save.indexOf('return;')<save.indexOf('localStorage.setItem(PROFILE()'));
 assert.match(source,/function writeLocalSnapshot\(\)[\s\S]*?sharedWorkspaceSession\.cacheKey/);
});

test('the old single-user accounting ledger never receives shared-business mutations',()=>{
 assert.match(source,/function accountingLedgerPostingAllowed\(\)\{[\s\S]*?if\(sharedWorkspaceModeActive\)return false/);
 assert.match(source,/function stageAccountingSource\(entry,sourceType\)\{\s*if\(sharedWorkspaceModeActive\)return null/);
 assert.match(source,/function accountingLedgerUiEnabled\(\)\{return !sharedWorkspaceModeActive/);
});

test('viewer access is read-only across forms, controls and accounting mutation actions',()=>{
 assert.match(source,/if\(sharedViewer\(\)\)\{applySharedWorkspaceSnapshot\(session\.state\.payload\);toast/);
 assert.match(source,/if\(sharedViewer\(\)&&f\.id!=='bizAsk'\)/);
 assert.match(source,/if\(sharedViewer\(\)\)\{render\(\);return\}/);
 assert.match(source,/sharedViewer\(\)&&e\.target\.closest\('#bizStartLegacyImport/);
 assert.match(source,/if\(sharedViewer\(\)&&!e\.target\.closest\('#bizDownloadConflict,#bizAccountingExport,#bizExport'\)\)/);
 assert.match(source,/sharedViewer\(\)\?'':'<button type="button" id="bizKeepLocalVersion"/);
});

test('shared conflicts resolve through the selected business RPC rather than the user-keyed workspace table',()=>{
 const local=source.slice(source.indexOf('async function keepLocalVersion'),source.indexOf('async function useCloudVersion'));
 const cloud=source.slice(source.indexOf('async function useCloudVersion'),source.indexOf('function renderDashboard'));
 assert.match(local,/session\.resolveConflict\('local'\)/);
 assert.match(cloud,/session\.resolveConflict\('cloud'\)/);
});

test('sign-in account changes discard the prior in-memory shared session before hydration',()=>{
 const handler=source.slice(source.indexOf("window.addEventListener('mt:user-ready'"),source.indexOf("document.addEventListener('submit'"));
 assert.ok(handler.indexOf('sharedWorkspaceSession=null')<handler.indexOf('hydrateCloud()'));
 assert.match(handler,/sharedWorkspaceUserId=null;sharedWorkspaceLoad=null;sharedWorkspaceModeActive=false/);
});

test('legacy handoff preserves conflicting local data until a user explicitly chooses a version',()=>{
 const session=fs.readFileSync(require.resolve('../business-shared-workspace-session.js'),'utf8');
 assert.match(session,/persistPending\(id,state\.pendingSnapshot,null\)/);
 assert.match(session,/state\.conflict=true/);
 assert.match(session,/async function resolveConflict\(choice\)/);
 assert.match(session,/if\(choice==='local'\)/);
 assert.match(session,/if\(choice==='cloud'\)/);
});

test('backup restoration writes into the selected shared company only for writers without a pending conflict',()=>{
 const handler=source.slice(source.indexOf("window.addEventListener('mt:backup-restored'"),source.indexOf('function queueCloudSave'));
 assert.ok(handler.indexOf('if(sharedViewer())')<handler.indexOf('read();'));
 assert.ok(handler.indexOf('if(cloudConflict||sharedWorkspaceSession.state.conflict)')<handler.indexOf('read();'));
 assert.match(handler,/applySharedWorkspaceSnapshot\(sharedWorkspaceSession\.state\.payload\)/);
 assert.match(handler,/הגיבוי שיובא נשאר שמור במכשיר/);
 assert.match(handler,/read\(\);\s*save\(\);return/);
});
