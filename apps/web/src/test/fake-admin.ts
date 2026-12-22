import { createSign, generateKeyPairSync } from "node:crypto";

import { vi } from "vitest";

const ADMIN_URL = "https://admin.philipang.com";
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const foreignKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/**
 * Answers for admin's token and key endpoints. Any other address throws, so a
 * test can never reach the real admin.
 */
export function fakeAdmin(audience: "passio" | "passio-extension", sub: string) {
  const now = Math.floor(Date.now() / 1000);
  const state = {
    claims: {
      iss: ADMIN_URL,
      aud: audience,
      sub,
      email: "someone-else@example.test",
      email_verified: true,
      iat: now,
      exp: now + 300,
    } as Record<string, unknown>,
    key: keys.privateKey,
    down: false,
    requests: [] as string[],
    tokenBodies: [] as URLSearchParams[],
    tokenHeaders: [] as Headers[],
  };

  vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    state.requests.push(url);
    if (state.down) return Promise.reject(new TypeError("fetch failed"));

    if (url === `${ADMIN_URL}/api/auth/jwks`) {
      const jwk = keys.publicKey.export({ format: "jwk" });
      return Promise.resolve(
        Response.json({ keys: [{ ...jwk, kid: "test", alg: "RS256", use: "sig" }] }),
      );
    }
    if (url === `${ADMIN_URL}/api/auth/oauth2/token`) {
      state.tokenBodies.push(init?.body as URLSearchParams);
      state.tokenHeaders.push(new Headers(init?.headers));
      const head = `${part({ alg: "RS256", kid: "test" })}.${part(state.claims)}`;
      const signature = createSign("RSA-SHA256").update(head).sign(state.key);
      return Promise.resolve(
        Response.json({
          token_type: "Bearer",
          access_token: "admin-access-token",
          expires_in: 300,
          id_token: `${head}.${signature.toString("base64url")}`,
        }),
      );
    }
    return Promise.reject(new Error(`Unexpected request to ${url}`));
  });

  return state;
}
