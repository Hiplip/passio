"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Alert, AlertDescription } from "@passio/ui/alert";
import { Button } from "@passio/ui/button";
import { CipherReadout } from "@passio/ui/cipher-readout";
import { Field } from "@passio/ui/field";
import { buildPasswordChangePayload } from "~/lib/auth/recovery";
import { unlockFailure } from "~/lib/auth/unlock";
import { api } from "~/trpc/react";

const MIN_MASTER_PASSWORD = 10;

export function ChangePasswordForm() {
  const router = useRouter();
  const { client } = api.useUtils();
  const rewrap = api.vault.rewrap.useMutation();

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const mismatch = confirm.length > 0 && next !== confirm;
  const canSubmit =
    current.length > 0 &&
    next.length >= MIN_MASTER_PASSWORD &&
    next === confirm &&
    !busy;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;

    setBusy(true);
    setError(null);

    try {
      // Unwraps with the current password and re-wraps under the new one. The
      // vault key is unchanged, so no item is re-encrypted.
      const payload = await buildPasswordChangePayload(
        { currentMasterPassword: current, newMasterPassword: next },
        client,
      );

      await rewrap.mutateAsync(payload);
      setDone(true);
    } catch (caught) {
      const reason = unlockFailure(caught);
      if (reason === "signed-out") {
        router.push("/login");
        return;
      }
      setError(
        {
          "wrong-password": "That current master password is not correct.",
          "too-many-tries": "Too many tries. Wait 15 minutes, then try again.",
          unreachable: "Could not reach passio. Check your connection and try again.",
        }[reason],
      );
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="grid justify-items-start gap-5">
        <div className="grid gap-1.5">
          <h2>Master password changed</h2>
          <p className="text-muted-foreground max-w-prose leading-relaxed">
            Everything in your vault is unchanged, and your recovery key still
            works. Other devices ask for the new password the next time they unlock.
          </p>
        </div>
        <Button size="lg" onClick={() => router.push("/unlock")}>
          Unlock with my new password
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      <p className="text-muted-foreground max-w-prose leading-relaxed">
        Changing your master password re-encrypts only the key to your vault, so
        it is fast and nothing inside is touched.
      </p>

      <form onSubmit={(e) => void submit(e)} className="grid max-w-md gap-5">

      <Field
        label="Current master password"
        type="password"
        autoComplete="current-password"
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
        hint="Required even though you are signed in, so a stolen session alone cannot take over the account."
        required
      />

      <Field
        label="New master password"
        type="password"
        autoComplete="new-password"
        value={next}
        onChange={(e) => setNext(e.target.value)}
        error={
          next.length > 0 && next.length < MIN_MASTER_PASSWORD
            ? `Use at least ${MIN_MASTER_PASSWORD} characters.`
            : undefined
        }
        required
      />

      <Field
        label="Confirm new master password"
        type="password"
        autoComplete="new-password"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        error={mismatch ? "These do not match." : undefined}
        required
      />

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {busy ? (
        <CipherReadout
          label="Deriving the new key and re-sealing your vault…"
          className="py-1"
        />
      ) : (
        <Button type="submit" size="lg" disabled={!canSubmit}>
          Change master password
        </Button>
      )}
      </form>
    </div>
  );
}
