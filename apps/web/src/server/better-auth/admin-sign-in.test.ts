import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { decryptItem, encryptItem, itemAad } from "@passio/crypto";

import { createCustody } from "../../../../extension/src/custody";
import { errorCode } from "@passio/core/api-error";
import { attemptUnlock } from "~/lib/auth/unlock";
import { db } from "~/server/db";
import { account, session, user } from "~/server/db/schema";
import { fakeAdmin, foreignKey } from "~/test/fake-admin";
import { FROZEN } from "~/test/frozen-vault";
import {
  ADMIN_ID, authRequest, BASE, OWNER_ID, removeOwner, seedOwner, startWebSignIn,
  trpcClient, webSignIn,
} from "~/test/linked-owner";

vi.mock("@passio/crypto/worker/client", async () => {
  const { performDerivation } = await import("@passio/crypto/worker/derive");
  return { deriveInWorker: performDerivation };
});

const sessions = () => db.select().from(session).where(eq(session.userId, OWNER_ID));
const ownerRow = async () =>
  (await db.select().from(user).where(eq(user.id, OWNER_ID)))[0]!;
const accounts = () =>
  db.select().from(account).where(eq(account.userId, OWNER_ID)).orderBy(account.id);

const exchange = () =>
  trpcClient({}).extension.signIn.mutate({
    code: "one-time-code",
    codeVerifier: "v".repeat(43),
  });

beforeEach(() => seedOwner());
afterEach(async () => {
  vi.unstubAllGlobals();
  await removeOwner();
});

describe("web sign-in", () => {
  it("asks admin for exactly what its contract allows, without contacting admin", async () => {
    const admin = fakeAdmin("passio", ADMIN_ID);
    const { url } = await startWebSignIn();

    expect(url.origin + url.pathname).toBe(
      "https://admin.philipang.com/api/auth/oauth2/authorize",
    );
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      response_type: "code",
      client_id: "passio",
      scope: "openid email",
      redirect_uri: `${BASE}/api/auth/callback/admin`,
      code_challenge_method: "S256",
    });
    expect(admin.requests).toEqual([]);
  });

  it("signs in the linked account and writes nothing to it", async () => {
    // The email is the salt of the vault's key. If signing in ever touched it,
    // the vault could never be opened again.
    const admin = fakeAdmin("passio", ADMIN_ID);
    const before = { user: await ownerRow(), accounts: await accounts() };

    expect((await webSignIn()).location).toBe("/unlock");

    expect(await ownerRow()).toEqual(before.user);
    expect(await accounts()).toEqual(before.accounts);
    expect(await sessions()).toHaveLength(1);

    // client_secret_post: the secret is in the form, never in a Basic header.
    expect(admin.tokenBodies[0]!.get("client_secret")).toBe("test-admin-client-secret");
    expect(admin.tokenBodies[0]!.get("code_verifier")).toBeTruthy();
    expect(admin.tokenHeaders[0]!.has("authorization")).toBe(false);
  });

  it("gives another admin ID nothing", async () => {
    fakeAdmin("passio", "test-admin-user-2");
    expect((await webSignIn()).location).toMatch(/^\/login\?error=/);
    expect(await sessions()).toHaveLength(0);
    expect(await accounts()).toHaveLength(2);
  });

  it("never links by email, even when admin sends the stored address", async () => {
    await seedOwner({ linked: false });
    const admin = fakeAdmin("passio", ADMIN_ID);
    admin.claims.email = FROZEN.email;

    expect((await webSignIn()).location).toMatch(/^\/login\?error=/);
    expect(await sessions()).toHaveLength(0);
    expect(await accounts()).toHaveLength(1);
  });

  it("comes back to the sign-in page when admin is down or the link is stale", async () => {
    const admin = fakeAdmin("passio", ADMIN_ID);
    admin.down = true;
    expect((await webSignIn()).location).toMatch(/^\/login\?error=/);

    const stale = await authRequest("GET", "/callback/admin?code=c&state=old");
    expect(stale.headers.get("location")).toMatch(/\/login\?error=/);
  });
});

const BAD_TOKENS: [string, Record<string, unknown>][] = [
  ["made for another app", { aud: "revio" }],
  ["from another issuer", { iss: "https://evil.example" }],
  ["that has expired", { exp: Math.floor(Date.now() / 1000) - 60 }],
  ["with no expiry", { exp: undefined }],
  ["with no ID", { sub: undefined }],
];

describe("ID tokens", () => {
  it.each(BAD_TOKENS)("refuses one %s", async (_name, claims) => {
    Object.assign(fakeAdmin("passio", ADMIN_ID).claims, claims);
    expect((await webSignIn()).location).toMatch(/^\/login\?error=/);

    vi.unstubAllGlobals();
    Object.assign(fakeAdmin("passio-extension", ADMIN_ID).claims, claims);
    await expect(exchange()).rejects.toThrow();
    expect(await sessions()).toHaveLength(0);
  });

  it("refuses one signed by another key", async () => {
    fakeAdmin("passio", ADMIN_ID).key = foreignKey;
    expect((await webSignIn()).location).toMatch(/^\/login\?error=/);

    vi.unstubAllGlobals();
    fakeAdmin("passio-extension", ADMIN_ID).key = foreignKey;
    await expect(exchange()).rejects.toThrow();
    expect(await sessions()).toHaveLength(0);
  });

  it("does not let the web app and the extension use each other's", async () => {
    fakeAdmin("passio-extension", ADMIN_ID);
    expect((await webSignIn()).location).toMatch(/^\/login\?error=/);

    vi.unstubAllGlobals();
    fakeAdmin("passio", ADMIN_ID);
    await expect(exchange()).rejects.toThrow();
    expect(await sessions()).toHaveLength(0);
  });
});

