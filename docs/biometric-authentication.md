# Passkey and biometric sign-in

## Supported application platforms

MONEYTRACE currently runs as a browser application and installable PWA. The repository contains Capacitor dependencies and sample Android files, but it has no generated `android/` or `ios/` application project. The implementation therefore uses the browser WebAuthn platform authenticator, not a native biometric plugin. On a supported device, the browser or operating system may verify a passkey with Face ID, Touch ID, a fingerprint, or the device screen lock. The user’s device decides which method it offers.

## User experience and data handling

- A signed-in user can enable a per-device passkey unlock requirement under **Settings → Security**. Registering a passkey requires an authenticated MONEYTRACE account; Supabase verifies the current user before registration.
- When that user’s Supabase session is restored on the same device, the financial interface remains behind the sign-in gate until a passkey succeeds. Email/password and Google remain available as recovery paths. A user can also sign out from the gate and use another account.
- Disabling the per-device unlock requirement removes the local preference but leaves the account’s passkeys registered. Individual passkeys can be removed from the account in Security settings; removal may affect other devices that sync the same passkey.
- The browser/OS handles biometric data and credential storage. MONEYTRACE does not read or store face or fingerprint data. Supabase Auth stores and verifies the public-key credential; the private key remains with the passkey provider.
- The current Supabase client stores its existing auth session in browser `localStorage`. The startup gate is not encryption of that browser storage or protection from malicious same-origin scripts. Keep the browser/device account protected and continue normal web security controls.

## Supabase configuration dependency

Supabase JavaScript passkey support is currently experimental and requires `@supabase/supabase-js` 2.105.0 or newer, client opt-in, and the project Auth Passkeys feature enabled. The app opts in and pins version 2.105.0. If the service has not enabled passkeys, the app reports that state and keeps normal sign-in available.

Before enabling this in a hosted project, an operator must configure Supabase Auth Passkeys and the WebAuthn relying-party display name, relying-party ID, and allowed origins for the hosted MONEYTRACE origin. This implementation does not change production Supabase settings. For the current GitHub Pages host, verify the exact RP ID/origin in Supabase Auth configuration before activation. The host-specific configuration is not a database migration.

## Validation limits

Automated tests mock the Supabase passkey API and verify authentication gating, account scoping, unlock preference persistence, and credential removal. They do not perform a real platform biometric ceremony. End-to-end validation still requires a configured Supabase Auth project and supported browser/device. Native Android and iOS biometric APIs require separate work if native Capacitor projects are added later.
