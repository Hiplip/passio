import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { createTRPCRouter, publicProcedure } from "~/server/api/trpc";
import { auth } from "~/server/better-auth";
import { ADMIN_PROVIDER_ID, redeemExtensionCode } from "~/server/better-auth/admin";
import { account } from "~/server/db/schema";

export const extensionRouter = createTRPCRouter({
  /**
   * Finishes the extension's "Sign in with admin".
   *
   * Public because there is no session yet. What it demands instead is a code
   * admin just issued to the extension, and that the admin user behind it is
   * the one linked to this vault. A mutation, so the code is never in a URL.
   */
  signIn: publicProcedure
    .input(
      z.object({
        code: z.string().min(1).max(2048),
        codeVerifier: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const adminId = await redeemExtensionCode(input.code, input.codeVerifier);

      const [linked] = adminId
        ? await ctx.db
            .select({ userId: account.userId })
            .from(account)
            .where(
              and(
                eq(account.providerId, ADMIN_PROVIDER_ID),
                eq(account.accountId, adminId),
              ),
            )
            .limit(1)
        : [];

      if (!linked) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "admin sign-in refused" });
      }

      const { internalAdapter } = await auth.$context;
      const session = await internalAdapter.createSession(linked.userId);
      return { token: session.token };
    }),
});
