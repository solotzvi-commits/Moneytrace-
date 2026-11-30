# Accounting Stage A: migration and integrity foundation

## Status and boundaries

This is an unreleased relational accounting foundation. The existing Business Mode JSON workspace remains unchanged and is not connected to these tables or RPCs. The local implementation and validation did not connect to or change production, import data, or deploy. Any Git commits or pushes for this work belong only on the review feature branch.

The SQL migration is not recorded in the production migration history previously verified during Stage A, and the accounting tables were absent from that verified production schema. Treat this migration as new local/feature-branch source; do not mark it applied or alter production history based on it.

## Migration provenance

A read-only production catalog snapshot and migration-ledger review were completed on 2026-11-30. The recovery sources and their provenance are documented in `docs/supabase-migration-recovery.md`.

| Production version | Production name | Checked-in source in this branch |
| --- | --- | --- |
| `20261108000000` | Local personal data baseline | New reconstructed-equivalent baseline for deployed `transactions` and `app_usage_events`; this version is not in the production ledger. |
| `20261108230538` | `revoke_public_execution_rls_auto_enable` | Reconstructed-equivalent from the deployed function definition, event-trigger metadata and function ACL; not the original file. |
| `20261109002219` | `add_user_financial_settings_sync` | Reconstructed-equivalent from the deployed table, policies and grants; not the original file. |
| `20261109175925` | `business_workspace_cloud_sync` | Original source body recovered from Git commit `00f63925`, stored under the production version. |
| `20261109180011` | `business_workspace_rls_writes` | Original source body recovered from Git commit `70cf0b0b`, stored under the production version. |
| `20261109202702` | `optimize_rls_auth_policy_initplans` | Existing source version and name match the production ledger. |

The first two historical SQL files were not present in Git history. Their current deployed behavior could be reconstructed from PostgreSQL catalogs, but their original text and exact historical sequence remain unavailable. The workspace source bodies were found under alternate local timestamps; the production schema and final RLS state were checked against the source behavior before aligning their filenames. The new personal-data baseline is a separate local bootstrap version because the deployed transactions and analytics tables exist in production but were absent from the checked-in migration history.

Local migrations are now enabled for the isolated project ID `moneytrace-local`. A fresh local reset replays the ledger foundation, personal-data baseline, reconstructed sources, workspace migrations and optimizer in version order. A dedicated pgTAP suite checks the resulting RLS, policy, function, index and grant state. GitHub Actions runs a clean local reset and the database tests. No hosted project reference or production credentials are used by that workflow.

**Production is unchanged. Do not run `supabase db push --remote` from this branch.** In addition to the new local baseline, it contains the unreleased accounting migration; any production rollout requires a separate migration-history reconciliation and approval.

## Accounting migration changes

`supabase/migrations/202611060001_business_accounting.sql` was repaired and hardened as follows:

1. Replaced the literal `\\n` between the table privilege statements with valid separate SQL statements; the complete file now executes through `psql`.
2. Added a provenance header explaining that the migration is not part of verified production history and must not be treated as a deployed migration.
3. Removed dependency on `pgcrypto`; PostgreSQL 17 provides `gen_random_uuid()` directly.
4. Moved RLS helper functions into the non-API `private` schema, set an empty `search_path`, fully qualified references, and restricted schema/function grants.
5. Hardened public `SECURITY DEFINER` RPCs with an empty `search_path`, fully qualified references, explicit authentication/role checks, and explicit revocation from `PUBLIC` and `anon`.
6. Replaced cascading business deletion relationships with restrictive foreign keys for members, accounts, entries, and audit records.
7. Added a non-infinite accounting-date constraint; PostgreSQL date parsing rejects invalid calendar dates, while the RPC rejects `infinity` values.
8. Added a business-scoped idempotency key and normalized request payload to journal entries. Identical retries return the original entry; reusing a key for different normalized data raises a conflict. The unique constraint serializes concurrent retries.
9. Normalize each debit and credit line to `numeric(18,2)` before side validation, balancing, payload comparison, or insertion. Entries that are unbalanced after per-line rounding, or whose line rounds to zero, are rejected.
10. Added a dedicated reversal RPC. It locks the original, copies and inverts its stored lines, requires a reason and idempotency key, disallows reversing a reversal, and uses a partial unique index to prevent a second reversal of the original.
11. Added same-business composite foreign keys for journal lines and reversal links; removed direct table DML grants for `anon` and `authenticated` and grants only authenticated reads through RLS. Membership directory and audit reads are limited to owners, admins, and accountants; viewers can read accounting records but not those sensitive tables.

## Local validation method

The local Supabase configuration uses project ID `moneytrace-local` and now enables the full checked-in migration chain. The GitHub Actions workflow `.github/workflows/database-migrations.yml` starts an isolated local stack, runs `supabase db reset --local --no-seed`, and then runs `supabase test db --local`. It does not link to or authenticate against the hosted Moneytrace project.

The accounting pgTAP suite is `supabase/tests/business_accounting_integrity.test.sql`. The migration/RLS pgTAP suite is `supabase/tests/migration_recovery.test.sql`. The concurrent posting/reversal retry regression is `tests/business-accounting-concurrency.test.cjs`; it runs only when the named local Supabase database container is available and removes its own unique test fixtures.

## Remaining scope and risks

- The new ledger is not integrated into Business Mode and does not read or write workspace JSON.
- The schema currently scopes one ledger to a business with one currency field. Organization/legal-entity hierarchy, functional/transaction/reporting currency, FX revaluation, consolidation, and country localization remain for a later approved stage.
- Israeli tax/document behavior is not implemented or certified. VAT configuration, effective dates, invoice requirements, and statutory exports require professional review.
- Application roles still need a reviewed permission matrix before multi-user production use; tests cover owner posting, bookkeeper posting without reversal rights, viewer read-only behavior, restricted membership/audit reads, and cross-business isolation for this foundation.
- This branch can rebuild the observed application schema locally, but the reconstructed-equivalent migrations are not proof of the exact original historical SQL. The new baseline and accounting migration are not in production history. Do not deploy this migration set to the hosted project; preserve the production ledger until a separately reviewed rollout plan is approved.
- Database owners and `service_role` are privileged. Never expose service-role credentials to the client; database constraints and RPC checks are not a substitute for controlling privileged credentials.
