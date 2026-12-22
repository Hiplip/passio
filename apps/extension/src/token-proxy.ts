import type { BackgroundRequest, BackgroundResponse } from "./messages";
import type { TokenStore } from "./auth";

/** Injected so this is testable without a browser. */
export type SendToBackground = (req: BackgroundRequest) => Promise<BackgroundResponse>;

const send: SendToBackground = (req) => chrome.runtime.sendMessage(req);

/**
 * A TokenStore for the offscreen document, backed by the service worker.
 *
 * An offscreen document's only extension API is `chrome.runtime`. Touching
 * `chrome.storage` there throws "Cannot read properties of undefined (reading
 * 'local')" - which is exactly what shipped before this existed, because no
 * test on a machine without a browser can reach that code path.
 *
 * Read and clear only: the service worker signs in, so it alone writes a token.
 * Otherwise shaped as a TokenStore so `createCustody` is unchanged: it already took its
 * storage as a dependency.
 */
export function backgroundTokenStore(sendMessage: SendToBackground = send): Omit<TokenStore, "set"> {
  async function ask(req: BackgroundRequest): Promise<BackgroundResponse> {
    const res = await sendMessage(req);
    if (!res.ok) throw new Error(res.error);
    return res;
  }

  return {
    async get() {
      const res = await ask({ target: "background", kind: "tokenRead" });
      return res.ok && res.kind === "tokenRead" && res.token !== null
        ? res.token
        : undefined;
    },
    async remove() {
      await ask({ target: "background", kind: "tokenClear" });
    },
  };
}
