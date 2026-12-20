"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { adminApiFetch } from "../../src/admin-browser";
import { pendingAdministratorAccess } from "../../src/admin-register";
import { nextPasswordVisibility } from "../../src/password-visibility";
import { PasswordField } from "./password-field";

export function LoginPanel() {
  const router = useRouter();
  const params = useSearchParams();
  const expired = params.get("expired") === "1";
  const incompleteSignOut = params.get("signout") === "incomplete";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(
    expired
      ? "The session has expired. Sign in again."
      : incompleteSignOut
        ? "Signed out in this browser. The access token could not be revoked."
        : null,
  );

  useEffect(() => {
    void adminApiFetch("/api/session").then(async (response) => {
      const body = (await response.json()) as {
        ok?: boolean;
        data?: { signedIn?: boolean };
      };
      if (body.ok === true && body.data?.signedIn === true) {
        router.replace("/");
      }
    });
  }, [router]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await adminApiFetch("/api/session");
      const response = await adminApiFetch("/api/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const body = (await response.json()) as {
        ok?: boolean;
        error?: { code?: string; message?: string };
      };
      setPassword("");
      if (body.ok === true) {
        router.replace("/");
        return;
      }
      if (body.error?.code === "forbidden") {
        setMessage(
          body.error.message === pendingAdministratorAccess
            ? pendingAdministratorAccess
            : (body.error.message ?? "This account is not an administrator."),
        );
        return;
      }
      if (response.status === 503 || body.error?.code === "policy_unconfigured") {
        setMessage(body.error?.message ?? "Authentication is unavailable.");
        return;
      }
      setMessage(body.error?.message ?? "The email or password is not valid.");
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
            <span className="login-step">Admin Sign In</span>
            <h1>Admin Sign In</h1>
          </div>
          <form className="login-form" method="post" onSubmit={(event) => void onSubmit(event)}>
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
              id="login-password"
              label="Password"
              name="password"
              autoComplete="current-password"
              value={password}
              visible={passwordVisible}
              onChange={setPassword}
              onToggle={() => setPasswordVisible((visible) => nextPasswordVisibility(visible))}
            />
            <button className="btn btn-primary" type="submit" disabled={busy}>
              {busy ? "Signing in" : "Sign in"}
            </button>
            {message !== null ? (
              <p className="field-help" role="alert">
                {message}
              </p>
            ) : (
              <p className="field-help">
                Use an administrator account. The access token stays on the server.
              </p>
            )}
          </form>
        </article>
        <article className="login-card">
          <div>
            <span className="login-step">Create Account</span>
            <h2>Create Account</h2>
          </div>
          <p className="field-help">
            Register with your name, work email, and password. An administrator assigns access after
            the account is created.
          </p>
          <Link className="btn btn-primary" href="/register">
            Create Account
          </Link>
        </article>
      </div>
      <footer className="login-foot">
        <span>Roles: Super Admin · Content Manager · Reviewer · Operations Manager</span>
        <span>Cognito authentication</span>
      </footer>
    </>
  );
}
