"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { adminApiFetch } from "../../src/admin-browser";
import {
  pendingAdministratorAccess,
  registrationAccepted,
  validateAdminRegistration,
  validateAdminVerification,
} from "../../src/admin-register";
import { nextPasswordVisibility } from "../../src/password-visibility";
import { PasswordField } from "./password-field";

export function RegisterPanel() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"register" | "verify" | "pending">("register");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function onRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const issue = validateAdminRegistration({ name, email, password, confirmPassword });
    if (issue !== null) {
      setMessage(issue);
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await adminApiFetch("/api/session");
      const response = await adminApiFetch("/api/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, email, password, confirmPassword }),
      });
      const body = (await response.json()) as {
        ok?: boolean;
        error?: { message?: string };
      };
      setPassword("");
      setConfirmPassword("");
      if (body.ok === true) {
        setStep("verify");
        setMessage(registrationAccepted);
        return;
      }
      setMessage(body.error?.message ?? "The account could not be created.");
    } catch {
      setMessage("Authentication is unavailable.");
    } finally {
      setBusy(false);
    }
  }

  async function onVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const issue = validateAdminVerification({ email, code });
    if (issue !== null) {
      setMessage(issue);
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await adminApiFetch("/api/session");
      const response = await adminApiFetch("/api/register/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, code }),
      });
      const body = (await response.json()) as {
        ok?: boolean;
        error?: { message?: string };
      };
      setCode("");
      if (body.ok === true) {
        setStep("pending");
        setMessage(pendingAdministratorAccess);
        return;
      }
      setMessage(body.error?.message ?? "The code is not valid.");
    } catch {
      setMessage("Authentication is unavailable.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="login-pair">
        <article className="login-card" data-selected="true">
          <div>
            <span className="login-step">Create Account</span>
            <h1>{step === "pending" ? "Awaiting administrator access" : "Create Account"}</h1>
          </div>
          {step === "register" ? (
            <form className="login-form" method="post" onSubmit={(event) => void onRegister(event)}>
              <label className="field">
                <span className="field-label">Name</span>
                <input
                  className="field-control"
                  name="name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Work email</span>
                <input
                  className="field-control"
                  name="email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </label>
              <PasswordField
                id="register-password"
                label="Password"
                name="password"
                autoComplete="new-password"
                value={password}
                visible={passwordVisible}
                onChange={setPassword}
                onToggle={() => setPasswordVisible((visible) => nextPasswordVisibility(visible))}
              />
              <PasswordField
                id="register-confirm-password"
                label="Confirm password"
                name="confirmPassword"
                autoComplete="new-password"
                value={confirmPassword}
                visible={confirmPasswordVisible}
                onChange={setConfirmPassword}
                onToggle={() =>
                  setConfirmPasswordVisible((visible) => nextPasswordVisibility(visible))
                }
              />
              <button className="btn btn-primary" type="submit" disabled={busy}>
                {busy ? "Creating account" : "Create account"}
              </button>
              {message !== null ? (
                <p className="field-help" role="alert">
                  {message}
                </p>
              ) : (
                <p className="field-help">
                  Use your official company email address and a password of at least 8 characters.
                  Registration does not grant administrator access.
                </p>
              )}
            </form>
          ) : null}
          {step === "verify" ? (
            <form className="login-form" method="post" onSubmit={(event) => void onVerify(event)}>
              <label className="field">
                <span className="field-label">Work email</span>
                <input
                  className="field-control"
                  name="email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">Verification code</span>
                <input
                  className="field-control"
                  name="code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  required
                />
              </label>
              <button className="btn btn-primary" type="submit" disabled={busy}>
                {busy ? "Verifying" : "Verify email"}
              </button>
              {message !== null ? (
                <p className="field-help" role="alert">
                  {message}
                </p>
              ) : null}
            </form>
          ) : null}
          {step === "pending" ? (
            <div className="login-form">
              <p className="field-help" role="status">
                {pendingAdministratorAccess} Tell an administrator that registration is complete.
              </p>
              <Link className="btn btn-primary" href="/login">
                Sign in
              </Link>
            </div>
          ) : null}
          <p className="login-switch">
            Already registered? <Link href="/login">Sign in</Link>
          </p>
        </article>
      </div>
      <footer className="login-foot">
        <span>Roles: Super Admin · Content Manager · Reviewer · Operations Manager</span>
        <span>Cognito authentication</span>
      </footer>
    </>
  );
}
