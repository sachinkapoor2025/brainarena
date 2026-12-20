import { Suspense } from "react";
import { readEnvironment } from "../../src/environment";
import { EnvironmentBadge } from "../shell/environment-badge";
import { LoginPanel } from "../shell/login-panel";

export const metadata = {
  title: "Login · BrainArena Admin",
  description: "Administrator sign-in.",
};

export default function LoginPage() {
  const environment = readEnvironment(process.env.NEXT_PUBLIC_BRAINARENA_ENVIRONMENT);
  return (
    <main className="login-page">
      <div className="login">
        <header className="login-top">
          <div>
            <span className="login-brand login-brand-short">BrainArena Ops</span>
            <span className="login-brand login-brand-wide">BrainArena Admin Control Centre</span>
            <span className="login-kicker login-kicker-short">30-minute inactivity timeout</span>
            <span className="login-kicker login-kicker-wide">
              AWS Cognito authentication · 30-minute inactivity timeout
            </span>
          </div>
          <div className="login-actions">
            <a href="/login">Login</a>
            <EnvironmentBadge environment={environment} />
          </div>
        </header>
        <Suspense fallback={<p className="field-help">Loading sign-in.</p>}>
          <LoginPanel />
        </Suspense>
      </div>
    </main>
  );
}
