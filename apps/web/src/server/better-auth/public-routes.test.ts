import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { auth } from "~/server/better-auth";
import { EXTENSION_ORIGIN } from "~/server/cors";
import { db } from "~/server/db";
import { account, session, user } from "~/server/db/schema";
import { fakeAdmin } from "~/test/fake-admin";
import { FROZEN } from "~/test/frozen-vault";
import {
  ADMIN_ID, authRequest, BASE, OWNER_ID, removeOwner, seedOwner, webSignIn,
} from "~/test/linked-owner";

/**
 * Better Auth mounts dozens of routes of its own under /api/auth. Only the
 * three that admin's sign-in needs may answer. Each request here is complete,
 * well formed, signed in and same-origin, so a refusal can only come from the
 * allowlist, and the database is read afterwards: a refusal that still wrote is
 * no refusal.
 */
beforeEach(() => seedOwner());
afterEach(async () => {
  vi.unstubAllGlobals();
  await removeOwner();
});

const CLOSED: ["GET" | "POST", string, Record<string, unknown>?][] = [
  // The old login: even the right email and password hash.
  ["POST", "/sign-in/email", { email: FROZEN.email, password: FROZEN.authHash }],
  ["POST", "/sign-up/email", { email: "stranger@example.test", name: "S", password: "a-long-password" }],
  // Would destroy the salt of the vault's key.
  ["POST", "/change-email", { newEmail: "other@example.test" }],
  ["POST", "/update-user", { protectedVaultKey: "v1.attacker.key", name: "x" }],
  ["POST", "/change-password", { currentPassword: FROZEN.authHash, newPassword: "a-long-password" }],
  ["POST", "/verify-password", { password: FROZEN.authHash }],
  ["POST", "/request-password-reset", { email: FROZEN.email }],
  ["POST", "/delete-user", { password: FROZEN.authHash }],
  ["POST", "/link-social", { provider: "admin", callbackURL: "/" }],
  ["POST", "/unlink-account", { providerId: "admin" }],
  // Would return the user row, wrapped keys included.
  ["GET", "/get-session"],
  ["GET", "/ok"],
  // Not a way round the exact match.
  ["POST", "/sign-in/email/", { email: FROZEN.email, password: FROZEN.authHash }],
  ["POST", "//sign-in/email", { email: FROZEN.email, password: FROZEN.authHash }],
  ["GET", "/callback/google?code=c&state=s"],
];

const rows = async () => ({
  user: await db.select().from(user).where(eq(user.id, OWNER_ID)),
  accounts: await db.select().from(account).where(eq(account.userId, OWNER_ID)).orderBy(account.id),
  sessions: await db.select().from(session).where(eq(session.userId, OWNER_ID)),
});

describe("Better Auth's own routes", () => {
  it("answer 404 to everything but admin's sign-in, and change nothing", async () => {
    fakeAdmin("passio", ADMIN_ID);
    const { cookie } = await webSignIn();
    const before = await rows();

    for (const [method, path, body] of CLOSED) {
      const response = await authRequest(method, path, { body, headers: { cookie } });
      expect(response.status, `${method} ${path}`).toBe(404);
    }

    expect(await rows()).toEqual(before);
    const strangers = await db.select().from(user).where(eq(user.email, "stranger@example.test"));
    expect(strangers).toHaveLength(0);
  });

  it("take no ID token from the browser", async () => {
    const response = await authRequest("POST", "/sign-in/social", {
      body: { provider: "admin", idToken: { token: "a.b.c" } },
    });
    expect(response.ok).toBe(false);
  });

  it("sign out ends the session", async () => {
    fakeAdmin("passio", ADMIN_ID);
    const { cookie } = await webSignIn();
    expect((await authRequest("POST", "/sign-out", { body: {}, headers: { cookie } })).ok).toBe(true);
    expect((await rows()).sessions).toHaveLength(0);
  });

  it("grant the extension's origin nothing: it signs in through tRPC", async () => {
    fakeAdmin("passio", ADMIN_ID);
    const { cookie } = await webSignIn();
    const signOut = (origin: string) =>
      authRequest("POST", "/sign-out", { body: {}, headers: { origin, cookie } });

    // Better Auth drops its origin check when it notices a test runner.
    const context = await auth.$context;
    const { skipOriginCheck } = context;
    context.skipOriginCheck = false;
    try {
      const refused = await signOut(EXTENSION_ORIGIN);
      expect(refused.status).toBe(403);
      expect(refused.headers.has("access-control-allow-origin")).toBe(false);
      expect((await signOut(BASE)).status).toBe(200);
    } finally {
      context.skipOriginCheck = skipOriginCheck;
    }
  });
});
