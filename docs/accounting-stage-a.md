# Accounting Stage A: migration and integrity foundation

## Status and boundaries

This is an unreleased relational accounting foundation. The existing Business Mode JSON workspace remains unchanged and is not connected to these tables or RPCs. The local implementation and validation did not connect to or change production, import data, or deploy. Any Git commits or pushes for this work belong only on the review feature branch.

The SQL migration is not recorded in the production migration history previously verified during Stage A, and the accounting tables were absent from that verified production schema. Treat this migration as new local/feature-branch source; do not mark it applied or alter production history based on it.

## Migration provenance

The available production migration metadata has these gaps:

| Production version | Production name | Checked-in source |
| --- | --- | --- |
| `20261108230538` | `revoke_public_execution_rls_auto_enable` | Missing; original SQL is not recoverable from version/name metadata alone. |
| `20261109002219` | `add_user_financial_settings_sync` | Missing; original SQL is not recoverable from version/name metadata alone. |
| `20261109175925` | `business_workspace_cloud_sync` | Similar checked-in SQL exists as `202611090001_business_workspace_cloud_sync.sql`, but the version differs and exact historical equivalence is unverified. |
| `20261109180011` | `business_workspace_rls_writes` | Similar checked-in SQL exists as `202611090002_business_workspace_rls_writes.sql`, but the version differs and exact historical equivalence is unverified. |
| `20261109202702` | `optimize_rls_auth_policy_initplans` | Checked-in filename version and name match. |

The checked-in optimizer migration expects `public.app_usage_events` and `public.transactions`, which are created by missing source migrations. Consequently, a clean local run of every checked-in migration fails at the optimizer migration unless those historical prerequisites are reconstructed. This work intentionally does not fabricate those migrations or alter their versions. The local test configuration disables automatic migrations and applies only the new accounting SQL to a disposable database.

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

The local Supabase configuration uses project ID `moneytrace-local` and disables automatic application migrations because the complete historical migration chain has missing sources. A clean local Supabase database was started, the accounting migration was applied from the checked-in file with local `psql`, and pgTAP integrity tests were run against that database. No remote target was selected.

The pgTAP suite is `supabase/tests/business_accounting_integrity.test.sql`. The concurrent posting/reversal retry regression is `tests/business-accounting-concurrency.test.cjs`; it runs only when the named local Supabase database container is available and removes its own unique test fixtures.

## Remaining scope and risks

- The new ledger is not integrated into Business Mode and does not read or write workspace JSON.
- The schema currently scopes one ledger to a business with one currency field. Organization/legal-entity hierarchy, functional/transaction/reporting currency, FX revaluation, consolidation, and country localization remain for a later approved stage.
- Israeli tax/document behavior is not implemented or certified. VAT configuration, effective dates, invoice requirements, and statutory exports require professional review.
- Application roles still need a reviewed permission matrix before multi-user production use; tests cover owner posting, bookkeeper posting without reversal rights, viewer read-only behavior, restricted membership/audit reads, and cross-business isolation for this foundation.
- The checked-in migration history cannot yet reproduce the complete verified production schema from a clean database. Reconstructing missing sources requires explicit provenance documentation and separate review; deployed history must remain untouched.
- Database owners and `service_role` are privileged. Never expose service-role credentials to the client; database constraints and RPC checks are not a substitute for controlling privileged credentials.
