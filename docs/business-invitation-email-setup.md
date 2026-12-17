# Business invitation email setup

MONEYTRACE sends a business invitation from the authenticated app through the `send-business-invitation` Supabase Edge Function. The function reads the invitation email, role, business name, expiry, and one-time token from a permission-checked RPC. The browser sends only the invitation ID; the token is never exposed by invitation-list calls.

## One-time setup

1. Verify a sender domain with Resend and create an API key allowed to send mail from that domain. A Gmail address alone cannot be used as a verified sender domain.
2. In the Moneytrace Supabase project, run the `business_invitation_email` migration and deploy `send-business-invitation` with JWT verification enabled.
3. Add these Edge Function secrets in Supabase:
   - `RESEND_API_KEY`: the Resend API key.
   - `INVITE_FROM_EMAIL`: an email address on the verified sender domain, such as `team@example.com`.
4. Confirm the app's canonical URL is allowed for Supabase Auth redirects: `https://solotzvi-commits.github.io/Moneytrace-/`.

The function sends to the email saved with the invitation. When the recipient opens the link and signs in with that same verified email, MONEYTRACE accepts the invitation and opens the shared business automatically. If the sender is not configured or the provider rejects a message, the app reports that the email was not sent and offers the one-time link as a fallback.

