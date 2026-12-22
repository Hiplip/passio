import "@passio/ui/styles.css";

import { Button } from "@passio/ui/button";
import { Toaster } from "@passio/ui/sonner";
import { VaultDataProvider } from "@passio/vault-ui/data";
import { EditItem } from "@passio/vault-ui/edit-item";
import { NavigationProvider } from "@passio/vault-ui/navigation";
import { NewItem } from "@passio/vault-ui/new-item";
import { VaultBrowser } from "@passio/vault-ui/vault-browser";
import { Wordmark } from "@passio/ui/wordmark";
import { Lock } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

import { vault } from "../../src/client";
import { Gate } from "../../src/gate";
import { useHashNavigation, usePath } from "../../src/hash-router";
import type { VaultState } from "../../src/messages";
import { useExtensionVaultData } from "../../src/vault-data";

function Chrome({ children, onLock }: { children: React.ReactNode; onLock?: () => void }) {
  return (
    <div className="bg-background text-foreground min-h-screen">
      <header className="bg-background sticky top-0 z-30 border-b">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-5">
          <a
            href="#/vault"
            className="focus-visible:ring-ring/50 rounded-full outline-none focus-visible:ring-[3px]"
          >
            <Wordmark size="sm" />
          </a>
          {onLock ? (
            <Button variant="outline" size="sm" onClick={onLock} className="ml-auto">
              <Lock />
              Lock
            </Button>
          ) : null}
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-8">{children}</main>
      <Toaster position="bottom-center" />
    </div>
  );
}

/** `/vault`, `/vault/new`, `/vault/{id}` — the same paths the web app uses. */
function Route({ path }: { path: string }) {
  if (path === "/vault/new") return <NewItem />;
  const match = /^\/vault\/([0-9a-f-]{36})$/i.exec(path);
  if (match) return <EditItem itemId={match[1]!} />;
  return <VaultBrowser />;
}

function Vault({ onLocked }: { onLocked: () => void }) {
  const navigation = useHashNavigation();
  const path = usePath("/vault");
  const { data, error, reload } = useExtensionVaultData(onLocked);

  if (error) {
    return (
      <Chrome onLock={() => void vault.lock().then(onLocked)}>
        <div className="grid max-w-sm gap-1">
          <p className="font-medium">{error}</p>
          <p className="text-muted-foreground text-[13px] leading-relaxed">
            Your vault is unharmed. This is usually a dropped connection.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={reload}
            className="mt-3 justify-self-start"
          >
            Try again
          </Button>
        </div>
      </Chrome>
    );
  }

  return (
    <NavigationProvider value={navigation}>
      <VaultDataProvider value={data}>
        <Chrome onLock={() => void vault.lock().then(onLocked)}>
          <Route path={path} />
        </Chrome>
      </VaultDataProvider>
    </NavigationProvider>
  );
}

function App() {
  const [state, setState] = useState<VaultState | "loading">("loading");

  const refresh = useCallback(async () => {
    setState(await vault.status());
  }, []);

  useEffect(() => void refresh(), [refresh]);

  if (state === "loading") {
    return (
      <Chrome>
        <p className="text-muted-foreground text-[13px]">Checking your vault…</p>
      </Chrome>
    );
  }
  if (state === "unlocked") return <Vault onLocked={() => void refresh()} />;
  return (
    <Chrome>
      <div className="mx-auto max-w-sm">
        <Gate state={state} onChange={refresh} />
      </div>
    </Chrome>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
