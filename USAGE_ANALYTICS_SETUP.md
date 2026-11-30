# MONEYTRACE Usage Analytics — setup

## 1. Database schema

The analytics table is now migration-managed in `supabase/migrations/20261108000000_personal_data_foundation.sql`. Do not run the legacy `supabase/usage-analytics.sql` file against the current Moneytrace production project; its migration history is being reconciled separately.

For a fresh local database, run:

```bash
supabase start
supabase db reset --local --no-seed
```

The hosted Moneytrace project already has `public.app_usage_events`; no manual table-creation step is needed there.

## 2. Grant the owner account admin access

In Supabase Dashboard, open **Authentication → Users**, select the account that should administer MONEYTRACE, and edit its **App Metadata** (not User Metadata) to include:

```json
{ "role": "admin" }
```

Save the change, then sign out and sign back in to MONEYTRACE so the refreshed JWT contains the new app_metadata claim. Never put a service-role key in browser code.

## 3. Verify

- Sign in as a normal user: the **נתוני שימוש** navigation item must remain hidden.
- Sign in as the admin: open **נתוני שימוש**. The dashboard should load aggregate counts from real events.
- Create a valid transaction and navigate between sections. Only the event type, feature name (for feature views), user UUID, and timestamp are stored.
- `transaction_created` is recorded after the local save succeeds. It does not prove cloud synchronization has completed.

## Notes

- Analytics covers authenticated users only.
- App opens are deduplicated once per account/browser per 24 hours.
- Admin read access is enforced by Supabase Row Level Security, not only by hiding the UI.
- The table deliberately excludes transaction descriptions, amounts, account emails, and other financial data.
