import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { requireMasterPassword } from "~/server/api/master-password";
import { createTRPCRouter, protectedProcedure } from "~/server/api/trpc";
import { auth } from "~/server/better-auth";
import { account, user } from "~/server/db/schema";

/** The server cannot read a ciphertext, but it can insist on the envelope. */
const ciphertext = z
  .string()
  .regex(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/, "malformed ciphertext");

/** What the client derives from the master password. Never the password. */
const authHash = z.string().min(8).max(128);

const noVault = () =>
  new TRPCError({ code: "NOT_FOUND", message: "no vault key for this account" });

export const vaultRouter = createTRPCRouter({
  /**
   * The stored email, which salts the master key.
   *
   * Only for deriving the key: no screen shows it, and it must never be replaced
   * by the address admin knows, or the vault stops opening. It is all a session
   * gets before the master password is proven.
   */
  unlockSalt: protectedProcedure.query(async ({ ctx }) => {
    const [row] = await ctx.db
      .select({ email: user.email })
      .from(user)
      .where(eq(user.id, ctx.session.user.id))
      .limit(1);
    if (!row) throw noVault();
    return row;
  }),

  /**
   * The wrapped vault key, in exchange for the auth hash.
   *
   * The session alone is not enough: it proves admin let someone in, and with
   * the wrapped key in hand they could guess master passwords offline, with no
   * limit. A mutation although it changes nothing, because a query would put the
   * hash in the URL, and URLs are logged.
   *
   * Deliberately absent: `recoveryWrappedVaultKey` and `recoveryVerifier`. Those
   * belong only to the recovery flow.
   */
  open: protectedProcedure
    .input(z.object({ authHash }))
    .mutation(async ({ ctx, input }) => {
      await requireMasterPassword(ctx.db, ctx.session.user.id, input.authHash);

      const [row] = await ctx.db
        .select({
          protectedVaultKey: user.protectedVaultKey,
          kdfVersion: user.kdfVersion,
        })
        .from(user)
        .where(eq(user.id, ctx.session.user.id))
        .limit(1);
      if (!row) throw noVault();
      return row;
    }),

  /**
   * Changes the master password.
   *
   * Only the wrapping changes: the vault key inside it is the same key, so no
   * item is re-encrypted and the recovery key keeps working. The client does
   * the unwrap and re-wrap; the server never sees either key.
   *
   * The current auth hash is required even though the session is already valid.
   * Without it a stolen session cookie would be enough to lock the real owner
   * out of their own vault.
   */
  rewrap: protectedProcedure
    .input(
      z.object({
        currentAuthHash: authHash,
        newAuthHash: authHash,
        newProtectedVaultKey: ciphertext,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { credentialId } = await requireMasterPassword(
        ctx.db,
        ctx.session.user.id,
        input.currentAuthHash,
      );
      const { password } = await auth.$context;
      const hashed = await password.hash(input.newAuthHash);

      // Both or neither: with only one of them written, no master password
      // would open the vault.
      await ctx.db.transaction(async (tx) => {
        await tx
          .update(user)
          .set({ protectedVaultKey: input.newProtectedVaultKey })
          .where(eq(user.id, ctx.session.user.id));
        await tx
          .update(account)
          .set({ password: hashed })
          .where(eq(account.id, credentialId));
      });

      return { ok: true as const };
    }),
});
