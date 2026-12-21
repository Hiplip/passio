import { createTRPCClient, httpBatchLink } from "@trpc/client";
import SuperJSON from "superjson";

// Type-only: pulls the router's SHAPE across, never its code. A value import
// here would drag drizzle, postgres and Better Auth into the extension bundle.
import type { AppRouter } from "@web/server/api/root";

/** The one address the extension talks to. The manifest grants exactly this origin. */
export const API_BASE = "https://passio.philipang.com";

export function createApi(token: string) {
  return createTRPCClient<AppRouter>({
    links: [
      httpBatchLink({
        url: `${API_BASE}/api/trpc`,
        transformer: SuperJSON,
        headers: () => ({ authorization: `Bearer ${token}` }),
      }),
    ],
  });
}

export type Api = ReturnType<typeof createApi>;
