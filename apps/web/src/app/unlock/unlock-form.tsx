"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Alert, AlertDescription } from "@passio/ui/alert";
import { Button } from "@passio/ui/button";
import { CipherReadout } from "@passio/ui/cipher-readout";
import { Field } from "@passio/ui/field";
import { useVault } from "~/hooks/use-vault";
import { attemptUnlock, type UnlockFailure } from "~/lib/auth/unlock";
import { authClient } from "~/server/better-auth/client";
import { api } from "~/trpc/react";

const MESSAGES: Record<Exclude<UnlockFailure, "signed-out">, string> = {
  "wrong-password": "That master password did not unlock the vault.",
  "too-many-tries": "Too many tries. Wait 15 minutes, then try again.",
  unreachable: "Could not reach passio. Check your connection and try again.",
};

export function UnlockForm() {
  const router = useRouter();
  const { unlock } = useVault();
  const { client } = api.useUtils();

  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;

    setBusy(true);
    setError(null);

    const result = await attemptUnlock(password, client);

    if (result.ok) {
      unlock(result.vaultKey);
      router.push("/vault");
      return;
    }

    if (result.reason === "signed-out") {
      router.push("/login");
      return;
    }

    setError(MESSAGES[result.reason]);
    if (result.reason === "wrong-password") setPassword("");
    setBusy(false);
  }

  return (
    <div className="grid gap-7">
      <div className="grid gap-1.5">
        <h1>Welcome back</h1>
        <p className="text-muted-foreground">
          Your master password is used on this device only.
        </p>
      </div>

      <form onSubmit={(e) => void submit(e)} className="grid gap-5">
        <Field
          label="Master password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoFocus
          required
          secret
          disabled={busy}
        />

        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        {/*
          The button becomes the readout rather than sitting beside one: there
          is exactly one thing happening, and two live elements would invite a
          second click on a form that is already working.
        */}
        {busy ? (
          <CipherReadout label="Deriving your key on this device…" className="py-1" />
        ) : (
          <Button
            type="submit"
            size="lg"
            disabled={!password}
            className="w-full"
          >
            Unlock vault
          </Button>
        )}

        <Link
          href="/recover"
          className="text-muted-foreground hover:text-foreground justify-self-center text-[13px] underline-offset-4 hover:underline"
        >
          Forgotten your master password?
        </Link>

        <button
          type="button"
          className="text-muted-foreground hover:text-foreground justify-self-center text-[13px] underline-offset-4 hover:underline"
          onClick={() => {
            void authClient.signOut().then(() => router.push("/login"));
          }}
        >
          Sign out instead
        </button>
      </form>
    </div>
  );
}
