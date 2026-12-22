import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { auth } from "~/server/better-auth";
import { account, session, user } from "~/server/db/schema";

/** The server cannot read a ciphertext, but it can insist on the envelope. */
const ciphertext = z
  .string()
  .regex(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/, "malformed ciphertext");

const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

/**
 * Recovery starts signed in: admin says who you are, the recovery key proves you
 * may reset the master password. Neither is enough alone, and there is no email
 * to type, so there is no account to look up or to guess at.
 */
export const recoveryRouter = createTRPCRouter({
  /**
   * The recovery-key wrapping of the vault key, for the client to unwrap.
   *
   * Safe to hand to any session, unlike the master-password wrapping: the key
   * that opens it is random, not something a person chose, so having it does not
   * make guessing possible.
   */
  getWrappedKey: protectedProcedure.query(async ({ ctx }) => {
    const [row] = await ctx.db
      .select({ recoveryWrappedVaultKey: user.recoveryWrappedVaultKey })
      .from(user)
      .where(eq(user.id, ctx.session.user.id))
      .limit(1);
    if (!row) throw new TRPCError({ code: "NOT_FOUND" });
    return row;
  }),

  /**
   * Redeems a recovery key: proves possession via the stored verifier, then
   * rotates the master password, both wrapped copies of the vault key, and the
   * recovery key itself.
   *
   * The vault key inside those wrappings is unchanged — the client unwrapped it
   * with the old recovery key and re-wrapped the same 32 bytes — which is why
   * no item has to be re-encrypted and why items saved before a recovery are
   * still readable after it.
   */
  recover: protectedProcedure
    .input(
      z.object({
        recoveryAuthHash: z.string().min(1),
        newAuthHash: z.string().min(8).max(128),
        newProtectedVaultKey: ciphertext,
        newRecoveryWrappedVaultKey: ciphertext,
        newRecoveryVerifier: z.string().min(1),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const context = await auth.$context;

      const [existing] = await ctx.db
        .select()
        .from(user)
        .where(eq(user.id, ctx.session.user.id))
        .limit(1);

      if (!existing) throw new TRPCError({ code: "NOT_FOUND" });

      if (
        existing.recoveryLockedUntil &&
        existing.recoveryLockedUntil.getTime() > Date.now()
      ) {
        throw new TRPCError({
          code: "TOO_MANY_REQUESTS",
          message: "too many recovery attempts, try again later",
        });
      }

      const valid = await context.password.verify({
        hash: existing.recoveryVerifier,
        password: input.recoveryAuthHash,
      });

      if (!valid) {
        // Guessing the recovery key has to get expensive quickly.
        const attempts = existing.recoveryFailedAttempts + 1;
        await ctx.db
          .update(user)
          .set({
            recoveryFailedAttempts: attempts,
            recoveryLockedUntil:
              attempts >= MAX_ATTEMPTS
                ? new Date(Date.now() + LOCKOUT_MS)
                : null,
          })
          .where(eq(user.id, existing.id));

        // FORBIDDEN: UNAUTHORIZED means "the session is gone" to the clients.
        throw new TRPCError({ code: "FORBIDDEN", message: "recovery failed" });
      }

      const [hashedAuth, hashedVerifier] = await Promise.all([
        context.password.hash(input.newAuthHash),
        context.password.hash(input.newRecoveryVerifier),
      ]);

      // All or nothing: half of this would lose the vault, with the old recovery
      // key replaced and the new one never shown.
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(user)
          .set({
            protectedVaultKey: input.newProtectedVaultKey,
            recoveryWrappedVaultKey: input.newRecoveryWrappedVaultKey,
            recoveryVerifier: hashedVerifier,
            recoveryKeyCreatedAt: new Date(),
            recoveryFailedAttempts: 0,
            recoveryLockedUntil: null,
          })
          .where(eq(user.id, existing.id));

        // Better Auth keeps the password on the credential account row, so the
        // provider has to be in the WHERE clause: a social account row for the
        // same user must not have a password written into it.
        await tx
          .update(account)
          .set({ password: hashedAuth })
          .where(
            and(
              eq(account.userId, existing.id),
              eq(account.providerId, "credential"),
            ),
          );

        // Anyone holding a live session predates this recovery, and the person
        // recovering has no way to know who that is. Evict them all.
        await tx.delete(session).where(eq(session.userId, existing.id));
      });

      return { ok: true as const };
    }),
});
