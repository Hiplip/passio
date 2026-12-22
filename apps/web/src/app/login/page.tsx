import { AuthShell } from "~/components/layout/auth-shell";

import { LoginForm } from "./login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  // Better Auth comes back here with ?error=<code> when admin's sign-in fails.
  const { error } = await searchParams;

  return (
    <AuthShell>
      <LoginForm failed={error !== undefined} />
    </AuthShell>
  );
}
