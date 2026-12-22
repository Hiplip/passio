# passio on passio.philipang.com

Goal: the web app and the Chrome extension both use `https://passio.philipang.com`. Vault
encryption, keys and the pinned extension ID stay as they are.

## What depends on the address

- **Extension API base** (`apps/extension/src/api.ts`, `API_BASE`) and **host permission**
  (`wxt.config.ts`, `host_permissions`): hard-coded to `passio-hiplip.vercel.app`. Both move to
  the new origin. A test pins that the host permission is exactly `${API_BASE}/*`, so the two
  can never drift apart again.
- **Better Auth `baseURL`**: comes from `VERCEL_PROJECT_PRODUCTION_URL`, which Vercel sets per
  deploy to the shortest production custom domain. With `passio.philipang.com` attached, every
  deploy from now on gets it. No code change, comments updated. Checked on the PR preview: a
  cookie carrying POST from the new origin passes Better Auth's origin check, one from the old
  `vercel.app` origin is refused.
- **CORS and `trustedOrigins`**: name only `chrome-extension://<pinned id>`, never a web host.
  Unchanged.
- **Cookies**: the web session cookie is host only and SameSite=Lax. On the new domain it is
  first party, so it works; a cookie set on the old `vercel.app` host does not carry over, so the
  web app needs one fresh sign in. The extension sends `Authorization: Bearer`, never cookies, so
  SameSite does not touch it.

## Old addresses

A 308 from the old `vercel.app` addresses breaks an extension still on the old build: its
bearer request is preflighted, a preflight cannot follow a redirect, and fetch drops the
`Authorization` header on a cross-origin redirect anyway. So the redirect goes on only after
the rebuilt extension is loaded in Chrome.

## Steps

1. Tests first: manifest test expects the new origin and ties it to `API_BASE` (red).
2. Change `API_BASE` and `host_permissions` (green).
3. Comments in `env.js` and `config.ts`, CLAUDE.md, DECISIONS.md.
4. Full check, PR with Hold: yes, check the preview's origin handling.
