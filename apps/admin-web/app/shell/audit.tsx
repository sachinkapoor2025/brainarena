"use client";

import { useEffect, useState } from "react";
import { adminApiFetch } from "../../src/admin-browser";
import { moderationPanelState } from "../../src/moderation-state";
import { StatusPanel } from "./status-panel";

interface Viewer {
  subject: string;
  role: "content_manager" | "reviewer" | "operations_manager" | "super_admin";
}

interface Snapshot {
  viewer: Viewer;
  integrity: { status: "not_verified"; checked: false; reason: string };
  checkpoints: { interval: number; latest: null; available: false; reason: string };
  history: { items: []; nextCursor: null; available: false; reason: string };
  actions: [];
}

interface Failure {
  code: string;
  message: string;
}

export function AuditScreen() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<Failure | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const loaded = await readJson<Snapshot>("/api/audit");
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

  const integrity = snapshot === null ? "Unavailable" : "Not verified";
  const checkpoint =
    snapshot === null
      ? "Unavailable"
      : `Every ${String(snapshot.checkpoints.interval)} records. Not recorded.`;

  return (
    <section className="audit" aria-labelledby="audit-title">
      <header className="audit-head">
        <div>
          <span className="audit-crumb">Security / Append-Only Audit Ledger</span>
          <h1 id="audit-title">
            <span className="audit-title-wide">Audit &amp; Hash-Chain Integrity</span>
            <span className="audit-title-tablet">Audit Trail &amp; Hash-Chain Integrity</span>
            <span className="audit-title-mobile">Audit &amp; Integrity</span>
          </h1>
        </div>
        <span className="audit-chip">{integrity}</span>
        <button type="button" disabled>
          Export unavailable
        </button>
      </header>
      <main className="audit-main">
        {loading ? (
          <StatusPanel state="loading" title="Loading audit" message="Reading the audit status." />
        ) : null}
        {failure === null ? null : <AuditFailure failure={failure} />}
        {snapshot === null || loading ? null : (
          <StatusPanel
            state="unconfigured"
            title="Integrity is not verified"
            message={snapshot.integrity.reason}
          />
        )}
        {loading ? null : (
          <>
            <section className="audit-cards" aria-label="Integrity status">
              <article>
                <span>Chain integrity</span>
                <strong>{integrity}</strong>
              </article>
              <article>
                <span>Checkpoints</span>
                <strong>{checkpoint}</strong>
              </article>
              <article>
                <span>Chain result</span>
                <strong>{snapshot === null ? "Unavailable" : "Not checked"}</strong>
              </article>
            </section>
            <p className="audit-policy">
              A hash mismatch is not checked here. This page does not set a blocked state and does
              not halt admin writes. Super Admin reconciliation is not registered.
            </p>
            <section className="audit-ledger" aria-labelledby="audit-ledger-title">
              <h2 id="audit-ledger-title">Audit records</h2>
              <div className="audit-columns">
                <span>Time (UTC)</span>
                <span>Actor</span>
                <span>Action</span>
                <span>previousHash</span>
                <span>currentHash</span>
              </div>
              <p className="audit-empty">
                {snapshot === null
                  ? "Audit records are unavailable."
                  : "No audit record is listed. previousHash and currentHash are not recorded."}
              </p>
            </section>
          </>
        )}
      </main>
    </section>
  );
}

function AuditFailure({ failure }: { failure: Failure }) {
  const state = moderationPanelState(failure.code);
  const title =
    state === "restricted"
      ? "Access restricted"
      : state === "invalid"
        ? "Audit not valid"
        : "Audit unavailable";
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
        error: body.error ?? { code: "unavailable", message: "The audit service is unavailable." },
      };
    }
    return { ok: true, data: body.data };
  } catch {
    return {
      ok: false,
      error: { code: "policy_unconfigured", message: "The audit service is unavailable." },
    };
  }
}
