"use client";

import Link from "next/link";
import { useId, useState } from "react";

const visualStates = [
  { id: "login", label: "Login" },
  { id: "mfa", label: "MFA" },
  { id: "denied", label: "Access denied" },
  { id: "expired", label: "Expired session" },
  { id: "disabled", label: "Disabled account" },
] as const;

type VisualState = (typeof visualStates)[number]["id"];

export function LoginPanel() {
  const [state, setState] = useState<VisualState>("login");
  const legendId = useId();

  return (
    <>
      <fieldset className="choice-set" aria-labelledby={legendId}>
        <legend id={legendId}>Visual state. Changing this does not authenticate.</legend>
        <div className="choice-row">
          {visualStates.map((item) => (
            <label className="choice" key={item.id}>
              <input
                type="radio"
                name="login-visual-state"
                value={item.id}
                checked={state === item.id}
                onChange={() => setState(item.id)}
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="login-pair">
        <CredentialCard selected={state === "login"} />
        <MfaCard selected={state === "mfa"} />
        <StatusColumn state={state} />
      </div>
      <div className="login-split">
        <CombinedCard selected={state === "login" || state === "mfa"} />
        <StatusColumn state={state} />
      </div>
      <footer className="login-foot">
        <span>Roles: Super Admin · Content Manager · Reviewer · Operations Manager</span>
        <span>Sign-in is not connected</span>
      </footer>
      <p className="field-help">
        <Link className="text-link" href="/">
          Open the shell without signing in
        </Link>
      </p>
    </>
  );
}

function CredentialCard({ selected }: { selected: boolean }) {
  return (
    <article className="login-card" data-selected={selected ? "true" : "false"}>
      <div>
        <span className="login-step">Step 1 · Credentials</span>
        <h1>Admin Sign In</h1>
      </div>
      <form
        className="login-form"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <label className="field">
          <span className="field-label">Work email</span>
          <input className="field-control" name="email" type="email" autoComplete="username" />
        </label>
        <label className="field">
          <span className="field-label">Password</span>
          <input
            className="field-control"
            name="password"
            type="password"
            autoComplete="current-password"
          />
        </label>
        <button className="btn btn-primary" type="button" disabled>
          Continue with Cognito
        </button>
        <p className="field-help">Cognito is not connected. This does not sign anyone in.</p>
      </form>
    </article>
  );
}

function MfaCard({ selected }: { selected: boolean }) {
  return (
    <article className="login-card" data-selected={selected ? "true" : "false"}>
      <div>
        <span className="login-step">Step 2 · Optional MFA</span>
        <h2>Authenticator verification</h2>
        <p className="field-help">
          Optional for admin accounts. A verified token does not currently carry an MFA claim, so
          this screen cannot enforce it.
        </p>
      </div>
      <form
        className="login-form"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <label className="field">
          <span className="field-label">6-digit TOTP code</span>
          <input
            className="field-control field-code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
          />
        </label>
        <button className="btn btn-ink" type="button" disabled>
          Verify and open console
        </button>
        <p className="field-help">MFA is not connected. This does not open a session.</p>
      </form>
    </article>
  );
}

function CombinedCard({ selected }: { selected: boolean }) {
  return (
    <article className="login-card" data-selected={selected ? "true" : "false"}>
      <h1>Admin Sign In and optional MFA</h1>
      <form
        className="login-form"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <label className="field">
          <span className="field-label">Work email</span>
          <input
            className="field-control"
            name="email"
            type="email"
            autoComplete="username"
            aria-label="Admin email"
          />
        </label>
        <label className="field">
          <span className="field-label">Password</span>
          <input
            className="field-control"
            name="password"
            type="password"
            autoComplete="current-password"
            aria-label="Password"
          />
        </label>
        <label className="field">
          <span className="field-label">6-digit TOTP code</span>
          <input
            className="field-control field-code"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            aria-label="MFA code"
          />
        </label>
        <button className="btn btn-primary" type="button" disabled>
          Verify and enter ops
        </button>
        <p className="field-help">Cognito is not connected. This does not sign anyone in.</p>
      </form>
    </article>
  );
}

function StatusColumn({ state }: { state: VisualState }) {
  return (
    <aside className="login-states">
      <article
        className="login-note"
        data-tone="error"
        data-selected={state === "denied" ? "true" : "false"}
      >
        <span className="login-step login-step-error">Access denied (403)</span>
        <p className="field-help">
          A Reviewer cannot open DLQ redrive or audit recovery. This screen does not create a
          session.
        </p>
      </article>
      <article className="login-note" data-selected={state === "expired" ? "true" : "false"}>
        <span className="login-step login-step-muted">Session expired</span>
        <p className="field-help">
          A session would end after 30 minutes of inactivity. No session is active.
        </p>
      </article>
      <article className="login-note" data-selected={state === "disabled" ? "true" : "false"}>
        <span className="login-step login-step-muted">Account disabled</span>
        <p className="field-help">
          Restoring an account would require a Super Admin. This screen does not change an account.
        </p>
      </article>
    </aside>
  );
}
