"use client";

import { useEffect, useState } from "react";
import { adminApiFetch } from "../../src/admin-browser";
import { moderationPanelState } from "../../src/moderation-state";
import { StatusPanel } from "./status-panel";

type Role = "content_manager" | "reviewer" | "operations_manager" | "super_admin";

interface Row {
  capability: string;
  label: string;
  allowed: Record<Role, boolean>;
}

interface Snapshot {
  viewer: { subject: string; role: Role };
  leaderboards: { available: false; drift: null; reason: string };
  communications: { available: false; reason: string };
  analytics: { available: false; reason: string };
  budget: { available: false; spend: null; alertPercents: number[]; reason: string };
  settings: { available: false; reason: string };
  matrix: {
    grants: false;
    roles: Role[];
    rows: Row[];
    selfApprovalAllowed: boolean;
    selfAppealAllowed: boolean;
  };
  actions: [];
}

interface Failure {
  code: string;
  message: string;
}

const roleLabels: Record<Role, string> = {
  content_manager: "Content Manager",
  reviewer: "Reviewer",
  operations_manager: "Operations Manager",
  super_admin: "Super Admin",
};

export function PlatformScreen() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<Failure | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const loaded = await readJson<Snapshot>("/api/platform");
      if (!active) {
        return;
      }
      if (!loaded.ok) {
        setSnapshot(null);
        setFailure(loaded.error);
      } else {
        setSnapshot(loaded.data);
        setFailure(null);
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="platform" aria-labelledby="platform-title">
      <header className="platform-head">
        <div>
          <span className="platform-crumb">Platform / Leaderboards, Comms, RBAC &amp; Cloud</span>
          <h1 id="platform-title">
            <span className="platform-title-wide">Comms, Analytics &amp; 4-Role RBAC</span>
            <span className="platform-title-tablet">Leaderboards, Comms, RBAC &amp; Cloud</span>
            <span className="platform-title-mobile">Comms, RBAC &amp; Cloud</span>
          </h1>
        </div>
      </header>
      <main className="platform-main">
        {loading ? (
          <StatusPanel
            state="loading"
            title="Loading platform"
            message="Reading the platform status."
          />
        ) : null}
        {failure === null ? null : <PlatformFailure failure={failure} />}
        {snapshot === null || loading ? null : (
          <StatusPanel
            state="unconfigured"
            title="Platform sources are not configured"
            message="Leaderboards, communications, analytics, budget, and settings have no operational source."
          />
        )}
        {loading ? null : (
          <div className="platform-board">
            <section className="platform-cards" aria-label="Platform areas">
              <article>
                <span>Leaderboard and points ledger</span>
                <h2>Projection</h2>
                <p>
                  {snapshot === null
                    ? "Leaderboards are unavailable."
                    : snapshot.leaderboards.reason}
                </p>
              </article>
              <article>
                <span>Communications</span>
                <h2>Consent and delivery</h2>
                <p>
                  {snapshot === null
                    ? "Communications are unavailable."
                    : snapshot.communications.reason}
                </p>
                <p>
                  {snapshot === null ? "Analytics are unavailable." : snapshot.analytics.reason}
                </p>
              </article>
              <article>
                <span>Budget</span>
                <h2>Email-only alerts</h2>
                <p>{snapshot === null ? "Budget is unavailable." : snapshot.budget.reason}</p>
              </article>
            </section>
            <section className="platform-matrix" aria-labelledby="platform-matrix-title">
              <h2 id="platform-matrix-title">Permission map</h2>
              <p>
                This map does not grant or edit a role. Development fixtures do not authorize it.
              </p>
              {snapshot === null ? (
                <p>The permission map is unavailable.</p>
              ) : (
                <>
                  <div className="platform-columns">
                    <span>Capability</span>
                    {snapshot.matrix.roles.map((role) => (
                      <span key={role}>{roleLabels[role]}</span>
                    ))}
                  </div>
                  {snapshot.matrix.rows.map((row) => (
                    <div className="platform-row" key={row.capability}>
                      <span>{row.label}</span>
                      {snapshot.matrix.roles.map((role) => (
                        <span key={role}>{row.allowed[role] ? "Yes" : "No"}</span>
                      ))}
                    </div>
                  ))}
                  <ul className="platform-roles">
                    {snapshot.matrix.roles.map((role) => (
                      <li key={role}>
                        <strong>{roleLabels[role]}</strong>
                        <span>{allowedLabels(snapshot, role)}</span>
                      </li>
                    ))}
                  </ul>
                  <p>
                    {snapshot.matrix.selfApprovalAllowed
                      ? "A role can approve its own content."
                      : "Nobody can approve their own content."}{" "}
                    {snapshot.matrix.selfAppealAllowed
                      ? "A role can decide an appeal of its own moderation action."
                      : "Nobody can decide an appeal of their own moderation action."}
                  </p>
                  <p>{snapshot.settings.reason}</p>
                </>
              )}
            </section>
          </div>
        )}
      </main>
    </section>
  );
}

function allowedLabels(snapshot: Snapshot, role: Role): string {
  const labels = snapshot.matrix.rows.filter((row) => row.allowed[role]).map((row) => row.label);
  return labels.length === 0 ? "No mapped capability." : labels.join(". ");
}

function PlatformFailure({ failure }: { failure: Failure }) {
  const state = moderationPanelState(failure.code);
  const title =
    state === "restricted"
      ? "Access restricted"
      : state === "invalid"
        ? "Platform not valid"
        : "Platform unavailable";
  return <StatusPanel state={state} title={title} message={failure.message} />;
}

async function readJson<T>(
  path: string,
): Promise<{ ok: true; data: T } | { ok: false; error: Failure }> {
  try {
    const response = await adminApiFetch(path, { cache: "no-store" });
    const body = (await response.json()) as { ok: boolean; data?: T; error?: Failure };
    if (!response.ok || !body.ok || body.data === undefined) {
      return {
        ok: false,
        error: body.error ?? {
          code: "unavailable",
          message: "The platform service is unavailable.",
        },
      };
    }
    return { ok: true, data: body.data };
  } catch {
    return {
      ok: false,
      error: { code: "policy_unconfigured", message: "The platform service is unavailable." },
    };
  }
}
