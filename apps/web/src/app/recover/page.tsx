import { redirect } from "next/navigation";

import { AuthShell } from "~/components/layout/auth-shell";
import { getSession } from "~/server/better-auth/server";

import { RecoverForm } from "./recover-form";

export default async function RecoverPage() {
  if (!(await getSession())) redirect("/login");

  return (
    <AuthShell>
      <RecoverForm />
    </AuthShell>
  );
}
