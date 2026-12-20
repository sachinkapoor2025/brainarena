"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { adminApiFetch } from "../../src/admin-browser";
import { moderationPanelState } from "../../src/moderation-state";
import { StatusPanel } from "./status-panel";

const identifier = /^[A-Za-z0-9_-]{1,80}$/;
const hourMs = 60 * 60 * 1000;

interface Viewer {
  subject: string;
  role: "content_manager" | "reviewer" | "operations_manager" | "super_admin";
}

interface Appeal {
  id: string;
  playerId: string;
  decisionId: string;
  explanation: string;
  status: "eligible" | "submitted" | "under_review" | "resolved";
  submittedAt: string | null;
  slaDueAt: string | null;
  resolvedAt: string | null;
  withinSla: boolean | null;
  outcome: null;
}

interface Queue {
  items: Appeal[];
  nextCursor: string | null;
  viewer: Viewer;
}

interface Attachment {
  contentType: string;
  sizeBytes: number;
}

interface Report {
  id: string;
  playerId: string;
  target: string;
  reason: string;
  explanation: string;
  attachments: Attachment[];
  status: string;
  submittedAt: string;
  moderatedBy: string | null;
}

interface Failure {
  code: string;
  message: string;
}

export function AppealsScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const selected = params.get("appeal");
  const [queue, setQueue] = useState<Queue | null>(null);
  const [appeal, setAppeal] = useState<Appeal | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [playerName, setPlayerName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [queueFailure, setQueueFailure] = useState<Failure | null>(null);
  const [detailFailure, setDetailFailure] = useState<Failure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [paging, setPaging] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    setLoading(true);
    setQueueFailure(null);
    setDetailFailure(null);
    const listed = await readJson<Queue>("/api/appeals");
    if (!listed.ok) {
      setQueue(null);
      setAppeal(null);
      setReport(null);
      setPlayerName(null);
      setQueueFailure(listed.error);
      setLoading(false);
      return;
    }
    setQueue(listed.data);
    setNow(Date.now());
    if (selected === null || selected.trim() === "") {
      setAppeal(null);
      setReport(null);
      setPlayerName(null);
      setLoading(false);
      return;
    }
    if (!identifier.test(selected)) {
      setAppeal(null);
      setReport(null);
      setPlayerName(null);
      setDetailFailure({ code: "validation_error", message: "The request is not valid." });
      setLoading(false);
      return;
    }
    const opened = await readJson<Appeal>(`/api/appeals/${encodeURIComponent(selected)}`);
    if (!opened.ok) {
      setAppeal(null);
      setReport(null);
      setPlayerName(null);
      setDetailFailure(opened.error);
      setLoading(false);
      return;
    }
    setAppeal(opened.data);
    const [linked, profile] = await Promise.all([
      readJson<Report>(`/api/moderation/${encodeURIComponent(opened.data.decisionId)}`),
      readJson<{ player?: { displayName?: string } }>(
        `/api/players/${encodeURIComponent(opened.data.playerId)}`,
      ),
    ]);
    setReport(linked.ok ? linked.data : null);
    setPlayerName(profile.ok ? (profile.data.player?.displayName ?? null) : null);
    setLoading(false);
  }, [selected]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  function openAppeal(appealId: string) {
    setConfirming(false);
    setNotice(null);
    const search = new URLSearchParams(params);
    search.set("appeal", appealId);
    router.push(`/appeals?${search.toString()}`);
  }

  async function more(cursor: string) {
    if (paging || cursor === "") {
      return;
    }
    setPaging(true);
    const page = await readJson<Queue>(`/api/appeals?cursor=${encodeURIComponent(cursor)}`);
    setPaging(false);
    if (!page.ok) {
      setQueueFailure(page.error);
      return;
    }
    setQueue((current) =>
      current === null
        ? page.data
        : {
            ...current,
            items: [...current.items, ...page.data.items],
            nextCursor: page.data.nextCursor,
          },
    );
  }

  async function confirmReview() {
    if (saving || appeal === null) {
      return;
    }
    setSaving(true);
    setDetailFailure(null);
    const result = await readJson<Appeal>(`/api/appeals/${encodeURIComponent(appeal.id)}/review`, {
      method: "POST",
      body: "{}",
    });
    setSaving(false);
    setConfirming(false);
    if (!result.ok) {
      setDetailFailure(result.error);
      return;
    }
    setNotice("The appeal is under review. No outcome was recorded.");
    await load();
  }

  const viewer = queue?.viewer ?? null;
  const conflict =
    viewer !== null &&
    report !== null &&
    report.moderatedBy !== null &&
    report.moderatedBy === viewer.subject;
  const canReview =
    viewer !== null &&
    report !== null &&
    appeal !== null &&
    appeal.status === "submitted" &&
    report.moderatedBy !== null &&
    report.moderatedBy !== viewer.subject &&
    (viewer.role === "operations_manager" || viewer.role === "super_admin");
  return (
    <article className="appeals">
      <header className="appeals-head">
        <div>
          <span className="appeals-crumb">Safety / Player Appeals</span>
          <h1>
            <span className="appeals-title-desktop">Appeals Review & 72h SLA</span>
            <span className="appeals-title-tablet">Appeals Queue & 72h SLA</span>
            <span className="appeals-title-mobile">Appeals (72h SLA)</span>
          </h1>
        </div>
        <span className="appeals-chip">SLA target: 72h</span>
      </header>
      <div className="appeals-body">
        <section className="appeals-queue" aria-labelledby="appeal-queue-title">
          <h2 id="appeal-queue-title" className="appeals-sr">
            Appeals queue
          </h2>
          <p className="appeals-note">
            The queue is paged by cursor. Status and player are not filters. Development fixtures do
            not authorize this page.
          </p>
          {queueFailure !== null ? <AppealFailure failure={queueFailure} /> : null}
          {notice !== null ? (
            <StatusPanel state="success" title="Appeal updated" message={notice} />
          ) : null}
          {loading && queue === null && queueFailure === null ? (
            <StatusPanel
              state="loading"
              title="Loading appeals"
              message="Reading the appeals service."
            />
          ) : null}
          {queue !== null && queue.items.length === 0 ? (
            <StatusPanel
              state="empty"
              title="No appeal is stored"
              message="The appeal queue exists and returned no records."
            />
          ) : null}
          {queue !== null && queue.items.length > 0 ? (
            <>
              <div className="appeals-columns" aria-hidden="true">
                <span>Appeal</span>
                <span>Player</span>
                <span>SLA remaining</span>
                <span>Status</span>
              </div>
              <div className="appeals-rows">
                {queue.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="appeals-row"
                    aria-current={item.id === appeal?.id ? "true" : undefined}
                    onClick={() => openAppeal(item.id)}
                  >
                    <span className="appeals-id">{item.id}</span>
                    <span>{item.playerId}</span>
                    <span
                      className="appeals-remaining"
                      data-remaining={remaining(item.slaDueAt, now)}
                    >
                      {remaining(item.slaDueAt, now)}
                    </span>
                    <span className="appeals-status">
                      <span className="appeals-pill" data-status={item.status}>
                        {item.status.toUpperCase()}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : null}
          {queue?.nextCursor !== null && queue?.nextCursor !== undefined ? (
            <button
              type="button"
              className="appeals-more"
              onClick={() => void more(queue.nextCursor ?? "")}
              disabled={paging}
            >
              {paging ? "Loading appeals" : "More appeals"}
            </button>
          ) : null}
        </section>
        <aside className="appeals-detail" aria-labelledby="appeal-detail-title">
          {appeal === null ? <h2 id="appeal-detail-title">Appeal</h2> : null}
          {queue === null && queueFailure !== null ? (
            <p>The appeal queue is not available.</p>
          ) : null}
          {detailFailure !== null ? <AppealFailure failure={detailFailure} /> : null}
          {queue !== null && appeal === null && detailFailure === null ? (
            <p>Open an appeal from the queue.</p>
          ) : null}
          {appeal !== null ? (
            <AppealDetail
              appeal={appeal}
              report={report}
              playerName={playerName}
              now={now}
              conflict={conflict}
              canReview={canReview}
              viewOnly={
                viewer !== null &&
                viewer.role !== "operations_manager" &&
                viewer.role !== "super_admin"
              }
              confirming={confirming}
              saving={saving}
              onConfirming={setConfirming}
              onConfirm={() => void confirmReview()}
            />
          ) : null}
        </aside>
      </div>
    </article>
  );
}

function AppealFailure({ failure }: { failure: Failure }) {
  const state = moderationPanelState(failure.code);
  const title =
    state === "restricted"
      ? "Access restricted"
      : state === "invalid"
        ? "Appeal not valid"
        : "Appeals unavailable";
  return <StatusPanel state={state} title={title} message={failure.message} />;
}

function AppealDetail({
  appeal,
  report,
  playerName,
  now,
  conflict,
  canReview,
  viewOnly,
  confirming,
  saving,
  onConfirming,
  onConfirm,
}: {
  appeal: Appeal;
  report: Report | null;
  playerName: string | null;
  now: number;
  conflict: boolean;
  canReview: boolean;
  viewOnly: boolean;
  confirming: boolean;
  saving: boolean;
  onConfirming: (value: boolean) => void;
  onConfirm: () => void;
}) {
  const name = playerName ?? appeal.playerId;
  return (
    <>
      <div className="appeals-detail-head">
        <div>
          <span className="appeals-link-id">
            {appeal.id} · Linked: {appeal.decisionId}
          </span>
          <h2 id="appeal-detail-title">Appeal by {name}</h2>
        </div>
        <span className="appeals-origin">
          Orig. moderator: {report === null ? "Unknown" : (report.moderatedBy ?? "Not recorded")}
        </span>
      </div>
      {conflict ? (
        <div className="appeals-conflict" role="status">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2 4 5v6c0 5 3.4 8.4 8 11 4.6-2.6 8-6 8-11V5l-8-3Zm0 4.2 5.2 1.9v3.7c0 3.4-2.2 6-5.2 7.8-3-1.8-5.2-4.4-5.2-7.8V8.1L12 6.2Zm-1 3.3v4h2v-4h-2Zm0 5.2v2h2v-2h-2Z" />
          </svg>
          <p>
            <strong>Conflict-of-interest guard:</strong> you recorded the original moderation action
            on {appeal.decisionId}. You cannot decide this appeal.
          </p>
        </div>
      ) : null}
      <dl className="appeals-facts">
        <div>
          <dt>Player</dt>
          <dd>{name}</dd>
        </div>
        <div>
          <dt>Player id</dt>
          <dd>{appeal.playerId}</dd>
        </div>
        <div>
          <dt>Submitted</dt>
          <dd>{appeal.submittedAt ?? "Not recorded"}</dd>
        </div>
        <div>
          <dt>72-hour deadline</dt>
          <dd>{appeal.slaDueAt ?? "Not recorded"}</dd>
        </div>
        <div>
          <dt>SLA remaining</dt>
          <dd>{remaining(appeal.slaDueAt, now)}</dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>{appeal.status}</dd>
        </div>
        <div>
          <dt>Resolved</dt>
          <dd>{appeal.resolvedAt ?? "Not recorded"}</dd>
        </div>
        <div>
          <dt>Outcome</dt>
          <dd>Not configured</dd>
        </div>
      </dl>
      <section className="appeals-copy">
        <h3>Explanation</h3>
        <p>{appeal.explanation}</p>
      </section>
      {report === null ? (
        <p className="appeals-note">The linked report is not available.</p>
      ) : (
        <section className="appeals-report">
          <h3>Linked report</h3>
          <p>
            {report.id} · {report.status} · {report.target} · {report.reason}
          </p>
          <p>
            <a href={`/moderation?report=${encodeURIComponent(report.id)}`}>Open in Moderation</a>
            {" · "}
            <a href={`/players?player=${encodeURIComponent(appeal.playerId)}`}>Open player</a>
          </p>
          <h3>Report attachments</h3>
          <p>An appeal does not store attachments. The report stores content type and size only.</p>
          {report.attachments.length === 0 ? <p>None</p> : null}
          {report.attachments.map((attachment) => (
            <p
              key={`${attachment.contentType}-${String(attachment.sizeBytes)}`}
              className="appeals-file"
            >
              {attachment.contentType} · {String(attachment.sizeBytes)} bytes
            </p>
          ))}
        </section>
      )}
      <section className="appeals-actions" aria-labelledby="resolution-title">
        {viewOnly ? <p>This role can read the queue. It cannot start review.</p> : null}
        {canReview ? (
          <button
            type="button"
            className="appeals-review"
            onClick={() => onConfirming(true)}
            disabled={saving}
          >
            Start review
          </button>
        ) : null}
        {confirming ? (
          <section className="lock" aria-labelledby="confirm-title">
            <h2 id="confirm-title">Confirm start review</h2>
            <p>
              This moves the appeal from submitted to under review. It does not write an outcome or
              a resolved time.
            </p>
            <button type="button" onClick={onConfirm} disabled={saving}>
              {saving ? "Recording" : "Confirm"}
            </button>
            <button type="button" onClick={() => onConfirming(false)} disabled={saving}>
              Cancel
            </button>
          </section>
        ) : null}
        <h2 id="resolution-title">Resolution unavailable</h2>
        <p>
          Appeal outcomes are not configured. This page does not write an outcome or a resolved
          time.
        </p>
      </section>
    </>
  );
}

function remaining(due: string | null, now: number): string {
  if (due === null) {
    return "Not recorded";
  }
  const delta = Date.parse(due) - now;
  if (Number.isNaN(delta)) {
    return "Not recorded";
  }
  if (delta <= 0) {
    return "Past deadline";
  }
  const hours = Math.floor(delta / hourMs);
  const minutes = Math.floor((delta % hourMs) / (60 * 1000));
  return `${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m`;
}

async function readJson<T>(
  path: string,
  init?: { method: "POST"; body: string },
): Promise<{ ok: true; data: T } | { ok: false; error: Failure }> {
  try {
    const response = await adminApiFetch(path, {
      method: init?.method ?? "GET",
      headers: init === undefined ? undefined : { "content-type": "application/json" },
      body: init?.body,
      cache: "no-store",
    });
    const body = (await response.json()) as { ok: boolean; data?: T; error?: Failure };
    if (!body.ok || body.data === undefined) {
      return {
        ok: false,
        error: body.error ?? {
          code: "validation_error",
          message: "The appeals service is unavailable.",
        },
      };
    }
    return { ok: true, data: body.data };
  } catch {
    return {
      ok: false,
      error: { code: "policy_unconfigured", message: "The appeals service is unavailable." },
    };
  }
}
