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
  retentionDays: number;
  maxChainDepth: number;
  messages: { items: []; available: false; reason: string };
  categories: { name: "permanent" | "transient" | "unknown"; count: null }[];
  chain: { available: false; items: []; reason: string };
  override: { available: false; reasonCodes: string[]; reason: string };
  actions: [];
}

interface Failure {
  code: string;
  message: string;
}

const categoryLabels: Record<Snapshot["categories"][number]["name"], string> = {
  permanent: "Permanent",
  transient: "Transient",
  unknown: "Unknown",
};

export function DlqScreen() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<Failure | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      const loaded = await readJson<Snapshot>("/api/dlq");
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

  const retention =
    snapshot === null
      ? "Retention: unavailable"
      : `DLQ Retention: ${String(snapshot.retentionDays)} days`;
  const depth = snapshot === null ? null : snapshot.maxChainDepth;

  return (
    <section className="dlq" aria-labelledby="dlq-title">
      <header className="dlq-head">
        <div>
          <span className="dlq-crumb">Operations / Dead-Letter Queue</span>
          <h1 id="dlq-title">
            <span className="dlq-title-wide">DLQ Redrive &amp; Replacement Chain</span>
            <span className="dlq-title-tablet">DLQ &amp; Replacement Chain Recovery</span>
            <span className="dlq-title-mobile">DLQ &amp; Recovery</span>
          </h1>
        </div>
        <span className="dlq-retention">
          <span className="dlq-retention-wide">{retention}</span>
          <span className="dlq-retention-short">
            {snapshot === null ? "Unavailable" : `${String(snapshot.retentionDays)}d Retention`}
          </span>
        </span>
      </header>
      <main className="dlq-main">
        {loading ? (
          <StatusPanel
            state="loading"
            title="Loading DLQ"
            message="Reading the dead-letter queue."
          />
        ) : null}
        {failure === null ? null : <DlqFailure failure={failure} />}
        {snapshot === null || loading ? null : (
          <StatusPanel
            state="unconfigured"
            title="DLQ is not configured"
            message={snapshot.messages.reason}
          />
        )}
        {loading ? null : (
          <div className="dlq-board">
            <section className="dlq-messages" aria-labelledby="dlq-messages-title">
              <h2 id="dlq-messages-title">DLQ messages</h2>
              <div className="dlq-columns">
                <span>Job ID</span>
                <span>Error category</span>
                <span>Chain depth</span>
                <span>Action</span>
              </div>
              <p className="dlq-empty">
                {snapshot === null
                  ? "Failed jobs are unavailable."
                  : "No failed job is stored. Redrive is not registered."}
              </p>
              <ul className="dlq-categories">
                {(snapshot?.categories ?? defaultCategories).map((category) => (
                  <li key={category.name}>
                    <span>{categoryLabels[category.name]}</span>
                    <span>{snapshot === null ? "Unavailable" : "Not stored"}</span>
                  </li>
                ))}
              </ul>
            </section>
            <aside className="dlq-chain" aria-labelledby="dlq-chain-title">
              <span className="dlq-chain-state">
                {snapshot === null
                  ? "Chain state: unavailable"
                  : `Chain stops at depth ${String(depth)} / ${String(depth)}. No chain is stored.`}
              </span>
              <h2 id="dlq-chain-title">Replacement chain</h2>
              <ul className="dlq-links">
                <li>
                  <span>Original</span>
                  <span>{snapshot === null ? "Unavailable" : "Not stored"}</span>
                </li>
                <li>
                  <span>Replacement 1</span>
                  <span>{snapshot === null ? "Unavailable" : "Not stored"}</span>
                </li>
                <li>
                  <span>Replacement 2</span>
                  <span>{snapshot === null ? "Unavailable" : "Not stored"}</span>
                </li>
                <li>
                  <span>Replacement 3</span>
                  <span>{snapshot === null ? "Unavailable" : "Not stored"}</span>
                </li>
              </ul>
              <div className="dlq-override">
                <h3>Super Admin final override</h3>
                <p>
                  {snapshot === null ? "Final override is unavailable." : snapshot.override.reason}
                </p>
                <p>
                  Approved reason codes:{" "}
                  {snapshot === null ? "unavailable" : snapshot.override.reasonCodes.join(", ")}.
                  None can be submitted.
                </p>
                <p>
                  The original job stays immutable. This page does not redrive a message or execute
                  a final override.
                </p>
                <button type="button" disabled>
                  Batch redrive unavailable
                </button>
                <button type="button" disabled>
                  Final override unavailable
                </button>
              </div>
            </aside>
          </div>
        )}
      </main>
    </section>
  );
}

const defaultCategories: Snapshot["categories"] = [
  { name: "permanent", count: null },
  { name: "transient", count: null },
  { name: "unknown", count: null },
];

function DlqFailure({ failure }: { failure: Failure }) {
  const state = moderationPanelState(failure.code);
  const title =
    state === "restricted"
      ? "Access restricted"
      : state === "invalid"
        ? "DLQ not valid"
        : "DLQ unavailable";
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
        error: body.error ?? { code: "unavailable", message: "The DLQ service is unavailable." },
      };
    }
    return { ok: true, data: body.data };
  } catch {
    return {
      ok: false,
      error: { code: "policy_unconfigured", message: "The DLQ service is unavailable." },
    };
  }
}
