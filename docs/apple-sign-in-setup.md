# Sign in with Apple setup

MONEYTRACE uses Supabase Auth's Apple OAuth provider for browser and PWA sign-in. The application code starts the OAuth flow and returns users to the canonical app URL:

`https://solotzvi-commits.github.io/Moneytrace-/`

## Apple Developer configuration

1. An active Apple Developer Program account is required.
2. Create or select an App ID and enable **Sign in with Apple**.
3. Create a **Services ID** for web authentication and associate it with the App ID.
4. Configure the Services ID's website domain as `solotzvi-commits.github.io`.
5. Set the Return URL to the Supabase Auth callback:
   `https://kkbbrqatyefevqbccxqp.supabase.co/auth/v1/callback`.
6. Create a Sign in with Apple key. Keep the downloaded `.p8` private and outside this repository.

## Supabase configuration

In Supabase Dashboard → Authentication → Providers → Apple:

- Enable Apple.
- Set the Services ID as the web Client ID.
- Provide the Apple Team ID, Key ID, and generated client secret (JWT).
- Save the configuration and verify the provider is enabled.

The Supabase project must also allow the canonical MONEYTRACE URL in Authentication → URL Configuration → Redirect URLs.

Apple client secrets expire and must be renewed periodically (Apple's current maximum validity is six months). Set a renewal reminder and never commit the private `.p8` key or client secret to GitHub or browser JavaScript.

## Verification

- Test a new Apple account and an existing account.
- Test Apple's private relay email option.
- Confirm the OAuth callback returns to MONEYTRACE and restores the Supabase session.
- Confirm an Apple sign-in does not create a duplicate MONEYTRACE account for an existing user with a different provider. Account linking should only be implemented through a verified, authenticated linking flow.

The UI can be merged before provider credentials are configured, but Apple sign-in will not complete until the provider is enabled in Supabase.
