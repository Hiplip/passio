import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer } from "better-auth/plugins";

import { env } from "~/env";
import { KDF_VERSION } from "@passio/crypto";
import { EXTENSION_ORIGIN } from "~/server/cors";
import { db } from "~/server/db";

/**
 * Where this instance answers.
 *
 * Locally that comes from BETTER_AUTH_URL. On Vercel it is the value Vercel
 * injects on each deploy: the shortest production custom domain, which is
 * passio.philipang.com. Previews get the same value, so they too accept only
 * that origin (plus the extension's) on cookie-carrying requests.
 */
function resolveBaseURL(): string {
  if (env.BETTER_AUTH_URL) return env.BETTER_AUTH_URL;
  if (env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  throw new Error(
    "Set BETTER_AUTH_URL: no explicit base URL and not running on Vercel.",
  );
}

/**
 * Better Auth never sees a master password.
 *
 * The client derives an `authHash` from the master password and sends that in
 * the `password` field. Better Auth then hashes it again with its own default
 * (scrypt) before storage, so the database holds a hash of a hash. We do NOT
 * override `emailAndPassword.password.hash`: the default is exactly right, and
 * overriding it would add hand-written crypto for no gain.
 */
export const auth = betterAuth({
  secret: env.BETTER_AUTH_SECRET,
  baseURL: resolveBaseURL(),

  /** The browser extension is a first-party client living on its own origin. */
  trustedOrigins: [EXTENSION_ORIGIN],

  /**
   * Issues a token in the `set-auth-token` response header, which the extension
   * stores and replays as `Authorization: Bearer`.
   *
   * Cookies cannot reach a chrome-extension:// origin without SameSite=None on
   * the web app's session cookie, which would weaken CSRF posture on the site
   * itself purely to serve the extension. A bearer token keeps the two clients
   * independent. It is also not very sensitive here: in a zero-knowledge design
   * a session token buys ciphertext and nothing else.
   */
  plugins: [bearer()],

  database: drizzleAdapter(db, {
    provider: "pg",
  }),

  emailAndPassword: {
    enabled: true,
    // passio has exactly one account, its owner's. Switched off here rather
    // than by removing a page, because Better Auth mounts its own public
    // /api/auth/sign-up/email route.
    disableSignUp: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    // There is no email provider in this project by design. Recovery is the
    // recovery key, not an email link - in a zero-knowledge design a reset
    // link cannot restore anything anyway.
    requireEmailVerification: false,
  },

  user: {
    additionalFields: {
      // Vault key material. `input: false` keeps every Better Auth route from
      // writing it: /update-user needs only a session, and a stolen session
      // must not be able to replace the wrapped keys and lock the owner out.
      // These change only through tRPC, behind the master password or the
      // recovery key. The verifier is stored hashed, never as received.
      protectedVaultKey: { type: "string", required: true, input: false },
      recoveryWrappedVaultKey: { type: "string", required: true, input: false },
      recoveryVerifier: { type: "string", required: true, input: false },
      kdfVersion: {
        type: "number",
        required: false,
        defaultValue: KDF_VERSION,
        input: false, // server-controlled, never trusted from the client
      },
    },
  },
});

export type Session = typeof auth.$Infer.Session;
