import { createAuthClient } from "better-auth/react";

/** Signing in through admin and signing out. Nothing in the browser reads the
 *  session: the route that would return it is closed. */
export const authClient = createAuthClient();
