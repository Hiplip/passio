import { toBase64Url, utf8ToBytes } from "@passio/crypto/encoding";

const AUTHORIZE_URL = "https://admin.philipang.com/api/auth/oauth2/authorize";

/** Injected so the flow is testable without a browser. */
export interface AdminSignInDeps {
  /** `https://<extension id>.chromiumapp.org/`, which only Chrome can answer. */
  redirectUri: string;
  /** Opens the window and resolves with the address it ended on. */
  launch(url: string): Promise<string | undefined>;
  /** passio's server redeems the code and answers with a session token. */
  redeem(code: string, codeVerifier: string): Promise<string>;
}

const random = () => toBase64Url(crypto.getRandomValues(new Uint8Array(32)));

/**
 * "Sign in with admin" for the extension: authorization code with PKCE.
 *
 * The extension only ever sees a one-time code. passio's server trades it for
 * admin's answer and gives back an ordinary passio session, so no admin token
 * reaches this device.
 */
export async function signInWithAdmin(deps: AdminSignInDeps): Promise<string> {
  const state = random();
  const verifier = random();
  const challenge = await crypto.subtle.digest("SHA-256", utf8ToBytes(verifier));

  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    response_type: "code",
    client_id: "passio-extension",
    redirect_uri: deps.redirectUri,
    scope: "openid email",
    state,
    code_challenge: toBase64Url(new Uint8Array(challenge)),
    code_challenge_method: "S256",
  }).toString();

  const landed = await deps.launch(url.toString());
  if (!landed?.startsWith(deps.redirectUri)) throw new Error("Sign-in was not finished.");

  const answer = new URL(landed).searchParams;
  const code = answer.get("code");
  // Without the state check, an answer to somebody else's sign-in would do.
  if (!code || answer.get("state") !== state) {
    throw new Error("Admin did not sign you in. Try again.");
  }
  return deps.redeem(code, verifier);
}
