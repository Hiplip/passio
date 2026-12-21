# Private passio

passio stops being a product. It is Philip's own password manager: one account,
no landing page, no sign-up. The vault, its encryption, key handling, recovery,
sign-in and the Chrome extension stay exactly as they are.

## What changes

1. **`/` is a router, not a page.** Signed in: redirect to `/vault` (which goes on
   to `/unlock` when the vault is locked). Signed out: redirect to `/login`.
2. **Sign-up is switched off at the source.** `emailAndPassword.disableSignUp`
   in the Better Auth config, so the public `/api/auth/sign-up/email` route
   refuses too, not just the page. That makes the first-account gate dead code:
   `registrationAllowed`, `REGISTRATION_OPEN`, `account.status` and the user
   create hook (whose only other job was hashing the recovery verifier of a new
   account) all go.
3. **Removed outright:** `/signup` and its form, `buildSignupPayload`, the landing
   components (`landing`, `vault-split`, `try-generator`), `landingCta`, and the
   `--pitch` colour token, which only the landing page used.
4. **The vault key fields become `input: false`.** They were `input: true` only so
   sign-up could send them, and the same flag let Better Auth's `/update-user`
   route, which needs nothing but a session, overwrite them. Found while writing
   the tests below; closing it is part of removing sign-up.
5. **README** says it is Philip's personal password manager. Licence unchanged.

## What does not change

- No schema change, so no migration. The `user` row, its wrapped vault keys and
  the recovery verifier are untouched. The unused `invite` table stays: dropping
  a table is a schema change this work does not need.
- `/login`, `/unlock`, `/recover`, change password, and the extension's
  bearer-token sign-in.

## Tests, written first

- New `server/better-auth/public-routes.test.ts` (db project), both red before
  the config change and green after:
  - a complete, valid sign-up request to the real auth handler is refused, and
    no user row appears;
  - `/update-user` with the owner's session cannot change the protected vault
    key, the recovery wrapping or the recovery verifier.
- `smoke.sh`: `/` expects a redirect for an anonymous request, `/signup` a 404.
- Deleted with their code: landing, vault-split, landing-cta, registration and
  signup-payload tests, and the `account.status` block in `vault.test.ts`.

## Check

`pnpm typecheck`, `pnpm lint`, `pnpm build`, `pnpm smoke` (port 3102), `pnpm test`.

## Needs Philip

- Delete `REGISTRATION_OPEN` from Vercel if it was ever set (it was not, as of
  2026-10-28).
- Recreating an account (a fresh database) now needs sign-up added back. That is
  deliberate: the next step is "Sign in with admin", not a sign-up form.
