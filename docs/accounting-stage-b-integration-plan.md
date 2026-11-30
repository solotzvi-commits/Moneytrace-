# Accounting Stage B: Business Mode ↔ relational ledger integration

## Status

The initial design and storage-copy correction were merged in PR #53. The first implementation slice is now being developed on `feat/accounting-stage-b-source-event-rpc`: a local-only SQL migration adds the private workspace-to-business link and transactional, idempotent cash-basis source-event RPCs, with pgTAP coverage. This branch does not call the new RPC from the client, import existing workspace records, or change any hosted database. Stage A and Stage B accounting migrations remain unreleased and must not be pushed to the hosted project as-is.

## What exists today

There are three distinct stores/flows, and they must not be conflated:

1. **Business Mode operational workspace.** `business-mode.js` saves `profile` and the full `data` object locally, then syncs the snapshot through `mt_business_workspace_data`. The server row is keyed by `user_id` and guarded by a revision. This is where customers, invoices, supplier bills, products and operational income/expense entries live.
2. **In-workspace double-entry journal.** `data.accountingJournal` is part of that same JSON workspace. Manual journal entries are validated by `business-accounting-core.js`, then saved with the workspace snapshot. The current journal view calculates trial balance, P&L and balance sheet from this array.
3. **Relational accounting foundation.** `supabase/migrations/202611060001_business_accounting.sql` defines `mt_businesses`, members, accounts, journal entries/lines, audit events, and RPCs. Business Mode does not currently call these RPCs or query these tables.

The operational and journal flows are not yet connected to each other either:
- Customer collections are recorded by `business-payments-core.js` as `data.entries` income rows.
- Supplier bill payments are added to `data.entries` as expense rows.
- The manual double-entry form writes to `data.accountingJournal`.
- These independent arrays can currently disagree. A payment does not automatically create a double-entry journal.

The current accounting screen also still says its records are stored only on the device. That is stale: the journal array is included in the Business Mode workspace snapshot and is cloud-synced when that workspace sync is acknowledged. Until then, the local pending copy is retained.

## Why a direct RPC call from `save()` is unsafe

Do not call `mt_post_journal_entry` for every workspace save:
- `save()` runs for profile changes, inventory, customers, invoices, settings and other non-accounting edits.
- The workspace save queue and a database journal RPC are separate transactions. A failure between them can leave one side updated and the other stale.
- Retrying a save must not create a second journal entry.
- The existing SQL ledger has no stable link from the one-per-user Business Mode workspace to an `mt_businesses.id`.
- `mt_create_business` is a create operation, not an idempotent workspace resolver. Calling it from two tabs/devices can create duplicate businesses.
- The current journal uses account **codes** in browser JSON; the SQL journal lines require account **UUIDs** scoped to a business.
- The local journal and relational journal must not both become independent sources of truth.

## Target boundary

Keep the operational workspace as the system of record for operational objects (customers, invoices, supplier bills, products and their workflow state). Make the relational tables the authoritative record for double-entry journals once Stage B is rolled out. Treat any browser-side journal data as a cache/read model, not a second independent ledger.

All journal writes must go through narrowly scoped RPCs. Do not grant browser clients direct insert/update/delete rights on journal tables.

### 1. Stable workspace-to-business link

The current app supports one Business Mode workspace per signed-in user: `mt_business_workspace_data` has one row per `user_id`. For the first integration, add a private server-side link table with:
- `user_id` as the primary key and FK to `auth.users`;
- `business_id` as a unique FK to `mt_businesses`;
- created/updated timestamps.

Add an authenticated, idempotent `mt_get_or_create_workspace_business(name, currency)` RPC. It must:
- require `auth.uid()`;
- serialize concurrent first-time calls for the same user (transaction-scoped advisory lock);
- return the existing linked business when present;
- otherwise create the business, owner membership, default chart of accounts, and link in one transaction;
- never create a second ledger business for the same current workspace;
- keep the link table inaccessible for direct client writes.

This is intentionally a one-workspace-per-user bridge. Supporting several legal entities, multiple workspaces per user, or several users collaborating in one workspace requires a later explicit workspace/member model; do not pretend the current JSON workspace already supports that.

### 2. Atomic source-event posting and replay protection

Add a server-side source-event table keyed by `(business_id, source_type, source_id)`. Store a canonical source payload, a generated idempotency key, and the resulting journal-entry ID. The table should have RLS enabled and no direct client DML grants.

