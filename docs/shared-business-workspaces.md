# Shared Business Mode: server foundation

## Decision

Move the operational Business Mode workspace from a user-owned cloud snapshot to a business-owned shared snapshot. A signed-in user can belong to several businesses, each business owns one canonical operational workspace, and access is determined by `mt_business_members` membership and role.

Do not treat the current JSON row keyed by `user_id` as a shared workspace. It is a private owner snapshot. Do not use the one-user `mt_workspace_business_links` bridge as the membership model: it only preserves the original owner's default business mapping.

## Existing state

- `mt_businesses` and `mt_business_members` already model a business and roles: owner, admin, accountant, bookkeeper, and viewer.
- The legacy operational cloud snapshot is `public.mt_business_workspace_data`, keyed by `user_id`. That legacy row is not itself shared with employees; the new business-keyed snapshot and membership RPCs provide the shared path while preserving the old row.
- The Stage B workspace link maps one original user to one relational ledger business. It does not provide an employee invitation flow or a company-level operational snapshot.
- The relational accounting foundation remains unreleased and is not installed in the hosted project.

## New server foundation in this branch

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

This backend slice does not implement member removal, role changes, ownership transfer, or invitation email delivery. The browser team screen is tracked separately and currently supports member/invitation visibility, role-limited invitation creation, one-time invite links, acceptance, and revocation. Accounting-specific rights continue to be enforced by the Stage A journal RPCs: bookkeepers can post ordinary entries but cannot reverse; owner/admin/accountant can reverse.

## Browser RPC adapter (implemented)

`business-shared-workspaces.js` is a small browser-side adapter for the RPC contract above. It is loaded only when Business Mode is opened, normalizes RPC responses, validates business/invitation IDs and workspace revisions, and propagates database authorization/conflict errors without hiding their codes. It never calls the private tables directly and never exposes invitation tokens through list responses. The one-time token is returned only by invitation creation; link construction requires HTTPS (except localhost).

The adapter is connected to Business Mode through the shared-workspace session layer when the release flag is enabled. The production flag remains off until the required migration rollout and verification are separately approved.

## Business-scoped session layer (integrated behind the release gate)

`business-shared-workspace-session.js` provides a testable session manager above the RPC adapter. It maintains the selected business per signed-in user, stores operational snapshots and pending writes under business IDs, performs the legacy owner handoff only when the account has no memberships, supports company creation and workspace switching, and handles optimistic-revision conflicts with explicit local/cloud resolution. A viewer role cannot write. A completed save clears only the matching business pending marker even if the user switches companies while the request is in flight.

The Business Mode app wires the session manager into its shared-workspace path: the business selector, company creation, business-keyed cache, shared hydration/save flow, and conflict resolution are connected. The session and adapter modules are loaded lazily. The release flag `MONEYTRACE_SHARED_BUSINESS_WORKSPACES_ENABLED` remains explicitly `false`, so production continues using the legacy user-keyed path until the hosted database schema is separately deployed and verified.


## Browser integration (implemented behind an off-by-default gate)

Business Mode includes the shared company selector, company creation, business-keyed snapshot hydration/saving, viewer-safe actions, and explicit conflict resolution. The team screen lists members and invitations, creates role-limited invitations, copies one-time HTTPS invite links, accepts a link token from the URL, and revokes pending invitations. Invitation email delivery is not implemented; links must currently be shared manually. Member removal, role changes, and ownership transfer are also outside this release slice.

The release gate is explicitly false in `supabase-config.js` (`MONEYTRACE_SHARED_BUSINESS_WORKSPACES_ENABLED=false`). With it off, the original user-keyed Business Mode sync path remains active. With it on, the shared UI calls the RPC-backed session layer. No hosted migration or production setting has been changed.

## Release readiness: remaining work

1. Create and verify an off-site backup of application schema, application data, and custom roles. Supabase CLI dumps exclude managed `auth` and `storage` schemas; preserve any Storage objects separately if the project uses them.
2. Reconcile the five recorded production migration versions against the checked-in migration files. Do not mark a migration applied unless its exact effects are already present in production.
3. Apply the reviewed accounting foundation, personal-data baseline reconciliation, workspace bridge, dated reversal function, and shared-workspace migration in dependency order, only after the backup and migration-history review are complete.
4. Read back the resulting schema, RLS policies, table/function grants, function search paths, and migration history. Confirm the existing `public.mt_business_workspace_data` row is preserved and the compatibility copy is correct.
5. Run authenticated end-to-end checks with separate owner, admin, accountant, bookkeeper, viewer, and invited-user accounts. Keep the feature flag off until these checks pass; then release the flag separately.
6. Invitation email delivery, member removal, role changes, and ownership transfer require separate implementation and security review. Do not expose a Supabase service-role key in browser code.

## Release safety

- This migration depends on the unreleased Stage A/Stage B accounting schema.
- GitHub Actions applies it only to the disposable local Supabase stack and runs pgTAP tests.
- No hosted Supabase migration, data import, feature flag, email delivery or production setting is changed in this branch.
- Production migration-history reconciliation must be handled as a separate, reviewed rollout before this migration can ever be applied to the hosted project.
