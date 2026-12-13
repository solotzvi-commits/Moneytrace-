/* Explicit recovery of pre-authentication local-only personal transactions. */
(function (root, factory) {
 'use strict';
 const api = factory();
 if (typeof module === 'object' && module.exports) module.exports = api;
 if (root) root.MoneytraceLegacyTransactionRecovery = api;
})(typeof globalThis !== 'undefined' ? globalThis : null, function () {
 'use strict';
 const LEGACY_KEY = 'moneytrace_transactions_v1';
 const MARKER = userId => `moneytrace_legacy_transactions_imported_v1_user_${userId}`;
 function readProgress(storage,userId){
  const raw=storage.getItem(MARKER(userId));if(raw===null)return null;
  try{const value=JSON.parse(raw);if(!value||value.version!==1||!['pending','completed'].includes(value.status)||!Array.isArray(value.preservedDeleteIds||[]))throw new Error('The local recovery progress record is not valid.');return value}
  catch(error){throw new Error('Local recovery progress cannot be verified. The original transaction copy was left untouched.',{cause:error})}
 }
 const normalize = row => ({
  id: String(row.id),
  description: String(row.description),
  category: String(row.category || 'אחר'),
  date: String(row.date),
  type: row.type,
  amount: Number(row.amount)
 });
 const same = (left, right) => left.id === right.id &&
  left.description === right.description && left.category === right.category &&
  left.date === right.date && left.type === right.type && left.amount === right.amount;
 function stableConflictId(userId, sourceId, salt = 0) {
  const input = `${userId}\u0000${sourceId}\u0000${salt}`;
  let first = 0x811c9dc5, second = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
   const code = input.charCodeAt(i);
   first = Math.imul(first ^ code, 0x01000193) >>> 0;
   second = Math.imul(second ^ (code + i), 0x85ebca6b) >>> 0;
  }
  return `mt_legacy_${first.toString(16).padStart(8, '0')}${second.toString(16).padStart(8, '0')}`;
 }
 function inspect({ storage, userId, validateTransactions }) {
  if (!storage || !userId || typeof validateTransactions !== 'function') throw new Error('Signed-in storage and a transaction validator are required.');
  let progress;try{progress=readProgress(storage,userId)}catch(error){return{status:'invalid',rows:[],error}}
  if (progress?.status === 'completed') return { status: 'already-imported', rows: [] };
  const raw = storage.getItem(LEGACY_KEY);
  if (raw === null) return { status: 'not-found', rows: [] };
  try {
   const rows = validateTransactions(raw).map(normalize);
   return { status: rows.length ? 'ready' : 'empty', rows, sourceRaw:raw, preservedDeleteIds: progress?.preservedDeleteIds||[] };
  } catch (error) {
   return { status: 'invalid', rows: [], error };
  }
 }
 function preservePendingDeletions({storage,userId,validateTransactions}){
  if(!storage||!userId||typeof validateTransactions!=='function')throw new Error('Signed-in storage and a transaction validator are required.');
  const progress=readProgress(storage,userId);
  if(progress?.status==='completed')return{status:'already-imported',preservedDeleteIds:progress.preservedDeleteIds||[],newlyPreservedIds:[]};
  const raw=storage.getItem(LEGACY_KEY);if(raw===null)return{status:'not-found',preservedDeleteIds:progress?.preservedDeleteIds||[],newlyPreservedIds:[]};
  let rows;try{rows=validateTransactions(raw)}catch(error){return{status:'invalid-legacy',preservedDeleteIds:progress?.preservedDeleteIds||[],newlyPreservedIds:[],error}}
  let pending={};
  try{const value=JSON.parse(storage.getItem(`moneytrace_transaction_sync_pending_v1_user_${userId}`)||'{}');if(value&&typeof value==='object'&&!Array.isArray(value))pending=value}catch{}
  const legacyIds=new Set(rows.map(row=>String(row.id)));
  const newlyPreservedIds=Object.entries(pending).filter(([id,op])=>legacyIds.has(String(id))&&op?.kind==='delete').map(([id])=>String(id));
  const preservedDeleteIds=[...new Set([...(progress?.preservedDeleteIds||[]),...newlyPreservedIds])];
  if(newlyPreservedIds.length){
   storage.setItem(MARKER(userId),JSON.stringify({version:1,status:'pending',preservedDeleteIds}));
  }
  return{status:'captured',preservedDeleteIds,newlyPreservedIds};
 }
 function merge(currentRows, legacyRows, userId, pendingOperations = {}) {
  const merged = new Map((currentRows || []).map(row => [String(row.id), normalize(row)]));
  const imported = [], preservedDeletes = [];
  for (const source of legacyRows) {
   const row = normalize(source), current = merged.get(row.id);
   if (pendingOperations[row.id]?.kind === 'delete') { preservedDeletes.push(row.id); continue; }
   if (!current) {
    merged.set(row.id, row); imported.push(row); continue;
   }
   if (same(current, row)) { imported.push(current); continue; }
   let salt = 0, id;
   do {
    id = stableConflictId(userId, row.id, salt++);
    const collision = merged.get(id);
    if (!collision) break;
    if (same(collision, { ...row, id })) { id = collision.id; break; }
    id = null;
   } while (salt < 100);
   if (!id) throw new Error('Could not safely assign a separate ID to a conflicting local transaction.');
   const copy = { ...row, id };
   merged.set(id, copy); imported.push(copy);
  }
  return { transactions: [...merged.values()], imported, preservedDeletes };
 }
 async function importIntoAccount({ storage, userId, legacyRows, sourceRaw, currentRows, pendingOperations, validateTransactions, saveAndSync }) {
  if (!storage || !userId || typeof saveAndSync !== 'function') throw new Error('A signed-in account and sync handler are required.');
  const previousProgress=readProgress(storage,userId);
  if (previousProgress?.status === 'completed') return { status: 'already-imported', importedCount: 0, preservedDeleteCount: previousProgress.preservedDeleteIds.length };
  if(sourceRaw!==undefined&&storage.getItem(LEGACY_KEY)!==sourceRaw)throw new Error('The original local transactions changed after preview. Review the preview again before importing.');
  const validated = validateTransactions(legacyRows).map(normalize);
  if (!validated.length) return { status: 'empty', importedCount: 0, preservedDeleteCount: 0 };
  const effectivePending={...(pendingOperations||{})};
  for(const id of previousProgress?.preservedDeleteIds||[])effectivePending[id]={kind:'delete',row:null};
  const merged = merge(currentRows, validated, userId, effectivePending);
  const preservedDeleteIds=[...new Set([...(previousProgress?.preservedDeleteIds||[]),...merged.preservedDeletes])];
  // Record deletion tombstones before sync so a crash after cloud acknowledgement
  // cannot make a retry restore a row the user had deleted.
  storage.setItem(MARKER(userId),JSON.stringify({version:1,status:'pending',preservedDeleteIds}));
  // The caller must resolve only after each imported ID is acknowledged by cloud sync.
  await saveAndSync(merged.transactions, merged.imported, merged.preservedDeletes);
  storage.setItem(MARKER(userId), JSON.stringify({ version: 1, status:'completed', count: validated.length, importedCount: merged.imported.length, preservedDeleteIds, preservedDeleteCount: preservedDeleteIds.length, completedAt: new Date().toISOString() }));
  return { status: 'imported', importedCount: merged.imported.length, preservedDeleteCount: preservedDeleteIds.length, transactions: merged.transactions };
 }
 return Object.freeze({ LEGACY_KEY, markerKey: MARKER, inspect, preservePendingDeletions, merge, importIntoAccount, stableConflictId });
});
