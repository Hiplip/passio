# Sign in with admin

Goal: admin is the only way to sign in to passio, web and extension. The master password then
unlocks the vault. No screen asks for an email or shows one.

Other side: admin's `docs/specs/2026-12-21-sign-in-with-admin-design.md`. Two things there are out
of date and not followed: `OWNER_EMAIL`, and linking by email.

## The one rule that cannot be broken

The master key is salted with `user.email` (`packages/crypto/src/kdf.ts`). If that value is erased
or changed, the vault never opens again with the master password. Nothing here writes it, the
email admin sends is never read, and `packages/crypto` is not touched. A test compares the whole
user row before and after a sign-in, and a vault frozen before this change must still open.

## Design

1. **Who gets in.** One `account` row, `provider_id = 'admin'`, `account_id =` Philip's user id in
   admin, inserted by Philip. No sign-up, no linking, no matching by email: Better Auth gets a
   stand-in address that matches nobody. The `credential` row stays, as the master password check.
2. **Admin's addresses are constants.** Discovery would call admin on every cold start with no
   timeout. passio verifies the ID token itself: RS256 signature, issuer, audience, expiry, `sub`.
3. **Better Auth's routes are an allowlist** of three: `/sign-in/social`, `/callback/admin`,
   `/sign-out`. Everything else is 404. This matters more than it looks: `/get-session` returns the
   user row, wrapped vault key included, to any session, so guarding the tRPC call alone would have
   protected nothing. `/change-email` would have destroyed the salt.
4. **A session no longer proves the master password**, so it no longer buys the wrapped key.
   `vault.getKeys` becomes `vault.unlockSalt` (the stored email, for derivation only) and
   `vault.open`, which returns the wrapped key only for the right auth hash. `open` is a mutation
   because a query would put the hash in the URL, and URLs are logged.
5. **Rate limit:** 10 wrong tries in 15 minutes, shared by `open` and `rewrap`, counted before the
   check so parallel guesses cannot slip through. The counter is a row in Better Auth's
   `verification` table, which is for short-lived values with an expiry, so there is no migration.
6. **Recovery** needs a session, then the recovery key. The decoy for unknown emails goes with the
   email field.
7. **Extension:** the service worker runs `launchWebAuthFlow` (the popup closes when the window
   opens), checks `state`, and sends the code and verifier to `extension.signIn`. passio exchanges
   them, checks the same admin ID and returns a bearer session. The remembered email is deleted
   from `chrome.storage`. The extension no longer calls `/api/auth`, so those routes lose their
   CORS headers and `trustedOrigins` loses the extension.
8. **Old sessions** are ended by one statement Philip runs after the deploy. passio has no
   migration step that runs on deploy, and code that stayed forever to do it once would be worse.

## Order

Tests with a fake admin first, then server, web, extension, docs, full check.
