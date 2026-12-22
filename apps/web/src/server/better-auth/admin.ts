import { validateToken } from "better-auth/oauth2";
import { type GenericOAuthConfig } from "better-auth/plugins";

import { EXTENSION_ID } from "~/server/cors";

/**
 * admin.philipang.com, the only way to sign in.
 *
 * The addresses are constants on purpose. Better Auth's `discoveryUrl` would
 * call admin on every cold start with no timeout, so an admin outage would take
 * a signed-in vault down with it.
 */
const ADMIN_URL = "https://admin.philipang.com";
const TOKEN_URL = `${ADMIN_URL}/api/auth/oauth2/token`;
const TOKEN_TIMEOUT_MS = 10_000;

export const ADMIN_PROVIDER_ID = "admin";

type ClientId = "passio" | "passio-extension";

/** The permanent ID of the admin user an ID token names, or null if the token
 *  is not one admin signed, for this client, that is still valid. */
async function adminUserId(
  idToken: string | undefined,
  clientId: ClientId,
): Promise<string | null> {
  if (!idToken) return null;
  try {
    const { payload } = await validateToken(idToken, `${ADMIN_URL}/api/auth/jwks`, {
      issuer: ADMIN_URL,
      audience: clientId,
      algorithms: ["RS256"],
      requiredClaims: ["sub", "exp"],
    });
    return payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}

export function adminProvider(clientSecret: string | undefined): GenericOAuthConfig {
  return {
    providerId: ADMIN_PROVIDER_ID,
    clientId: "passio" satisfies ClientId,
    clientSecret,
    authorizationUrl: `${ADMIN_URL}/api/auth/oauth2/authorize`,
    tokenUrl: TOKEN_URL,
    scopes: ["openid", "email"], // admin refuses any other set
    pkce: true,
    disableSignUp: true,
    getUserInfo: async ({ idToken }) => {
      const id = await adminUserId(idToken, "passio");
      // The email admin sends is ignored: the stored one is the salt of the
      // vault's key and must never be matched, replaced or compared. Better
      // Auth stops without an email, so it gets one that can match no account.
      return id ? { id, email: `${id}@admin.invalid`, emailVerified: false } : null;
    },
  };
}

/**
 * Turns the extension's one-time code into the ID of the admin user who got it.
 *
 * `passio-extension` is a public client: what proves the code is its own is the
 * PKCE verifier, so there is no secret to send.
 */
export async function redeemExtensionCode(
  code: string,
  codeVerifier: string,
): Promise<string | null> {
  const clientId: ClientId = "passio-extension";
  try {
    const response = await fetch(TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: `https://${EXTENSION_ID}.chromiumapp.org/`,
        code_verifier: codeVerifier,
        client_id: clientId,
      }),
      redirect: "error",
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const tokens = (await response.json()) as { id_token?: string };
    return await adminUserId(tokens.id_token, clientId);
  } catch {
    return null;
  }
}
