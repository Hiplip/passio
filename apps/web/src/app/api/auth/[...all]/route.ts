import { toNextJsHandler } from "better-auth/next-js";
import { type NextRequest } from "next/server";

import { auth } from "~/server/better-auth";

const handlers = toNextJsHandler(auth.handler);

/**
 * The only Better Auth routes that answer. Everything else is 404.
 *
 * Better Auth mounts dozens, and several would undo what passio relies on:
 * /change-email would replace the salt of the vault's key and lock it for good,
 * and /get-session hands the user row to any session. An allowlist rather than a
 * list of bad routes, so an upgrade cannot open a new one unnoticed.
 */
const OPEN = {
  GET: ["/api/auth/callback/admin"],
  POST: ["/api/auth/sign-in/social", "/api/auth/sign-out"],
};

function only(method: keyof typeof OPEN) {
  return (request: NextRequest): Promise<Response> | Response =>
    OPEN[method].includes(new URL(request.url).pathname)
      ? handlers[method](request)
      : new Response("Not Found", { status: 404 });
}

export const GET = only("GET");
export const POST = only("POST");
