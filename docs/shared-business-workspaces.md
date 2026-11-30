# Shared Business Mode: backend and browser integration

## Decision

Move the operational Business Mode workspace from a user-owned cloud snapshot to a business-owned shared snapshot. A signed-in user can belong to several businesses, each business owns one canonical operational workspace, and access is determined by `mt_business_members` membership and role.

Do not treat the current JSON row keyed by `user_id` as a shared workspace. It is a private owner snapshot. Do not use the one-user `mt_workspace_business_links` bridge as the membership model: it only preserves the original owner's default business mapping.

## Existing state

- `mt_businesses` and `mt_business_members` already model a business and roles: owner, admin, accountant, bookkeeper, and viewer.
- The current operational cloud snapshot is `public.mt_business_workspace_data`, keyed by `user_id`. Employees cannot yet share that data.
- The Stage B workspace link maps one original user to one relational ledger business. It does not provide an employee invitation flow or a company-level operational snapshot.
- The relational accounting foundation remains unreleased and is not installed in the hosted project.

## Server foundation (merged in PR #65)

Migration `20261130200000_shared_business_workspaces.sql` adds:

1. **Business-keyed workspace snapshots** in `private.mt_business_workspace_snapshots`. Members read through `mt_load_business_workspace`; owner, admin, accountant and bookkeeper write through `mt_save_business_workspace`. Writes use expected-revision compare-and-swap, so a concurrent employee update cannot silently overwrite another.
2. **Verified-email invitations** in `private.mt_business_invitations`. Owners can invite any supported role. Admins can invite accountant, bookkeeper and viewer but cannot grant admin. Tokens expire after seven days, are single-use, can be revoked, and can only be accepted by the matching verified account email.
3. **Membership discovery** through `mt_list_my_businesses`, `mt_list_business_members`, and `mt_list_business_invitations`.
4. **Compatibility copy** of already-linked user snapshots into business-keyed storage during the local migration, preserving the old user-keyed row. `mt_initialize_shared_business_workspace` also performs an owner-only, idempotent copy for an existing business link created after the migration; the legacy row is retained.

No direct client grants are made on the private invitation or snapshot tables. All operations go through security-definer RPCs with an empty search path and explicit membership/role checks. Invitation creation, acceptance and revocation are written to the business audit log.

## Role policy in this slice

| Role | Read shared workspace | Write operational workspace | Invite employees | Invite admin |
| --- | --- | --- | --- | --- |
| Owner | Yes | Yes | Yes | Yes |
| Admin | Yes | Yes | Yes | No |
| Accountant | Yes | Yes | No | No |
| Bookkeeper | Yes | Yes | No | No |
| Viewer | Yes | No | No | No |

The server foundation does not implement member removal, role changes, ownership transfer or invitation email delivery. Accounting-specific rights continue to be enforced by the Stage A journal RPCs: bookkeepers can post ordinary entries but cannot reverse; owner/admin/accountant can reverse.

## Browser integration (PR #66)

The browser client is RPC-only: it does not read or write the private snapshot or invitation tables directly. It adds:

1. A business selector for memberships returned by `mt_list_my_businesses`. The selected business ID is remembered per signed-in user.
2. Local profile/data/pending-sync namespaces keyed by both the signed-in user and selected business ID, preventing local browser cache reuse across accounts. Existing user-keyed caches remain intact as the compatibility source.
3. Owner handoff that first finishes the legacy user-keyed cloud sync, refuses to proceed if a legacy pending/conflicted copy exists, calls the owner-only initializer, then loads the canonical shared snapshot. If the server snapshot is absent, only an owner may seed it from the already-acknowledged local/legacy snapshot using expected revision zero.
4. Shared saves through `mt_save_business_workspace` with the last acknowledged revision. A stale revision keeps the local pending copy and requires a backup/reload rather than forcing an overwrite.
5. A team panel with member directory, pending invitations, revoke, and creation of a one-time invitation link. The link is manually copied/shared; the browser does not send email or use a service-role secret. Acceptance is processed after sign-in and the server checks the verified account email.
6. Viewer controls are disabled in the browser, and the save path also refuses writes. All permissions remain enforced by the RPCs.

The switcher appears when the account belongs to more than one business. The server supports several memberships; this slice does not add a generic "create another business" operation.

## Rollout status

`window.MONEYTRACE_SHARED_BUSINESS_WORKSPACES_ENABLED` must be explicitly set to `true` before the browser calls any shared-workspace RPC. It is not enabled by this PR. When absent or false, Business Mode continues to use the existing user-keyed cloud path.

## Remaining work

- Configure a trusted invitation email sender/Edge Function if automatic delivery is desired. Until then, users share the generated link manually.
- Implement audited member removal, role changes and ownership transfer before exposing those actions.
- Integrate shared business ID into the relational ledger client before enabling the accounting ledger feature flags. The current shared workspace integration must not accidentally use the old per-user ledger resolver.
- Perform hosted migration-history reconciliation and a separate production migration/rollout review before enabling this feature for real accounts.

## Release safety

- This migration depends on the unreleased Stage A/Stage B accounting schema.
- GitHub Actions applies it only to the disposable local Supabase stack and runs pgTAP tests.
- No hosted Supabase migration, data import, feature flag, email delivery or production setting was changed by PR #65 or #66.
- Production migration-history reconciliation must be handled as a separate, reviewed rollout before this migration can ever be applied to the hosted project.