describe("extension sign-in", () => {
  it("exchanges the code as a public client and returns a working session", async () => {
    const admin = fakeAdmin("passio-extension", ADMIN_ID);
    const before = await ownerRow();

    const { token } = await exchange();

    expect(Object.fromEntries(admin.tokenBodies[0]!)).toEqual({
      grant_type: "authorization_code",
      code: "one-time-code",
      redirect_uri: "https://olifgfoaipigflfaiadpjalokaoonjjo.chromiumapp.org/",
      code_verifier: "v".repeat(43),
      client_id: "passio-extension",
    });
    const items = await trpcClient({ authorization: `Bearer ${token}` }).item.list.query();
    expect(items).toHaveLength(1);
    expect(await ownerRow()).toEqual(before);
  });

  it.each([
    ["another admin ID", true, "test-admin-user-2"],
    ["an ID nobody linked", false, ADMIN_ID],
    // The credential row's own account id must not work as an admin ID.
    ["the owner's passio ID", true, OWNER_ID],
  ])("gives %s nothing", async (_name, linked, sub) => {
    await seedOwner({ linked });
    fakeAdmin("passio-extension", sub);
    expect(await exchange().catch(errorCode)).toBe("UNAUTHORIZED");
    expect(await sessions()).toHaveLength(0);
  });
});

describe("a vault made before admin", () => {
  it("still opens on the web with the same master password", async () => {
    fakeAdmin("passio", ADMIN_ID);
    const { cookie } = await webSignIn();
    const api = trpcClient({ cookie });

    const result = await attemptUnlock(FROZEN.password, api);
    if (!result.ok) throw new Error(result.reason);

    const [row] = await api.item.list.query();
    expect(
      await decryptItem(row!.ciphertext, result.vaultKey, itemAad(FROZEN.itemId)),
    ).toMatchObject({ title: "GitHub", password: "s3cret" });

    // And what it seals now is readable by the same key.
    const sealed = await encryptItem({ title: "x" }, result.vaultKey, itemAad("1"));
    expect(await decryptItem(sealed, result.vaultKey, itemAad("1"))).toEqual({ title: "x" });
  });

  it("still opens in the extension with the same master password", async () => {
    fakeAdmin("passio-extension", ADMIN_ID);
    let stored: string | null = (await exchange()).token;
    const { performDerivation } = await import("@passio/crypto/worker/derive");
    const unused = () => Promise.reject(new Error("not used here"));

    const custody = createCustody({
      derive: (email, password) => performDerivation(password, email),
      readToken: () => Promise.resolve(stored),
      clearToken: () => {
        stored = null;
        return Promise.resolve();
      },
      api: (token) => {
        const api = trpcClient({ authorization: `Bearer ${token}` });
        return {
          unlockSalt: () => api.vault.unlockSalt.query(),
          open: (authHash) => api.vault.open.mutate({ authHash }),
          listItems: () => api.item.list.query(),
          listDeletedItems: unused, createItem: unused, updateItem: unused,
          deleteItem: unused, restoreItem: unused, listFolders: unused,
          createFolder: unused, renameFolder: unused, deleteFolder: unused,
        };
      },
    });

    await custody.unlock(FROZEN.password);
    expect(await custody.fieldValue(FROZEN.itemId, "password")).toBe("s3cret");
  });
});

describe("admin alone", () => {
  it("does not yield the wrapped key by any route", async () => {
    fakeAdmin("passio", ADMIN_ID);
    const { cookie } = await webSignIn();
    const api = trpcClient({ cookie });

    const seen = [
      JSON.stringify(await api.vault.unlockSalt.query()),
      JSON.stringify(await api.recovery.getWrappedKey.query()),
      JSON.stringify(await api.item.list.query()),
    ];
    for (const path of ["/get-session", "/list-sessions", "/list-accounts"]) {
      const response = await authRequest("GET", path, { headers: { cookie } });
      expect(response.status, path).toBe(404);
      seen.push(await response.text());
    }
    expect(await api.vault.open.mutate({ authHash: "w".repeat(43) }).catch(errorCode)).toBe(
      "FORBIDDEN",
    );
    expect(seen.join()).not.toContain(FROZEN.protectedVaultKey);
  });

  it("reports a wrong password as one, and nothing more", async () => {
    fakeAdmin("passio", ADMIN_ID);
    const api = trpcClient({ cookie: (await webSignIn()).cookie });
    expect(await attemptUnlock("not the master password", api)).toEqual({
      ok: false,
      reason: "wrong-password",
    });
  });
});
