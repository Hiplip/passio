import { errorCode } from "@passio/core/api-error";
import { unwrapVaultKey, type VaultKey } from "@passio/crypto";
import { deriveInWorker } from "@passio/crypto/worker/client";

/** The two calls unlocking makes, as the tRPC client shapes them. */
export interface VaultApi {
  vault: {
    unlockSalt: { query(): Promise<{ email: string }> };
    open: {
      mutate(input: { authHash: string }): Promise<{ protectedVaultKey: string }>;
    };
  };
}

export type UnlockFailure =
  | "wrong-password"
  | "too-many-tries"
  | "signed-out"
  | "unreachable";

export type UnlockResult =
  | { ok: true; vaultKey: VaultKey }
  | { ok: false; reason: UnlockFailure };

export function unlockFailure(error: unknown): UnlockFailure {
  switch (errorCode(error)) {
    case "FORBIDDEN":
      return "wrong-password";
    case "TOO_MANY_REQUESTS":
      return "too-many-tries";
    case "UNAUTHORIZED":
      return "signed-out";
    default:
      return "unreachable";
  }
}

/**
 * Unlocks the vault: derives on this device, proves the master password to the
 * server with the auth hash, and unwraps the key that comes back.
 *
 * The server hands the wrapped key over only for the right hash, because a
 * session proves nothing but a sign-in to admin. It still learns neither the
 * password nor the vault key.
 *
 * Returns a result rather than throwing: a wrong password is an expected
 * outcome of normal use, not an exceptional one.
 */
export async function attemptUnlock(
  masterPassword: string,
  api: VaultApi,
): Promise<UnlockResult> {
  let protectedVaultKey: string;
  let derived: Awaited<ReturnType<typeof deriveInWorker>>;
  try {
    const { email } = await api.vault.unlockSalt.query();
    derived = await deriveInWorker(masterPassword, email);
    ({ protectedVaultKey } = await api.vault.open.mutate({ authHash: derived.authHash }));
  } catch (error) {
    return { ok: false, reason: unlockFailure(error) };
  }

  try {
    // Left non-extractable: unlocking never needs the raw bytes back, so an
    // XSS payload that reaches the key still cannot export it.
    return {
      ok: true,
      vaultKey: await unwrapVaultKey(protectedVaultKey, derived.stretchedKey, "master"),
    };
  } catch {
    // The hash was right but the wrapping will not open: a damaged stored key.
    // Nothing useful separates that from a wrong password on screen.
    return { ok: false, reason: "wrong-password" };
  }
}
