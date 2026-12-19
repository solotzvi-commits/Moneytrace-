# MONEYTRACE architecture map

Vanilla-JS Hebrew RTL PWA, no build step. Files at the repository root are
served as-is (GitHub Pages); `index.html` loads the core runtime, and
`js/runtime/feature-loader.js` lazy-loads feature groups on first navigation.
Most logic modules use a UMD pattern (`window.MT…` in the browser,
`module.exports` in Node) so `tests/*.test.cjs` can unit-test them directly.

## Core runtime (loaded by `index.html`)

| File | Owns |
|---|---|
| `app.js` | Auth gate/session, personal transactions UI, settings sync, statement-import entry points |
| `features.js` | Budgets, savings goals/pool, transaction editing, dashboard extras |
| `language.js` | Hebrew/English string table and language switching |
| `personal-transaction-sync.js` | Conflict-aware per-account transaction sync with Supabase |
| `statement-import.js` | CSV/PDF bank-statement parsing (Windows-1255, חובה/זכות columns, learned categorization) |
| `transaction-import-review.js` | Import review/duplicate detection before commit |
| `backup-restore.js` | Versioned local backup format and restore validation (never contacts a server) |
| `device-data-wipe.js` | "Log out and clear this device" local wipe (cloud account untouched) |
| `profile-settings.js` | Profile/preferences UI, currency display rates (Frankfurter) |
| `supabase-config.js` | Supabase project URL + publishable key (RLS is the security boundary) |
| `passkey-auth.js`, `password-visibility.js`, `moneytrace-4.0-security.js`, `moneytrace-security-center.js` | Auth UX and security-center UI |
| `app-shell.js`, `mobile-nav.js`, `contextual-section-menu.js`, `pwa-install.js`, `share-app.js` | Shell/navigation/install/share UX |
| `csv-safety.js`, `date-validation.js`, `legacy-personal-transaction-recovery.js` | Small shared guards/recovery |
| `sw.js` | Service worker precache (bump the `moneytrace-release-vNN` cache name when precached files change) |

## Lazy feature groups (`js/runtime/feature-loader.js`)

| Group | Files | Owns |
|---|---|---|
| `insights` | `moneytrace-six-features.js`, `moneytrace-intelligence-core.js`, `moneytrace-intelligence.js` | Local financial-health/insights analysis |
| `subscriptions` | `smart-subscriptions.js` | Recurring-charge detection |
| `assistant` | `coach-2.2.js` | Local AI coach (no server model unless a secured function is deployed) |
| `admin` | `usage-analytics.js` | Privacy-first usage events + admin dashboard |
| `business` | see below | Business Mode |

PDF.js is fetched from the pinned CDN path only when a PDF statement is
selected (`window.mtLoadPdf`).

## Business Mode (lazy `business` group, load order matters)

| File | Owns |
|---|---|
| `business-accounting-core.js` | Pure double-entry accounting math/reports |
| `business-payments-core.js` | Invoice/payment collection logic |
| `business-cloud-sync-guards.js` | Snapshot sync safety checks |
| `business-accounting-cloud.js`, `business-accounting-ledger.js` | Relational accounting RPC client (journal posting/reversal) |
| `business-accounting-legacy-import.js` | Legacy snapshot → relational accounting import |
| `business-shared-workspaces.js` | Shared-workspace RPC client (businesses, members, invitations) |
| `business-shared-workspace-session.js` | Shared workspace session/hydration state |
| `business-ui-helpers.js` | Stateless UI helpers: escaping, local today/month keys, team-role rules |
| `business-forms.js` | Module/type catalogs and onboarding/record form markup |
| `business-render-sections.js` | Section renderers (dashboard, customers, invoices, cashflow, tax, reports, …) via injected getters |
| `business-mode.js` | Business UI shell: state, onboarding, modules (customers/suppliers/invoices/inventory/…), team management, sync/conflict UX, event delegation |

## Server side (Supabase)

- `supabase/migrations/` — schema history in version order. Never edit an
  applied migration; add a new one. Areas: personal data + analytics,
  business workspace snapshot sync, relational accounting (businesses,
  members/roles, journal, audit), shared workspaces + invitations, member
  management + payload validation, invitation email rate limiting.
- `supabase/functions/send-business-invitation/` — Edge Function that claims
  a rate-limit slot via RPC, then sends the invitation through the app's
  Gmail account. Secrets live in Supabase, never in the client.
- `supabase/tests/` — pgTAP suites run by CI against a disposable local
  Supabase (`supabase db reset --local --no-seed`, `supabase test db --local`).
- Authorization model: RLS on every table; writes to shared/business data go
  through `security definer` RPCs that check membership/role; the `private`
  schema is not exposed through the API.

## Data flow in one paragraph

Personal transactions and preferences live in `localStorage` for instant UI
and sync per signed-in account (conflicts surface for manual resolution).
Business Mode keeps a local snapshot and syncs it to the account or shared
workspace with revision checks; relational accounting entries post through
RPCs with idempotency keys. Backups are local JSON files validated on
restore. There is no bank connection: statement CSV/PDF import is the
interim path (see README limitations).
