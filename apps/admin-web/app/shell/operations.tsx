"use client";

import { useEffect, useState } from "react";
import { adminApiFetch } from "../../src/admin-browser";
import { moderationPanelState } from "../../src/moderation-state";
import { StatusPanel } from "./status-panel";

interface Viewer {
  subject: string;
  role: "content_manager" | "reviewer" | "operations_manager" | "super_admin";
}

interface Queue {
  name: "critical" | "standard" | "analytics";
  label: string;
  available: false;
  depth: null;
  status: "unconfigured";
  reason: string;
}

interface Snapshot {
  viewer: Viewer;
  api: { service: string; productRoutesEnabled: boolean; source: "health" };
  queues: Queue[];
  jobs: { items: []; available: false; source: "mastery"; reason: string };
  notifications: { available: false; reason: string };
  email: { available: false; reason: string };
  executions: { items: []; limit: number; retentionDays: number; available: false; reason: string };
  actions: [];
}

interface Failure {
  code: string;
  message: string;
}

const roleLabels: Record<Viewer["role"], string> = {
  content_manager: "Content Manager",
  reviewer: "Reviewer",
  operations_manager: "Operations Manager",
  super_admin: "Super Admin",
};

const shortLabels: Record<Queue["name"], string> = {
  critical: "Critical Q",
  standard: "Standard Q",
  analytics: "Analytics Q",
};

export function OperationsScreen() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<Failure | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const loaded = await readJson<Snapshot>("/api/operations");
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

  const role = snapshot === null ? null : roleLabels[snapshot.viewer.role];
  const queues =
    snapshot?.queues ??
    (
      [
        ["critical", "Critical Queue"],
        ["standard", "Standard Queue"],
        ["analytics", "Analytics Queue"],
      ] as const
    ).map(([name, label]) => ({ name, label }));

  return (
    <section className="operations" aria-labelledby="operations-title">
      <header className="operations-head">
        <div>
          <span className="operations-crumb">Infrastructure / SQS &amp; Lambda Workers</span>
          <h1 id="operations-title">
            <span className="operations-title-wide">Operations &amp; Background Jobs</span>
            <span className="operations-title-mobile">Operations &amp; Queues</span>
          </h1>
        </div>
        <span className="operations-retention">Execution History: Latest 5 / 30-day retention</span>
        {role === null ? null : (
          <span className="operations-role">
            <span className="operations-role-prefix">Role: </span>
            {role}
          </span>
        )}
      </header>
      <main className="operations-main">
        {loading ? (
          <StatusPanel
            state="loading"
            title="Loading operations"
            message="Reading the operations snapshot."
          />
        ) : null}
        {failure === null ? null : <OperationsFailure failure={failure} />}
        {loading ? null : (
          <>
            <section className="operations-queues" aria-label="Queue health">
              {queues.map((queue) => (
                <article className="operations-card" data-queue={queue.name} key={queue.name}>
                  <div className="operations-card-copy">
                    <span className="operations-label">
                      <span className="operations-label-full">{queue.label}</span>
                      <span className="operations-label-short">{shortLabels[queue.name]}</span>
                    </span>
                    <span className="operations-headline operations-headline-depth">
                      {snapshot === null ? "Depth: unavailable" : "Depth: not configured"}
                    </span>
                    <span className="operations-headline operations-headline-dlq">
                      {snapshot === null ? "DLQ: unavailable" : "DLQ: not configured"}
                    </span>
                    <span className="operations-meta operations-meta-desktop">
                      {snapshot === null
                        ? "Oldest age: unavailable · Lambda p95: unavailable · Errors: unavailable"
                        : "Oldest age: not configured · Lambda p95: not configured · Errors: not configured"}
                    </span>
                    <span className="operations-meta operations-meta-mobile">
                      {snapshot === null
                        ? "Depth: unavailable · p95: unavailable"
                        : "Depth: not configured · p95: not configured"}
                    </span>
                  </div>
                  <span
                    className="operations-pill"
                    data-kind={queue.name === "analytics" ? "dlq" : "status"}
                  >
                    {snapshot === null
                      ? "Unavailable"
                      : queue.name === "analytics"
                        ? "DLQ: not configured"
                        : "Not configured"}
                  </span>
                </article>
              ))}
            </section>
            <div className="operations-board">
              <section className="operations-jobs" aria-labelledby="operations-jobs-title">
                <h2 id="operations-jobs-title">Job History</h2>
                <div className="operations-columns">
                  <span>Job ID</span>
                  <span>Type</span>
                  <span>Correlation ID</span>
                  <span>Status</span>
                </div>
                <p className="operations-empty">
                  {snapshot === null
                    ? "Jobs are unavailable."
                    : `No job is stored. ${snapshot.jobs.reason}`}
                </p>
              </section>
              <aside
                className="operations-executions"
                aria-labelledby="operations-executions-title"
              >
                <span className="operations-correlation">
                  {snapshot === null
                    ? "Correlation: unavailable · Parent: unavailable"
                    : "Correlation: not recorded · Parent: not recorded"}
                </span>
                <h2 id="operations-executions-title">
                  <span className="operations-executions-wide">Latest 5 Execution Records</span>
                  <span className="operations-executions-tablet">
                    Execution Attempts (Latest 5)
                  </span>
                  <span className="operations-executions-mobile">No failed job is stored</span>
                </h2>
                <p className="operations-retention-note">
                  {snapshot === null
                    ? "Execution history is unavailable."
                    : `Latest 5 executions (${String(snapshot.executions.retentionDays)}-day retention)`}
                </p>
                <p className="operations-empty">
                  {snapshot === null ? "Executions are unavailable." : "No execution is recorded."}
                </p>
                <ul className="operations-facts">
                  <li>
                    <span>Notification delivery</span>
                    <span>{snapshot === null ? "Unavailable" : snapshot.notifications.reason}</span>
                  </li>
                  <li>
                    <span>Email delivery</span>
                    <span>{snapshot === null ? "Unavailable" : snapshot.email.reason}</span>
                  </li>
                  <li>
                    <span>Product routes</span>
                    <span>
                      {snapshot === null
                        ? "Unavailable"
                        : snapshot.api.productRoutesEnabled
                          ? "Enabled"
                          : "Disabled"}
                    </span>
                  </li>
                </ul>
                <p className="operations-note">
                  This page does not retry a job, send mail, restart a worker, or override a DLQ
                  record.
                </p>
              </aside>
            </div>
          </>
        )}
      </main>
    </section>
  );
}

function OperationsFailure({ failure }: { failure: Failure }) {
  const state = moderationPanelState(failure.code);
  const title =
    state === "restricted"
      ? "Access restricted"
      : state === "invalid"
        ? "Operations not valid"
        : "Operations unavailable";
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
          message: "The operations service is unavailable.",
        },
      };
    }
    return { ok: true, data: body.data };
  } catch {
    return {
      ok: false,
      error: { code: "unavailable", message: "The operations service is unavailable." },
    };
  }
}
