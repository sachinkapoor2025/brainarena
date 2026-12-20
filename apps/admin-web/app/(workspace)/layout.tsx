import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { probeWorkspaceSession } from "../../src/admin-auth";
import { adminAccessCookie } from "../../src/admin-cookies";
import { readEnvironment } from "../../src/environment";
import { AdminShell } from "../shell/admin-shell";

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const session = (await cookies()).get(adminAccessCookie)?.value;
  // Cookie presence is a navigation hint only. It does not authenticate the caller.
  if (session === undefined || session.length === 0) {
    redirect("/login");
  }
  const admitted = await probeWorkspaceSession(session);
  if (admitted === "unauthorized") {
    redirect("/login");
  }
  const environment = readEnvironment(process.env.NEXT_PUBLIC_BRAINARENA_ENVIRONMENT);
  return (
    <Suspense fallback={<p className="main">Loading admin shell.</p>}>
      <AdminShell environment={environment}>{children}</AdminShell>
    </Suspense>
  );
}
