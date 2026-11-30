const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const business=fs.readFileSync(require.resolve('../business-mode.js'),'utf8');

test('Business Mode shows distinct local, syncing, synced, paused, and conflict states',()=>{
 assert.match(business,/function renderSyncStatus\(\)/);
 assert.match(business,/aria-live="polite"/);
 for(const state of ['conflict','syncing','synced','ready','paused','local'])assert.match(business,new RegExp("'"+state+"'"));
 assert.match(business,/root\.innerHTML=renderSyncStatus\(\)/);
});

test('every business screen keeps sync status visible and describes server acknowledgement accurately',()=>{
 assert.match(business,/root\.innerHTML=renderSyncStatus\(\)\+renderSharedBusinessSwitcher\(\)\+`/);
 assert.match(business,/העדכון האחרון אושר על ידי הענן/);
 assert.match(business,/changes preserved|local changes saved/);
});

test('cloud recovery is owner-scoped and does not discard the local snapshot before a valid cloud payload is loaded',()=>{
 const useCloud=business.slice(business.indexOf('async function useCloudVersion()'),business.indexOf('function renderDashboard()'));
 assert.match(useCloud,/\.eq\('user_id',userId\)/);
 assert.ok(useCloud.indexOf('if(!row?.payload)throw')<useCloud.indexOf('writeLocalSnapshot()'));
 assert.ok(useCloud.indexOf('writeLocalSnapshot()')<useCloud.indexOf('localStorage.removeItem(PENDING(userId))'));
 assert.match(useCloud,/generation!==cloudGeneration\|\|window\.mtUser\?\.id!==userId/);
});

test('recovery choices fetch the latest revision and require explicit confirmation before resolving a conflict',()=>{
 const keepLocal=business.slice(business.indexOf('async function keepLocalVersion()'),business.indexOf('async function useCloudVersion()'));
 assert.match(keepLocal,/if\(!confirm\(/);
 assert.match(keepLocal,/\.eq\('user_id',userId\)/);
 assert.match(keepLocal,/cloudRevision=Number\(row\?\.revision\|\|0\)/);
 assert.match(keepLocal,/createPending\(snapshot,cloudRevision\)/);
});

test('failed business uploads preserve the freshest account-scoped local state and only report synced after acknowledgement',()=>{
 const queue=business.slice(business.indexOf('function queueCloudSave'),business.indexOf('async function hydrateCloud'));
 assert.match(queue,/if\(result\.error\)throw result\.error/);
 assert.match(queue,/if\(!result\.data\)throw/);
 assert.match(queue,/const latest=snapshotFor\(userId\)/);
 assert.match(queue,/persistPending\(userId,latest/);
 assert.ok(queue.indexOf('cloudRevision=Number(result.data.revision)')<queue.indexOf('cloudStatus=guards?.parsePending'));
});

test('legacy local business data is preserved as a conflict when it differs from the cloud snapshot',()=>{
 const hydrate=business.slice(business.indexOf('async function hydrateCloud()'),business.indexOf('function toast('));
 assert.match(hydrate,/hasWorkspaceData\(localSnapshot\)&&JSON\.stringify\(localSnapshot\)!==JSON\.stringify\(remoteSnapshot\)/);
 assert.ok(hydrate.indexOf('localStorage.setItem(PENDING(userId),JSON.stringify(legacyPending))')<hydrate.indexOf('profile=remoteSnapshot.profile'));
 assert.match(hydrate,/cloudConflict=true;cloudStatus='Conflict — local and cloud copies preserved'/);
});

test('changed browser scripts parse successfully',()=>{
 for(const path of ['../app.js','../features.js','../profile-settings.js','../business-mode.js','../business-shared-workspace-client.js','../business-cloud-sync-guards.js','../business-accounting-cloud.js','../business-accounting-ledger.js','../business-accounting-legacy-import.js','../csv-safety.js','../date-validation.js','../sw.js']){
  new vm.Script(fs.readFileSync(require.resolve(path),'utf8'),{filename:path});
 }
});

test('shared Business Mode stays off unless explicitly enabled and retains legacy user storage keys',()=>{
 assert.match(business,/window\.MONEYTRACE_SHARED_BUSINESS_WORKSPACES_ENABLED===true/);
 assert.match(business,/moneytrace_business_profile_v1_user_/);
 assert.match(business,/moneytrace_business_data_v1_user_/);
 assert.match(business,/moneytrace_business_profile_v2_user_\$\{userId\|\|'local'\}_business_/);
 assert.match(business,/moneytrace_business_data_v2_user_\$\{userId\|\|'local'\}_business_/);
 assert.match(business,/moneytrace_business_pending_sync_v2_user_/);
 assert.match(business,/legacyPendingKey\(userId\)/);
});
test('shared workspace sync is business-scoped and uses compare-and-swap RPC writes',()=>{
 const save=business.slice(business.indexOf('async function queueSharedCloudSave'),business.indexOf('async function loadSharedTeam'));
 assert.match(save,/saveWorkspace\(window\.mtSupabase,businessId,snapshot,cloudRevision,role\)/);
 assert.match(save,/sharedBusinessId===businessId/);
 assert.match(save,/error\?\.code==='40001'/);
 assert.match(business,/initializeLegacyWorkspace\(client,sharedBusinessId,sharedBusinessRole\)/);
});
test('shared workspace bootstrap waits for old owner sync and refuses unresolved legacy pending data',()=>{
 const hydrate=business.slice(business.indexOf('async function hydrateSharedBusinesses'),business.indexOf('async function switchSharedBusiness'));
 assert.ok(hydrate.indexOf('await cloudQueue')<hydrate.indexOf('legacyPendingKey(userId)'));
 assert.match(hydrate,/if\(!cloudReady\|\|cloudConflict\)throw/);
 assert.match(hydrate,/mt_get_or_create_workspace_business/);
});
test('shared Business Mode does not expose invitations to non-manager roles and restricts viewer controls',()=>{
 const sharedClient=fs.readFileSync(require.resolve('../business-shared-workspace-client.js'),'utf8');
 assert.match(business,/\['owner','admin'\]\.includes\(sharedBusinessRole\)/);
 assert.match(sharedClient,/Only a business owner or administrator can invite members/);
 assert.match(business,/applySharedRoleRestrictions\(root\)/);
 assert.match(business,/לתפקיד/);
});
