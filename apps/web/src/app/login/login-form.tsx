"use client";

import { useEffect, useState } from "react";

import { Alert, AlertDescription } from "@passio/ui/alert";
import { Button } from "@passio/ui/button";
import { authClient } from "~/server/better-auth/client";

export function LoginForm({ failed }: { failed: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    failed ? "Admin did not sign you in. Try again." : null,
  );

  // Pressing Back on admin's page can bring this one back exactly as it was
  // left, with the button still busy.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(false);
    };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);

  async function signIn() {
    setBusy(true);
    setError(null);
    // On success the browser is already leaving for admin, so busy stays on.
    const result = await authClient.signIn
      .social({
        provider: "admin",
        callbackURL: "/unlock",
        errorCallbackURL: "/login",
      })
      .catch(() => ({ error: true }));
    if (result.error) {
      setError("Could not reach passio. Check your connection and try again.");
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-7">
      <div className="grid gap-1.5">
        <h1>Welcome back</h1>
        <p className="text-muted-foreground">
          Sign in, then unlock your vault with your master password.
        </p>
      </div>

      <div className="grid gap-5">
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        <Button size="lg" className="w-full" disabled={busy} onClick={() => void signIn()}>
          {busy ? "Opening admin…" : "Sign in with admin"}
        </Button>
      </div>
    </div>
  );
}