Add one RPC (name to settle during implementation, e.g. `mt_post_business_source_event`) that, in a single database transaction:
1. Checks authenticated membership and the required role.
2. Locks the source identity so concurrent requests cannot post it twice.
3. Compares the canonical payload with any existing source event. Same source + same payload returns the original journal ID; same source + different payload fails with a conflict.
4. For a new source, creates the source event/idempotency key, invokes the balanced journal posting logic, and stores the resulting journal ID.
5. Rolls back both the source event and journal entry on any error.

This makes the network retry safe even when the server accepted a post but the browser did not receive the response. Preserve the existing journal RPC's balanced-entry validation, cent normalization, membership checks and immutable-reversal approach.

### 3. Controlled event mapping

Start with explicitly supported, cash-basis operational events only:

| Business event | Debit | Credit | Notes |
| --- | --- | --- | --- |
| Customer collection | 1000 Cash and bank | 4000 Sales revenue | Current UI records full collection only. Do not invent an invoice accrual or VAT split. |
| Other operational income | 1000 Cash and bank | 4100 Other income | Only where the source is an actual received income entry. |
| Supplier bill payment | 5500 Other expense initially | 1000 Cash and bank | Use 5500 as a conservative fallback until an explicit category-to-account mapping is configured. Do not infer tax treatment from a category label. |
| Other paid operational expense | 5500 Other expense initially | 1000 Cash and bank | Planned/unpaid items must not be posted as cash movement. |
| Manual journal | User-selected account codes resolved to that business's account IDs | User-selected account codes resolved to that business's account IDs | Validate and post via the server RPC; do not maintain a second editable JSON journal. |

This is management bookkeeping for received/paid amounts, not statutory accounting. Partial receipts, invoice accruals, VAT, foreign-exchange revaluation, payroll, inventory costing, depreciation, tax submissions and certified documents remain out of scope until separately designed and reviewed.

### 4. Durable client outbox and retry

When a qualifying operational event is created, persist a stable source ID and a pending-accounting state in the workspace record before attempting the RPC. Keep the local record and mark it pending if the request fails. Retry pending events on the next authenticated Business Mode load and through a bounded retry path.

After the RPC acknowledges the journal ID, persist that ID/status in the workspace. If the response was lost after the database committed, retry with the same source identity; the RPC must return the original journal ID. Never show an event as posted before acknowledgement. Keep pending/failed status visible and preserve the operational record.

For manual journal entries, post to the relational ledger first, then show the server-confirmed journal entry. Reversals must use the server reversal RPC. A client-side-only reversal is not sufficient once Stage B is live.

### 5. Existing data and cutover

Do not silently backfill all existing `data.entries` or `data.accountingJournal` on app load. Build a one-time preview/import tool that:
- counts eligible income/expense source rows and existing manual journal entries;
- identifies invalid dates, invalid amounts, duplicate source links and conflicting records;
- proposes exact debit/credit mappings before writing;
- uses stable source identities so the preview can be safely retried;
- requires explicit user confirmation and reports imported/skipped/failed counts.

Do not auto-post old paid invoices when there is no corresponding dated receipt. Preserve the existing behavior that does not invent a payment date for legacy paid invoices.

The cutover should be versioned and reversible at the application layer: until the relational ledger is verified, continue the existing workspace path. After an explicit feature rollout, relational journals become authoritative and the JSON journal becomes a cache only. Never run both writers independently.

## Required tests before enabling the integration

### PostgreSQL / pgTAP
- workspace business provisioning is idempotent under repeated and concurrent calls;
- a user cannot resolve or post into another user's business;
- viewers cannot post; bookkeepers can post but cannot reverse if that remains the Stage A role policy;
- source event retry with identical payload returns one journal ID;
- source identity with a changed amount/date/account payload is rejected;
- concurrent identical source events create exactly one journal entry;
- source-event and journal insertion roll back together on invalid/unbalanced lines;
- all lines and reversal links remain business-scoped;
- direct client DML remains denied.

### Browser / JavaScript
- operational receipt/expense records stay intact if the RPC is unavailable;
- no UI reports “posted” before server acknowledgement;
- a lost response followed by retry does not duplicate a journal;
- pending source events are retried after reload and account changes cannot leak events across users;
- a conflicting payload remains visible for review rather than being overwritten;
- manual journal creation and reversal use the relational RPC after the cutover flag is enabled;
- pre-cutover users and local-only mode retain current behavior.

