const test=require('node:test');
const assert=require('node:assert/strict');
const guards=require('../business-cloud-sync-guards.js');

test('pending snapshots always use the account captured when the save was queued',()=>{
 const originalUser='account-a';
 const pendingKey=guards.pendingKey(originalUser);
 const activeUser='account-b';
 assert.equal(pendingKey,'moneytrace_business_pending_sync_v1_user_account-a');
 assert.notEqual(pendingKey,guards.pendingKey(activeUser));
});

test('a save from a previous account generation is stale after switching accounts',()=>{
 const operation={userId:'account-a',generation:4};
 const active={userId:'account-b',generation:5};
 assert.equal(guards.isCurrent(operation,active),false);
});

test('a completed save may update state only for its own current account generation',()=>{
 const operation={userId:'account-a',generation:7};
 assert.equal(guards.isCurrent(operation,{userId:'account-a',generation:7}),true);
 assert.equal(guards.isCurrent(operation,{userId:'account-a',generation:8}),false);
 assert.equal(guards.isCurrent(operation,{userId:'account-b',generation:7}),false);
});

test('same account with a new generation is still the same owner but not the same save session',()=>{
 const operation={userId:'account-a',generation:7};
 const active={userId:'account-a',generation:8};
 assert.equal(guards.sameAccount(operation,active),true);
 assert.equal(guards.isCurrent(operation,active),false);
 assert.equal(guards.sameAccount(operation,{userId:'account-b',generation:8}),false);
});

test('failed business snapshots carry the cloud revision they were based on',()=>{
 const snapshot={profile:{name:'A'},data:{entries:[{id:'local-1'}]}};
 const pending=guards.createPending(snapshot,4);
 assert.equal(pending.baseRevision,4);
 assert.equal(guards.pendingMatches(pending,snapshot),true);
 assert.equal(guards.canRetryPending(pending,4),true);
 assert.equal(guards.canRetryPending(pending,5),false);
});

test('legacy pending snapshots without a base revision require conflict recovery',()=>{
 const old={profile:{name:'A'},data:{entries:[{id:'local-1'}]}};
 const pending=guards.parsePending(JSON.stringify(old));
 assert.equal(pending.version,0);
 assert.equal(pending.baseRevision,null);
 assert.equal(guards.canRetryPending(pending,0),false);
 assert.deepEqual(pending.snapshot,old);
});

test('business saves persist the latest snapshot before uploading and only clear the matching snapshot after success',()=>{
 const fs=require('node:fs'),source=fs.readFileSync(require.resolve('../business-mode.js'),'utf8');
 const save=source.slice(source.indexOf('function save(){'),source.indexOf('function writeLocalSnapshot'));
 const queue=source.slice(source.indexOf('function queueCloudSave'),source.indexOf('async function hydrateCloud'));
 assert.ok(save.indexOf('persistPending(userId,snapshot,cloudRevision)')<save.indexOf('queueCloudSave(snapshot)'));
 assert.match(queue,/pendingMatches\(pending,snapshot\)/);
 assert.match(queue,/const latest=snapshotFor\(userId\)/);
 assert.match(source,/canRetryPending\(pending,remoteRevision\)/);
});
