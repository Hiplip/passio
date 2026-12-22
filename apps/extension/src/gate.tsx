import { Button } from "@passio/ui/button";
import { CipherReadout } from "@passio/ui/cipher-readout";
import { Field } from "@passio/ui/field";
import { useEffect, useState } from "react";

import { takeSignInError } from "./chrome-storage";
import { vault } from "./client";
import type { VaultState } from "./messages";

/** What stands between a closed vault and an open one: admin's sign-in, then the
 *  master password. Shared by the popup and the full vault page. */
export function Gate({
  state,
  onChange,
}: {
  state: Exclude<VaultState, "unlocked">;
  /** Something moved; the caller re-reads the state. */
  onChange: () => Promise<void>;
}) {
  return state === "signed-out" ? (
    <SignIn onChange={onChange} />
  ) : (
    <Unlock onChange={onChange} />
  );
}

function SignIn({ onChange }: { onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void takeSignInError().then(setError);
  }, []);

  async function signIn() {
    setBusy(true);
    setError(null);
    try {
      // The popup usually closes here, when admin's window takes the focus. The
      // service worker finishes the job, so nothing is lost.
      await vault.signIn();
      await onChange();
    } catch {
      setError(await takeSignInError());
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5">
      <div className="grid gap-0.5">
        <h1 className="text-base">Sign in</h1>
        <p className="text-muted-foreground text-[13px]">
          Admin opens in a small window. When it closes, open passio again to unlock.
        </p>
      </div>
      {error ? (
        <p role="alert" className="text-destructive text-[13px]">
          {error}
        </p>
      ) : null}
      <Button size="lg" disabled={busy} onClick={() => void signIn()}>
        {busy ? "Waiting for admin…" : "Sign in with admin"}
      </Button>
    </div>
  );
}

function Unlock({ onChange }: { onChange: () => Promise<void> }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await vault.unlock(password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not unlock.");
    }
    // Either way: a refused session turns this screen into the sign-in one.
    await onChange();
    setBusy(false);
    setPassword("");
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-5">
      <div className="grid gap-0.5">
        <h1 className="text-base">Welcome back</h1>
        <p className="text-muted-foreground text-[13px]">
          Your vault is encrypted on this device.
        </p>
      </div>

      <Field
        label="Master password"
        type="password"
        autoComplete="current-password"
        required
        autoFocus
        secret
        disabled={busy}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={error ?? undefined}
      />

      {/* Argon2id at 64 MiB takes about a second. The readout says what that
          second is for, in the same face the key itself is shown in. */}
      {busy ? (
        <CipherReadout label="Deriving your key on this device…" />
      ) : (
        <Button type="submit" size="lg">
          Unlock vault
        </Button>
      )}
    </form>
  );
}