## Deployment gate

This integration depends on the unreleased accounting migration and new link/source-event schema. It must be implemented and tested locally first. Production rollout requires a separate, explicitly reviewed migration-history reconciliation because the repository's local bootstrap and accounting migration are not in the verified production migration ledger. No `supabase db push --remote`, hosted SQL migration, or production data backfill is part of Stage B development.


## Stage B implementation slice 1

Migration source: `supabase/migrations/20261130163000_business_accounting_workspace_bridge.sql`.

- `private.mt_workspace_business_links` maps one authenticated user to one ledger business, with a unique business link, a composite foreign key that requires the linked user to remain a business member, and no client table grants.
- `public.mt_get_or_create_workspace_business(text,char)` takes a transaction-scoped per-user advisory lock, returns the existing mapping on retry, or creates the business, owner membership, and seeded chart of accounts in one transaction.
- `private.mt_business_source_events` stores a business-scoped source identity, canonical request payload, idempotency key, and journal entry reference. It is RLS-enabled and inaccessible to browser table operations.
- `public.mt_post_business_source_event(uuid,text,text,date,text,numeric)` accepts a source identity and cash amount, not arbitrary journal lines. It serializes requests for the same source, returns the original journal entry for an identical normalized payload, rejects a changed payload, and creates the source record and journal entry in the same database transaction.
- The server owns the initial account map: customer receipt (1000/4000), supplier payment (5500/1000), other income (1000/4100), and other expense (5500/1000), where the first account is debited and the second credited. Supplier and general expense use the conservative 5500 fallback until category mapping is explicitly configured.
- Source event journal posting delegates to `public.mt_post_journal_entry`, retaining its balanced-entry checks, cent normalization, membership rules and audit event.

Tests are in `supabase/tests/business_accounting_workspace_bridge.test.sql`. The CI database job also runs `tests/business-accounting-concurrency.test.cjs` while the disposable local Supabase stack is live, exercising eight concurrent retries of the same source event and asserting one source record, one journal entry and one balanced line pair.

The client is intentionally not switched over by this slice: no UI path reports a relational posting, and no existing JSON workspace entries are backfilled. Client outbox integration and the reviewed cutover remain separate work.


## Stage B implementation slice 2: client outbox preparation

The Business Mode client now stages **newly created** cash operations into `data.accountingOutbox`, which is part of the same versioned workspace snapshot as the operational record:

- a new customer receipt creates a `customer_receipt` outbox item; reused/legacy receipts are deliberately not staged;
- a newly recorded supplier bill payment creates a `supplier_payment` item;
- a new manual operational income/expense row creates `other_income` or `other_expense` respectively;
- merely loading an old workspace does not convert or stage any existing `data.entries` or `data.accountingJournal` rows.

The new `business-accounting-cloud.js` adapter is lazy-loaded with Business Mode. It validates source IDs, dates, descriptions and cent amounts; provisions/locates the workspace ledger business; and posts through the Stage B source-event RPC. A successful RPC response is the only condition that marks an outbox item as posted. Transient failures remain pending with exponential backoff, changed-payload conflicts are blocked for review, and a lost response can be retried with the same source identity.

**The posting path is deliberately locked off in the application.** It requires both global release flags — `window.MONEYTRACE_ACCOUNTING_LEDGER_ENABLED === true` and `window.MONEYTRACE_ACCOUNTING_LEDGER_READ_MODEL_READY === true` — plus a per-workspace import state stored in the versioned business snapshot. Posting is allowed only after `data.accountingLegacyImport.version === 1` and `status` is `importing` or `completed`; the relational accounting screen appears only after `status === 'completed'`. No global flag can claim that every user's legacy data has been imported. The old JSON journal and eligible historical cash entries have not yet been imported. Do not mark a workspace complete until a reviewed preview/import has reconciled legacy journal entries and eligible operational cash rows, while preserving legacy paid invoices without a dated receipt. The hosted migration rollout must also be separately authorized and the relational read model/manual-journal/reversal cutover implemented and tested.

The outbox adapter is covered by `tests/business-accounting-cloud.test.cjs`; Business Mode staging and no-legacy-backfill behavior are covered by `tests/business-payments.test.cjs`. It is still preparation, not a live production ledger integration.


## Stage B implementation slice 3: relational ledger client

