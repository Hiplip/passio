import { TRPCError } from "@trpc/server";
import { and, eq, sql } from "drizzle-orm";

import { auth } from "~/server/better-auth";
import { type db as database } from "~/server/db";
import { account, verification } from "~/server/db/schema";

export const MAX_TRIES = 10;
const WINDOW_MS = 15 * 60 * 1000;

/**
 * Demands proof of the master password, on top of the session.
 *
 * A session only proves that admin let someone in. Whatever this guards must
 * stay out of reach of a person inside admin who does not know the master
 * password.
 *
 * Every try is counted BEFORE it is checked, in one atomic statement, so
 * guesses sent in parallel cannot slip past the limit. The count lives in Better
 * Auth's `verification` table, which exists for short-lived values with an
 * expiry; a right password clears it.
 */
export async function requireMasterPassword(
  db: typeof database,
  userId: string,
  authHash: string,
): Promise<{ credentialId: string }> {
  const id = `unlock-tries:${userId}`;
  const now = new Date();

  const [tries] = await db
    .insert(verification)
    .values({
      id,
      identifier: id,
      value: "1",
      expiresAt: new Date(now.getTime() + WINDOW_MS),
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: verification.id,
      set: {
        value: sql`case when ${verification.expiresAt} <= excluded.created_at
          then '1' else (${verification.value}::int + 1)::text end`,
        expiresAt: sql`case when ${verification.expiresAt} <= excluded.created_at
          then excluded.expires_at else ${verification.expiresAt} end`,
        updatedAt: now,
      },
    })
    .returning({ count: verification.value });

  if (Number(tries!.count) > MAX_TRIES) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: "too many tries, wait 15 minutes",
    });
  }

  const [credential] = await db
    .select({ id: account.id, password: account.password })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "credential")))
    .limit(1);

  const { password } = await auth.$context;
  const valid =
    credential?.password != null &&
    (await password.verify({ hash: credential.password, password: authHash }));

  // FORBIDDEN, not UNAUTHORIZED: the clients read UNAUTHORIZED as "the session
  // is gone" and send you back to admin.
  if (!valid) {
    throw new TRPCError({ code: "FORBIDDEN", message: "incorrect master password" });
  }

  await db.delete(verification).where(eq(verification.id, id));
  return { credentialId: credential.id };
}
