import type { TokenStore } from "./auth";

/**
 * Everything that touches chrome.storage, kept in one module on purpose.
 *
 * The offscreen document must never import this. `chrome.runtime` is its only
 * extension API - `chrome.storage` is undefined there - and it reaches storage
 * through the service worker instead (see token-proxy.ts).
 *
 * Keeping these calls out of shared modules is what makes that checkable: the
 * bundle test asserts the offscreen document's whole module graph never
 * mentions chrome.storage, and that assertion only means something if the code
 * genuinely is not in its graph.
 */
const TOKEN_KEY = "passio.session-token";

export const chromeTokenStore: TokenStore = {
  async get() {
    const r = await chrome.storage.local.get(TOKEN_KEY);
    return r[TOKEN_KEY] as string | undefined;
  },
  async set(value) {
    await chrome.storage.local.set({ [TOKEN_KEY]: value });
  },
  async remove() {
    await chrome.storage.local.remove(TOKEN_KEY);
  },
};

const SIGN_IN_ERROR_KEY = "passio.sign-in-error";

/** Why the last sign-in failed. The popup that asked for it has closed by then,
 *  so the reason waits here for the next one. */
export async function keepSignInError(message: string): Promise<void> {
  await chrome.storage.session.set({ [SIGN_IN_ERROR_KEY]: message });
}

/** Reads the reason and forgets it, so it shows once. */
export async function takeSignInError(): Promise<string | null> {
  const r = await chrome.storage.session.get(SIGN_IN_ERROR_KEY);
  await chrome.storage.session.remove(SIGN_IN_ERROR_KEY);
  return (r[SIGN_IN_ERROR_KEY] as string | undefined) ?? null;
}

/** Builds before "Sign in with admin" remembered the email here. The server
 *  supplies it for unlocking now, so nothing keeps a copy on this device. */
export async function forgetStoredEmail(): Promise<void> {
  await chrome.storage.local.remove("passio.email");
}