The lazy-loaded `business-accounting-ledger.js` module now provides the database-facing read/write boundary for the next UI cutover:

- resolves the ledger business through the idempotent workspace RPC;
- reads the chart of accounts, journal entries and journal lines through authenticated, RLS-scoped SELECT queries, paging rather than assuming the full ledger fits in one REST response;
- maps relational account UUIDs back to the stable chart account codes used by the accounting calculation layer;
- retains inactive accounts for historical journal display while exposing only active account IDs for new posts;
- posts manual journal entries only through `mt_post_journal_entry`, requiring a caller-persisted idempotency UUID and mapping account codes to business-scoped account UUIDs;
- creates reversals only through `mt_reverse_journal_entry`, with a required reason and caller-persisted idempotency UUID.

The module is lazy-loaded with Business Mode and covered by `tests/business-accounting-ledger.test.cjs`. It is not yet called by the accounting screen; the current reports still use the existing JSON journal. The relational read-model UI, durable manual-entry request queue, historical-data preview/import, and cutover remain required before the read-model feature flag can be set.


The relational accounting UI is implemented behind the two global release flags and the per-workspace import state: it reads the relational journal for trial balance, profit and loss, balance sheet and export; manual journals and reversals are staged in the existing workspace snapshot with durable idempotency keys and sent only through the RPC client. This is not a data migration. The global flags must remain false until the hosted migration/read-model rollout is approved, and each workspace must remain on the legacy UI until its own preview/import is completed and marked completed.


### Per-workspace import state (required before cutover)

The completion marker must live inside the synced business workspace, not as a global `window` flag. The future preview/import step should stage a stable manifest and set `data.accountingLegacyImport = { version: 1, status: 'importing', manifest: ... }` only after the user explicitly confirms the preview. It may set `status: 'completed'` only after every manifest item is confirmed posted in the relational ledger and that completion state is acknowledged by workspace cloud sync. This makes cutover user/workspace-specific and safe across multiple accounts. No import UI or backfill is implemented in this PR.


## Stage B implementation slice 4: per-workspace legacy preview and import

The branch now includes a read-only preview and an explicit, per-workspace import flow:

- The preview is a pure local calculation. It reads `data.entries`, `data.accountingJournal`, and existing outboxes but does not call Supabase or mutate the workspace.
- Eligible past-dated cash rows are classified as customer receipts, supplier payments, other income, or other expenses. Existing staged source events are reused, and conflicting identities are blockers.
- Future-dated cash rows are displayed as planned/deferred and are not posted as cash.
- Manual journal entries are validated against the current chart and their original IDs are retained in the import manifest. Existing reversals are not converted into ordinary journal posts: they wait until the original entry has a server-confirmed relational ID, then use the immutable reversal RPC.
- Invalid dates, amounts, unknown accounts, duplicate/conflicting IDs, orphan reversals, inconsistent reversal references, and previously blocked imports prevent the import from starting or completing.
- A paid legacy invoice without a dated receipt entry does not create an income posting. This preserves the existing rule against inventing historical receipt dates.
- A user must explicitly confirm the preview. The import manifest, stable source IDs, and manual-post idempotency keys are saved in the existing versioned workspace snapshot before any posting attempt.
- The legacy journal remains visible while items are importing/finalizing. It is replaced only after every manifest item is server-confirmed and the completed marker is acknowledged by cloud workspace sync.
- If completion acknowledgement fails, the old view remains active and the user can retry the finalization. Cloud hydration restores the acknowledgement state from the remote workspace snapshot.

The runtime still requires the two global release flags for the hosted schema/read client. In addition, `data.accountingLegacyImport` must be completed and cloud-acknowledged **for the current workspace**. No global import flag can stand in for each user's review. The import UI and schema rollout remain disabled until the server deployment is separately approved.


### Legacy reversal date preservation

The Stage A reversal RPC intentionally uses the original entry's date for a new correction. That is not sufficient for importing an already-existing legacy reversal, whose date may be a later accounting period. Migration `20261130190000_business_accounting_reversal_date.sql` therefore adds `mt_reverse_journal_entry_on_date`. It validates and includes the requested reversal date in its canonical idempotency payload, copies/inverts the original stored lines, records the reversal date in the audit event, and retains the original 4-argument RPC unchanged for compatibility. The importer stores each legacy reversal's own date in its durable outbox and uses this new RPC; it does not substitute the original entry date.
