# MONEYTRACE Supabase migration recovery

**Read-only production snapshot: 2026-11-30.** This document distinguishes observed production state, recovered Git sources, and reconstructed equivalents. It does not claim that unavailable historical SQL has been recovered byte-for-byte.

## Production migration ledger observed

The linked Moneytrace Supabase project reported these five applied versions:

| Version | Production name | Source status in this branch |
| --- | --- | --- |
| `20261108230538` | `revoke_public_execution_rls_auto_enable` | Reconstructed-equivalent source from the live function, ACL and event-trigger catalogs |
| `20261109002219` | `add_user_financial_settings_sync` | Reconstructed-equivalent source from the live table, policies and grants |
| `20261109175925` | `business_workspace_cloud_sync` | Git source recovered from commit `00f63925`; filename aligned to the production version |
| `20261109180011` | `business_workspace_rls_writes` | Git source recovered from commit `70cf0b0b`; filename aligned to the production version |
| `20261109202702` | `optimize_rls_auth_policy_initplans` | Existing source already matches the production version and name |

## What was added

### Personal data baseline

`20261108000000_personal_data_foundation.sql` is a new schema baseline reconstructed from the deployed `transactions` and `app_usage_events` catalog definitions. It includes the observed columns, checks, indexes, owner-scoped policies, and authenticated grants. It creates no test users and copies no rows.

This version did **not** exist in the production migration ledger. It gives clean local databases the prerequisites required by the later RLS optimizer. It is not asserted to be the original historical migration.

### RLS auto-enable guard

`20261108230538_revoke_public_execution_rls_auto_enable.sql` recreates the deployed `public.rls_auto_enable()` function and `ensure_rls` event trigger, including the observed client-execution revocation. The function definition, SECURITY DEFINER flag, fixed `pg_catalog` search path, event tags and effective function ACL were inspected from PostgreSQL catalogs. The original SQL file was not found.

The production migration name describes revoking public execution, but the live catalog also contains the function and trigger. They may have been provisioned separately by project setup or manual SQL before or alongside the recorded migration. This reconstructed source ensures the *observed final state* exists in a fresh local database; it does not prove that the original historical migration created those objects or establish the original sequence.

### Financial settings

`20261109002219_add_user_financial_settings_sync.sql` recreates the observed `user_financial_settings` table shape, owner-scoped SELECT/INSERT/UPDATE policies, and authenticated grants. The live table had no delete policy or authenticated DELETE grant. The original SQL file was not found.

### Business workspace migrations

The original source bodies were present in Git under local versions `202611090001` and `202611090002`. They are now stored under the two matching production versions. The resulting live workspace table, RLS policies, grants, and removal of the original write RPC were checked against PostgreSQL catalogs. The original applied files themselves were not recovered.

## Local clean-install path

The local Supabase project ID is `moneytrace-local`. `supabase/config.jsonc` now enables migrations and disables seed loading; no live project reference or production credentials are required.

From the repository root, with Docker running:

```bash
supabase start
supabase db reset --local --no-seed
supabase test db --local
```

The first command starts the isolated local stack. The reset drops and rebuilds the **local** database using the checked-in migrations. The pgTAP suite then verifies the recovered schema, RLS policies, event trigger, indexes and client grants. GitHub Actions runs the same reset and test sequence in `.github/workflows/database-migrations.yml`.

The local chain also includes `202611060001_business_accounting.sql`. That is a separate, unreleased relational accounting foundation and is **not** part of production history.

## Production boundary — do not push this branch to production

This recovery is for source control and clean local reproducibility only. It did not alter the production schema, migration ledger, Auth settings, permissions or customer data.

The production ledger still contains the five observed versions above. This branch additionally includes a new personal-data baseline and the unreleased accounting migration. Therefore, **do not run `supabase db push --remote` from this branch**. A separate, reviewed rollout plan is required to reconcile the new baseline and unreleased ledger schema with the existing production history before any hosted migration is attempted.

The reconstructed files are schema-equivalent sources based on inspected catalog state, not proof of the exact original historical migration contents or order. That distinction must remain in the repository history.
