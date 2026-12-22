import { TRPCError } from "@trpc/server";
import { eq, inArray } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { createCaller } from "~/server/api/root";
import { MAX_TRIES } from "~/server/api/master-password";
import { type createTRPCContext } from "~/server/api/trpc";
import { auth } from "~/server/better-auth";
import { db } from "~/server/db";
import { account, user, verification } from "~/server/db/schema";

/**
 * These tests run against the real dev database. Every row they need is created
 * by the test itself and removed in `afterEach`, so a failed run leaves nothing
 * behind. The ids are deliberately distinctive so cleanup is unambiguous.
 */
const USER_A = "test-vault-user-a";
const USER_B = "test-vault-user-b";

const KEYS = {
  [USER_A]: {
    protectedVaultKey: "v1.aaaa.bbbb",
    recoveryWrappedVaultKey: "v1.cccc.dddd",
    recoveryVerifier: "hashed-verifier-fixture-a",
  },
  [USER_B]: {
    protectedVaultKey: "v1.eeee.ffff",
    recoveryWrappedVaultKey: "v1.gggg.hhhh",
    recoveryVerifier: "hashed-verifier-fixture-b",
  },
} as const;

async function seedUser(id: string) {
  await db.insert(user).values({
    id,
    name: "Test",
    email: `${id}@example.test`,
    emailVerified: false,
    ...KEYS[id as keyof typeof KEYS],
    kdfVersion: 1,
  });
  const { password } = await auth.$context;
  await db.insert(account).values({
    id: `${id}-credential`,
    accountId: id,
    providerId: "credential",
    userId: id,
    password: await password.hash(AUTH_HASH),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

const AUTH_HASH = "right-auth-hash-fixture";
const WRONG = { authHash: "wrong-auth-hash-fixture" };
const RIGHT = { authHash: AUTH_HASH };
const triesId = (id: string) => `unlock-tries:${id}`;
const codeOf = (error: unknown) => (error as TRPCError).code;

type Context = Awaited<ReturnType<typeof createTRPCContext>>;
type Session = NonNullable<Context["session"]>;

function sessionFor(id: string): Session {
  const now = new Date();
  return {
    session: {
      id: `${id}-session`,
      token: `${id}-token`,
      userId: id,
      expiresAt: new Date(now.getTime() + 60_000),
      createdAt: now,
      updatedAt: now,
    },
    user: {
      id,
      name: "Test",
      email: `${id}@example.test`,
      emailVerified: false,
      image: null,
      createdAt: now,
      updatedAt: now,
      kdfVersion: 1,
    },
  };
}

function callerFor(id: string | null) {
  const ctx: Context = {
    db,
    session: id ? sessionFor(id) : null,
    headers: new Headers(),
  };
  return createCaller(ctx);
}

afterEach(async () => {
  await db.delete(user).where(inArray(user.id, [USER_A, USER_B]));
  await db
    .delete(verification)
    .where(inArray(verification.id, [triesId(USER_A), triesId(USER_B)]));
});

describe("vault.open", () => {
  it("returns the caller's wrapped vault key", async () => {
    await seedUser(USER_A);

    const result = await callerFor(USER_A).vault.open(RIGHT);

    expect(result.protectedVaultKey).toBe(KEYS[USER_A].protectedVaultKey);
    expect(result.kdfVersion).toBe(1);
  });

  it("rejects an unauthenticated caller", async () => {
    await expect(callerFor(null).vault.open(RIGHT)).rejects.toThrow(
      /UNAUTHORIZED/,
    );

    const error = await callerFor(null)
      .vault.open(RIGHT)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(TRPCError);
    expect((error as TRPCError).code).toBe("UNAUTHORIZED");
  });

  it("never returns the recovery wrapping — that is only used by the recovery flow", async () => {
    await seedUser(USER_A);

    const result = await callerFor(USER_A).vault.open(RIGHT);

    expect(result).not.toHaveProperty("recoveryWrappedVaultKey");
    expect(result).not.toHaveProperty("recoveryVerifier");
    expect(Object.keys(result).sort()).toEqual([
      "kdfVersion",
      "protectedVaultKey",
    ]);
    expect(JSON.stringify(result)).not.toContain(
      KEYS[USER_A].recoveryWrappedVaultKey,
    );
    expect(JSON.stringify(result)).not.toContain(KEYS[USER_A].recoveryVerifier);
  });

  it("never returns another user's key material", async () => {
    await seedUser(USER_A);
    await seedUser(USER_B);

    const result = await callerFor(USER_B).vault.open(RIGHT);

    expect(result.protectedVaultKey).toBe(KEYS[USER_B].protectedVaultKey);
    expect(result.protectedVaultKey).not.toBe(KEYS[USER_A].protectedVaultKey);
  });

  it("gives a valid session with the wrong hash nothing", async () => {
    await seedUser(USER_A);
    const error = await callerFor(USER_A).vault.open(WRONG).catch((e: unknown) => e);
    expect(codeOf(error)).toBe("FORBIDDEN");
  });

  it("stops at the limit even when every guess is sent at once", async () => {
    await seedUser(USER_A);
    const guesses = await Promise.all(
      Array.from({ length: MAX_TRIES + 5 }, () =>
        callerFor(USER_A).vault.open(WRONG).catch(codeOf),
      ),
    );
    expect(guesses.filter((c) => c === "FORBIDDEN")).toHaveLength(MAX_TRIES);
    expect(guesses.filter((c) => c === "TOO_MANY_REQUESTS")).toHaveLength(5);

    // Locked means locked: the right hash is refused too, on both doors.
    expect(await callerFor(USER_A).vault.open(RIGHT).catch(codeOf)).toBe("TOO_MANY_REQUESTS");
    const rewrap = { currentAuthHash: AUTH_HASH, newAuthHash: AUTH_HASH, newProtectedVaultKey: "v1.x.y" };
    expect(await callerFor(USER_A).vault.rewrap(rewrap).catch(codeOf)).toBe("TOO_MANY_REQUESTS");
  });

  it("opens again once the window has passed", async () => {
    await seedUser(USER_A);
    const past = new Date(Date.now() - 1000);
    await db.insert(verification).values({
      id: triesId(USER_A), identifier: triesId(USER_A), value: "99",
      expiresAt: past, createdAt: past, updatedAt: past,
    });
    expect((await callerFor(USER_A).vault.open(RIGHT)).kdfVersion).toBe(1);
  });

  it("forgets the wrong tries after a right one", async () => {
    await seedUser(USER_A);
    await callerFor(USER_A).vault.open(WRONG).catch(() => undefined);
    await callerFor(USER_A).vault.open(RIGHT);
    const rows = await db.select().from(verification).where(eq(verification.id, triesId(USER_A)));
    expect(rows).toHaveLength(0);
  });
});

describe("vault.unlockSalt", () => {
  it("returns the stored email and no key", async () => {
    await seedUser(USER_A);
    expect(await callerFor(USER_A).vault.unlockSalt()).toEqual({
      email: `${USER_A}@example.test`,
    });
  });

  it("needs a session", async () => {
    await expect(callerFor(null).vault.unlockSalt()).rejects.toThrow(/UNAUTHORIZED/);
  });
});

describe("test hygiene", () => {
  it("leaves no seeded rows behind", async () => {
    const rows = await db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, USER_A));
    expect(rows).toHaveLength(0);
  });
});
