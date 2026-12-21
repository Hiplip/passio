import { eq, inArray } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { env } from "~/env";
import { auth } from "~/server/better-auth";
import { db } from "~/server/db";
import { account, session, user } from "~/server/db/schema";

/**
 * Better Auth mounts public routes of its own under /api/auth, beside anything
 * the app defines. Removing a page or a tRPC procedure proves nothing about
 * them, so these tests send the real handler complete, well-formed requests,
 * with a trusted origin so a refusal cannot come from the CSRF check instead,
 * and then read the database: a refusal that still wrote a row is no refusal.
 */
const BASE = env.BETTER_AUTH_URL ?? "http://localhost:3000";

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return auth.handler(
    new Request(`${BASE}/api/auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: BASE, ...headers },
      body: JSON.stringify(body),
    }),
  );
}

const STRANGER_EMAIL = "test-public-routes-stranger@example.test";
const OWNER_ID = "test-public-routes-owner";
const OWNER_TOKEN = "test-public-routes-owner-token";

const OWNER_KEYS = {
  protectedVaultKey: "v1.owner.protected",
  recoveryWrappedVaultKey: "v1.owner.recovery",
  recoveryVerifier: "hashed-verifier-fixture-owner",
};

async function removeCreated() {
  const strangers = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, STRANGER_EMAIL));
  const ids = [OWNER_ID, ...strangers.map((row) => row.id)];
  await db.delete(session).where(inArray(session.userId, ids));
  await db.delete(account).where(inArray(account.userId, ids));
  await db.delete(user).where(inArray(user.id, ids));
}

afterEach(removeCreated);

describe("sign-up", () => {
  it("is refused at the public auth route, and creates no user", async () => {
    const response = await post("/sign-up/email", {
      email: STRANGER_EMAIL,
      name: "Stranger",
      password: "an-auth-hash-of-adequate-length",
      protectedVaultKey: "v1.aaaa.bbbb",
      recoveryWrappedVaultKey: "v1.cccc.dddd",
      recoveryVerifier: "verifier-fixture",
    });

    expect(response.ok).toBe(false);

    const rows = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, STRANGER_EMAIL));
    expect(rows).toHaveLength(0);
  });
});

describe("update-user", () => {
  // A session token is all this route asks for. If it could write vault key
  // material, a stolen session would be enough to replace the wrapped keys and
  // lock the owner out of their own vault for good. Those fields change only
  // through tRPC, which demands the master password or the recovery key.
  it("cannot rewrite the owner's vault key material", async () => {
    const now = new Date();
    await db.insert(user).values({
      id: OWNER_ID,
      name: "Owner",
      email: `${OWNER_ID}@example.test`,
      emailVerified: false,
      ...OWNER_KEYS,
      kdfVersion: 1,
    });
    await db.insert(session).values({
      id: `${OWNER_ID}-session`,
      token: OWNER_TOKEN,
      userId: OWNER_ID,
      expiresAt: new Date(now.getTime() + 60_000),
      createdAt: now,
      updatedAt: now,
    });

    await post(
      "/update-user",
      {
        protectedVaultKey: "v1.attacker.protected",
        recoveryWrappedVaultKey: "v1.attacker.recovery",
        recoveryVerifier: "attacker-verifier",
      },
      { authorization: `Bearer ${OWNER_TOKEN}` },
    );

    const [row] = await db
      .select({
        protectedVaultKey: user.protectedVaultKey,
        recoveryWrappedVaultKey: user.recoveryWrappedVaultKey,
        recoveryVerifier: user.recoveryVerifier,
      })
      .from(user)
      .where(eq(user.id, OWNER_ID));
    expect(row).toEqual(OWNER_KEYS);
  });
});
