import { redirect } from "next/navigation";

import { getSession } from "~/server/better-auth/server";

/**
 * Not a page, a router. passio is one person's vault, so there is nothing to
 * show a stranger: signed out goes to /login, signed in goes to /vault.
 *
 * /vault is as far as the server can route. It redirects onward to /unlock if
 * the vault is locked, and locked versus unlocked is a client-side distinction:
 * the server cannot know whether the vault key is in memory.
 */
export default async function Home() {
  const session = await getSession();
  redirect(session ? "/vault" : "/login");
}
