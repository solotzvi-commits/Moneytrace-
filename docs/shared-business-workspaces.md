# Shared Business Mode: server foundation

## Decision

Move the operational Business Mode workspace from a user-owned cloud snapshot to a business-owned shared snapshot. A signed-in user can belong to several businesses, each business owns one canonical operational workspace, and access is determined by `mt_business_members` membership and role.

Do not treat the current JSON row keyed by `user_id` as a shared workspace. It is a private owner snapshot. Do not use the one-user `mt_workspace_business_links` bridge as the membership model: it only preserves the original owner's default business mapping.

## Existing state

- `mt_businesses` and `mt_business_members` already model a business and roles: owner, admin, accountant, bookkeeper, and viewer.
- The current operational cloud snapshot is `public.mt_business_workspace_data`, keyed by `user_id`. Employees cannot yet share that data.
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

This slice does not yet implement member removal, role changes, ownership transfer, invitation email delivery, or browser UI. Accounting-specific rights continue to be enforced by the Stage A journal RPCs: bookkeepers can post ordinary entries but cannot reverse; owner/admin/accountant can reverse.

## Browser RPC adapter (implemented)

`business-shared-workspaces.js` is a small browser-side adapter for the RPC contract above. It is loaded only when Business Mode is opened, normalizes RPC responses, validates business/invitation IDs and workspace revisions, and propagates database authorization/conflict errors without hiding their codes. It never calls the private tables directly and never exposes invitation tokens through list responses. The one-time token is returned only by invitation creation; link construction requires HTTPS (except localhost).

The adapter is not yet connected to Business Mode and no release flag is enabled. Existing user-keyed Business Mode sync remains unchanged until the following integration and the required production migration rollout are separately approved.

## Business-scoped session layer (implemented, not yet connected to UI)

`business-shared-workspace-session.js` provides a testable session manager above the RPC adapter. It maintains the selected business per signed-in user, stores operational snapshots and pending writes under business IDs, performs the legacy owner handoff only when the account has no memberships, supports company creation and workspace switching, and handles optimistic-revision conflicts with explicit local/cloud resolution. A viewer role cannot write. A completed save clears only the matching business pending marker even if the user switches companies while the request is in flight.

The release flag `MONEYTRACE_SHARED_BUSINESS_WORKSPACES_ENABLED` is explicitly `false` in the browser config. The current app remains on the existing user-keyed Business Mode implementation. The session manager and adapter are prepared and loaded lazily, but the business selector, team screens, and app-level save/hydrate wiring are still not connected. This is intentional until the hosted database schema is separately deployed and verified.


## Browser integration (implemented behind an off-by-default gate)

Business Mode now contains the first shared-workspace UI integration: it can show the signed-in user's company selector, switch between company snapshots, and create another company. Business-ID snapshots are hydrated and saved through the shared RPC session manager. Viewers can navigate and export data but cannot edit business data or operate accounting mutation controls. Conflict actions use the business-specific revision API rather than the former single-user table.

The gate is explicitly false in `supabase-config.js` (`MONEYTRACE_SHARED_BUSINESS_WORKSPACES_ENABLED=false`). With it off, the original user-keyed Business Mode sync path remains in effect. With it on, the current PR still does not add the team invitation/member management screen or invitation email delivery. No hosted migration or production setting has been changed.

## Remaining integration slice

1. Add a business switcher that calls `mt_list_my_businesses` and selects one business ID.
2. Change local cache and pending-sync keys from user ID to business ID, retaining a migration path for the owner's old local snapshot.
3. Replace direct `mt_business_workspace_data` table calls with the load/save RPCs and business ID. Keep revision conflict handling.
4. Add an invitation screen that creates an invitation and delivers the returned one-time link using a trusted email service. Never put a Supabase service-role key in browser code.
5. Add member list, pending invitation list, revoke, and role-change UX. Member removal and ownership transfer require separate audited RPCs and tests.

## Release safety

- This migration depends on the unreleased Stage A/Stage B accounting schema.
- GitHub Actions applies it only to the disposable local Supabase stack and runs pgTAP tests.
- No hosted Supabase migration, data import, feature flag, email delivery or production setting is changed in this branch.
- Production migration-history reconciliation must be handled as a separate, reviewed rollout before this migration can ever be applied to the hosted project.
