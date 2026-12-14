import { Suspense, type ReactNode } from "react";
import { readEnvironment } from "../../src/environment";
import { AdminShell } from "../shell/admin-shell";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  const environment = readEnvironment(process.env.NEXT_PUBLIC_BRAINARENA_ENVIRONMENT);
  return (
    <Suspense fallback={<p className="main">Loading admin shell.</p>}>
      <AdminShell environment={environment}>{children}</AdminShell>
    </Suspense>
  );
}
