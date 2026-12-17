# Business invitation email setup

Business invitations are sent from the app owner account `solotzvi@gmail.com` using the Gmail API. The social-media account `moneytrace.official@gmail.com` is not used. The function checks that the sender's Google account is the app account and that the signed-in MONEYTRACE user can manage the pending invitation.

## Google setup

1. In the Google Cloud project used by the Supabase Google sign-in provider, enable the Gmail API.
2. Add `https://www.googleapis.com/auth/gmail.send` to the OAuth consent screen's data access scopes. Keep the existing `openid`, `email`, and `profile` scopes.
3. If Google has not verified the consent screen for this sensitive scope, add `solotzvi@gmail.com` as a test user. Google may require app verification before general public use.
4. Confirm the redirect URL `https://solotzvi-commits.github.io/Moneytrace-/` is allowed in Supabase Auth.
5. Apply the `business_invitation_email` database migration and deploy `send-business-invitation` with JWT verification enabled.

When an owner or administrator sends an invitation, MONEYTRACE requests Google's send-mail permission. The Google access token is kept in the current browser tab and sent only to the authenticated Edge Function. That function checks the Google account and invitation permission, then sends the email through Gmail. It does not read the mailbox. After the email is sent, the invitation link opens MONEYTRACE; signing in with the invited verified email automatically joins the shared business.

If permission is declined, the invitation remains pending and the owner can send it later from Team settings. No Gmail password or Resend API key is needed.

