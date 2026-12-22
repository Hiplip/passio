import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer, genericOAuth } from "better-auth/plugins";

import { env } from "~/env";
import { KDF_VERSION } from "@passio/crypto";
import { adminProvider } from "~/server/better-auth/admin";
import { db } from "~/server/db";

/**
 * Where this instance answers.
 *
 * Locally that comes from BETTER_AUTH_URL. On Vercel it is the value Vercel
 * injects on each deploy: the shortest production custom domain, which is
 * passio.philipang.com. Previews get the same value, so nobody can sign in on
 * one: admin sends the browser back to production.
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
 * Better Auth holds the session, and admin is the only way to get one.
 *
 * There is no `emailAndPassword` block on purpose. The master password never
 * signs anyone in: it opens the vault, and the server only checks a hash derived
 * from it (server/api/master-password.ts) against the `credential` account row,
 * which stays in the database for exactly that.
 *
 * Which of Better Auth's own routes may answer is decided in
 * app/api/auth/[...all]/route.ts.
 */
export const auth = betterAuth({
  secret: env.BETTER_AUTH_SECRET,
  baseURL: resolveBaseURL(),

  /**
   * `bearer` is for the extension, which replays its session token as
   * `Authorization: Bearer`.
   *
   * Cookies cannot reach a chrome-extension:// origin without SameSite=None on
   * the web app's session cookie, which would weaken CSRF posture on the site
   * itself purely to serve the extension. A bearer token keeps the two clients
   * independent. It is also not very sensitive here: in a zero-knowledge design
   * a session token buys ciphertext and nothing else.
   */
  plugins: [bearer(), genericOAuth({ config: [adminProvider(env.ADMIN_CLIENT_SECRET)] })],

  // A stale or repeated sign-in link lands on the sign-in page with a message.
  onAPIError: { errorURL: "/login" },

  account: {
    // Which admin user owns the vault is one row in the database. Never link by
    // email, and never write to that row: admin's tokens are not needed again.
    accountLinking: { enabled: false },
    updateAccountOnSignIn: false,
  },

  database: drizzleAdapter(db, {
    provider: "pg",
  }),

  user: {
    additionalFields: {
      // Vault key material. `input: false` keeps Better Auth from writing it
      // and `returned: false` from reading it out with the session: a session
      // proves only that admin let someone in, never the master password. They
      // change only through tRPC, behind the master password or the recovery
      // key. The verifier is stored hashed, never as received.
      protectedVaultKey: { type: "string", required: true, input: false, returned: false },
      recoveryWrappedVaultKey: { type: "string", required: true, input: false, returned: false },
      recoveryVerifier: { type: "string", required: true, input: false, returned: false },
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
