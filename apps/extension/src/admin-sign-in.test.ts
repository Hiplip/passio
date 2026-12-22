import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import { signInWithAdmin } from "./admin-sign-in";

const REDIRECT = "https://olifgfoaipigflfaiadpjalokaoonjjo.chromiumapp.org/";

/** `answer` builds the address the window ends on from the one it opened. */
function run(answer: (opened: URL) => string | undefined) {
  const launch = vi.fn((url: string) => Promise.resolve(answer(new URL(url))));
  const redeem = vi.fn((_code: string, _verifier: string) => Promise.resolve("TOKEN"));
  return { launch, redeem, result: signInWithAdmin({ redirectUri: REDIRECT, launch, redeem }) };
}

const good = (opened: URL) =>
  `${REDIRECT}?code=CODE&state=${opened.searchParams.get("state")}`;

describe("signInWithAdmin", () => {
  it("asks admin for exactly what its contract allows", async () => {
    const { launch, result } = run(good);
    await result;

    const opened = new URL(launch.mock.calls[0]![0]);
    expect(opened.origin + opened.pathname).toBe(
      "https://admin.philipang.com/api/auth/oauth2/authorize",
    );
    expect(Object.fromEntries(opened.searchParams)).toEqual({
      response_type: "code",
      client_id: "passio-extension",
      redirect_uri: REDIRECT,
      scope: "openid email",
      state: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      code_challenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      code_challenge_method: "S256",
    });
  });

  it("redeems the code with the verifier behind the challenge", async () => {
    const { launch, redeem, result } = run(good);
    expect(await result).toBe("TOKEN");

    const [code, verifier] = redeem.mock.calls[0]!;
    expect(code).toBe("CODE");
    const opened = new URL(launch.mock.calls[0]![0]);
    expect(createHash("sha256").update(verifier).digest("base64url")).toBe(
      opened.searchParams.get("code_challenge"),
    );
    // The verifier is what proves the code is ours, so it must not travel early.
    expect(opened.toString()).not.toContain(verifier);
  });

  it.each([
    ["a closed window", () => undefined],
    ["another site", () => "https://evil.example/?code=CODE"],
    ["another sign-in's state", () => `${REDIRECT}?code=CODE&state=other`],
    ["no state", () => `${REDIRECT}?code=CODE`],
    ["a refusal", (o: URL) => `${REDIRECT}?error=access_denied&state=${o.searchParams.get("state")}`],
  ])("redeems nothing after %s", async (_name, answer) => {
    const { redeem, result } = run(answer);
    await expect(result).rejects.toThrow();
    expect(redeem).not.toHaveBeenCalled();
  });
});
