import { createTRPCClient, httpBatchLink } from "@trpc/client";
import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import SuperJSON from "superjson";

import { env } from "~/env";
import { GET as authGet, POST as authPost } from "~/app/api/auth/[...all]/route";
import { POST as trpcPost, GET as trpcGet } from "~/app/api/trpc/[trpc]/route";
import { type AppRouter } from "~/server/api/root";
import { auth } from "~/server/better-auth";
import { db } from "~/server/db";
import { account, item, user, verification } from "~/server/db/schema";
import { FROZEN } from "~/test/frozen-vault";

/** The frozen vault as a row in the dev database, linked to admin the way
 *  Philip links the real one: by hand, with a single account row. */
export const OWNER_ID = "test-admin-owner";
export const ADMIN_ID = "test-admin-user-1";
export const BASE = env.BETTER_AUTH_URL ?? "http://localhost:3000";

export async function removeOwner() {
  await Promise.all([
    db.delete(user).where(eq(user.id, OWNER_ID)), // cascades to the rest
    db.delete(verification).where(eq(verification.id, `unlock-tries:${OWNER_ID}`)),
  ]);
}

/** Hashed once: scrypt is slow and the values never change. */
const hashes = auth.$context.then(async ({ password }) => ({
  recovery: await password.hash(FROZEN.recoveryAuthHash),
  master: await password.hash(FROZEN.authHash),
}));

export async function seedOwner({ linked = true } = {}) {
  const [{ recovery, master }] = await Promise.all([hashes, removeOwner()]);
  const now = new Date();
  const stamps = { createdAt: now, updatedAt: now };

  await db.insert(user).values({
    id: OWNER_ID,
    name: "Owner",
    email: FROZEN.email,
    emailVerified: false,
    protectedVaultKey: FROZEN.protectedVaultKey,
    recoveryWrappedVaultKey: FROZEN.recoveryWrappedVaultKey,
    recoveryVerifier: recovery,
    kdfVersion: 1,
  });
  const credential = {
    id: `${OWNER_ID}-credential`,
    accountId: OWNER_ID,
    providerId: "credential",
    userId: OWNER_ID,
    password: master,
    ...stamps,
  };
  const admin = {
    id: `${OWNER_ID}-admin`,
    accountId: ADMIN_ID,
    providerId: "admin",
    userId: OWNER_ID,
    ...stamps,
  };
  await Promise.all([
    db.insert(account).values(linked ? [credential, admin] : [credential]),
    db
      .insert(item)
      .values({ id: FROZEN.itemId, userId: OWNER_ID, ciphertext: FROZEN.itemCiphertext }),
  ]);
}

export async function authRequest(
  method: "GET" | "POST",
  path: string,
  { body, headers }: { body?: unknown; headers?: Record<string, string> } = {},
): Promise<Response> {
  const request = new NextRequest(`${BASE}/api/auth${path}`, {
    method,
    headers: { "content-type": "application/json", origin: BASE, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return method === "GET" ? authGet(request) : authPost(request);
}

const cookiesOf = (response: Response) =>
  response.headers.getSetCookie().map((c) => c.split(";")[0]!).join("; ");

/** Presses the button. Returns admin's address and the state cookie. */
export async function startWebSignIn() {
  const response = await authRequest("POST", "/sign-in/social", {
    body: { provider: "admin", callbackURL: "/unlock", errorCallbackURL: "/login" },
  });
  const { url } = (await response.json()) as { url: string };
  return { url: new URL(url), cookie: cookiesOf(response) };
}

/** The whole trip through admin, as a browser makes it. */
export async function webSignIn() {
  const { url, cookie } = await startWebSignIn();
  const response = await authRequest(
    "GET",
    `/callback/admin?code=one-time-code&state=${url.searchParams.get("state")}`,
    { headers: { cookie } },
  );
  return { location: response.headers.get("location"), cookie: cookiesOf(response) };
}

/** A real tRPC client over the real route handlers, so what is tested is what
 *  a browser or the extension receives, errors included. */
export function trpcClient(headers: Record<string, string>) {
  return createTRPCClient<AppRouter>({
    links: [
      httpBatchLink({
        url: `${BASE}/api/trpc`,
        transformer: SuperJSON,
        headers: () => headers,
        fetch: (input, init) => {
          const request = new NextRequest(input, {
            method: init?.method,
            headers: init?.headers as Record<string, string>,
            body: init?.body as string | undefined,
          });
          return request.method === "GET" ? trpcGet(request) : trpcPost(request);
        },
      }),
    ],
  });
}
