import { beforeAll, describe, expect, it, vi } from "vitest";

import { decryptItem, itemAad } from "@passio/crypto";

import { FROZEN } from "~/test/frozen-vault";

import { attemptUnlock, type VaultApi } from "./unlock";

vi.mock("@passio/crypto/worker/client", async () => {
  const { performDerivation: derive } = await import("@passio/crypto/worker/derive");
  return { deriveInWorker: derive };
});

const AAD = itemAad(FROZEN.itemId);
const refused = (code: string) => Object.assign(new Error(code), { data: { code } });

/** Answers like the server: the wrapped key only for the right hash. */
function server({
  email = FROZEN.email,
  protectedVaultKey = FROZEN.protectedVaultKey,
  fail,
}: { email?: string; protectedVaultKey?: string; fail?: Error } = {}) {
  const open = vi.fn(({ authHash }: { authHash: string }) => {
    if (fail) return Promise.reject(fail);
    return authHash === FROZEN.authHash
      ? Promise.resolve({ protectedVaultKey })
      : Promise.reject(refused("FORBIDDEN"));
  });
  const api: VaultApi = {
    vault: {
      unlockSalt: { query: () => Promise.resolve({ email }) },
      open: { mutate: open },
    },
  };
  return { api, open };
}

describe("attemptUnlock", () => {
  let opened: Awaited<ReturnType<typeof attemptUnlock>>;
  let sent: unknown[];
  beforeAll(async () => {
    const { api, open } = server();
    opened = await attemptUnlock(FROZEN.password, api);
    sent = open.mock.calls.flat();
  });

  it("opens a vault made before admin, with the same master password", async () => {
    if (!opened.ok) throw new Error(opened.reason);
    expect(await decryptItem(FROZEN.itemCiphertext, opened.vaultKey, AAD)).toEqual({
      type: "login", title: "GitHub", username: "ada", password: "s3cret",
    });
  });

  it("sends the auth hash and never the password", () => {
    expect(sent).toEqual([{ authHash: FROZEN.authHash }]);
  });

  it("leaves the unwrapped key non-extractable", async () => {
    if (!opened.ok) throw new Error(opened.reason);
    expect(opened.vaultKey.extractable).toBe(false);
    await expect(crypto.subtle.exportKey("raw", opened.vaultKey)).rejects.toThrow();
  });

  it("reports a wrong password without throwing", async () => {
    expect(await attemptUnlock("the wrong one", server().api)).toEqual({
      ok: false, reason: "wrong-password",
    });
  });

  it("fails with any other email, since the email is the salt", async () => {
    // Why the stored email must never be replaced by the one admin knows.
    const { api } = server({ email: "other@example.com" });
    expect(await attemptUnlock(FROZEN.password, api)).toEqual({
      ok: false, reason: "wrong-password",
    });
  });

  it.each([
    ["TOO_MANY_REQUESTS", "too-many-tries"],
    ["UNAUTHORIZED", "signed-out"],
    ["INTERNAL_SERVER_ERROR", "unreachable"],
  ])("tells %s apart as %s", async (code, reason) => {
    const { api } = server({ fail: refused(code) });
    expect(await attemptUnlock(FROZEN.password, api)).toEqual({ ok: false, reason });
  });

  it("does not call a dropped connection a wrong password", async () => {
    const { api } = server({ fail: new TypeError("fetch failed") });
    expect(await attemptUnlock(FROZEN.password, api)).toEqual({
      ok: false, reason: "unreachable",
    });
  });

  it("reports failure rather than throwing on a damaged stored key", async () => {
    const parts = FROZEN.protectedVaultKey.split(".");
    const payload = Buffer.from(parts[2]!, "base64url");
    payload[0] = payload[0]! ^ 0x01;
    const tampered = `${parts[0]}.${parts[1]}.${payload.toString("base64url")}`;
    for (const protectedVaultKey of ["not-a-cipher-string", tampered]) {
      const { api } = server({ protectedVaultKey });
      expect((await attemptUnlock(FROZEN.password, api)).ok).toBe(false);
    }
  });
});
