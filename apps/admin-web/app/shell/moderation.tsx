"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { adminApiFetch } from "../../src/admin-browser";
import { moderationPanelState } from "../../src/moderation-state";
import { PageHeader } from "./page-header";
import { StatusPanel } from "./status-panel";

const identifier = /^[A-Za-z0-9_-]{1,80}$/;

interface Viewer {
  subject: string;
  role: "content_manager" | "reviewer" | "operations_manager" | "super_admin";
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
  status: "submitted" | "under_review" | "actioned" | "dismissed";
  submittedAt: string;
  moderatedBy: string | null;
}

interface Queue {
  items: Report[];
  nextCursor: string | null;
  viewer: Viewer;
}

interface Failure {
  code: string;
  message: string;
}

type Decision = "review" | "act" | "dismiss";

const targetLabels: Record<string, string> = {
  profile: "Profile",
  display_name: "Display name",
  idea_lab_submission: "Idea Lab submission",
};

const reasonLabels: Record<string, string> = {
  harassment: "Harassment",
  spam: "Spam",
  spoiler: "Spoiler",
  inappropriate_bio: "Inappropriate bio",
};

const statusLabels: Record<Report["status"], string> = {
  submitted: "Submitted",
  under_review: "Under review",
  actioned: "Actioned",
  dismissed: "Dismissed",
};

export function ModerationScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const selected = params.get("report");
  const [queue, setQueue] = useState<Queue | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [queueFailure, setQueueFailure] = useState<Failure | null>(null);
  const [detailFailure, setDetailFailure] = useState<Failure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, setPending] = useState<Decision | null>(null);
  const [saving, setSaving] = useState(false);
  const [paging, setPaging] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setQueueFailure(null);
    setDetailFailure(null);
    const listed = await moderation<Queue>("");
    if (!listed.ok) {
      setQueue(null);
      setReport(null);
      setQueueFailure(listed.error);
      setLoading(false);
      return;
    }
    setQueue(listed.data);
    if (selected === null || selected.trim() === "") {
      setReport(null);
      setLoading(false);
      return;
    }
    if (!identifier.test(selected)) {
      setReport(null);
      setDetailFailure({ code: "validation_error", message: "The request is not valid." });
      setLoading(false);
      return;
    }
    setReport((current) => (current?.id === selected ? current : null));
    const opened = await moderation<Report>(`/${encodeURIComponent(selected)}`);
    if (!opened.ok) {
      setReport(null);
      setDetailFailure(opened.error);
      setLoading(false);
      return;
    }
    setReport(opened.data);
    setLoading(false);
  }, [selected]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  function openReport(reportId: string) {
    setPending(null);
    setNotice(null);
    const search = new URLSearchParams(params);
    search.set("report", reportId);
    router.push(`/moderation?${search.toString()}`);
  }

  async function more(cursor: string) {
    if (paging || cursor === "") {
      return;
    }
    setPaging(true);
    setQueueFailure(null);
    const page = await moderation<Queue>(`?cursor=${encodeURIComponent(cursor)}`);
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

  async function confirm(decision: Decision) {
    if (saving || report === null) {
      return;
    }
    setSaving(true);
    setDetailFailure(null);
    const result = await moderation<Report>(`/${encodeURIComponent(report.id)}/${decision}`, {
      method: "POST",
      body: "{}",
    });
    setSaving(false);
    setPending(null);
    if (!result.ok) {
      setDetailFailure(result.error);
      return;
    }
    setNotice(confirmedCopy(decision));
    await load();
  }

  const canModerate =
    queue?.viewer.role === "operations_manager" || queue?.viewer.role === "super_admin";

  return (
    <article className="module studio">
      <PageHeader
        crumb="Safety / Moderation Queue"
        title="Reports and moderation cases"
        summary="The queue and the open report come from the stored report API. Development fixtures do not authorize this page. Appeal resolution stays on Appeals."
      />
      <div className="module-body">
        {notice !== null ? (
          <StatusPanel state="success" title="Report updated" message={notice} />
        ) : null}
        <div className="moderation-board">
          <section className="studio-panel" aria-labelledby="queue-title">
            <h2 id="queue-title">Reports</h2>
            <p className="moderation-note">
              The queue is paged by cursor. Status, player, and reason are not query filters,
              because the stored queue has no filter key.
            </p>
            {loading && queue === null && queueFailure === null ? (
              <StatusPanel
                state="loading"
                title="Loading moderation"
                message="Reading the moderation service."
              />
            ) : null}
            {queueFailure !== null ? <FailurePanel failure={queueFailure} /> : null}
            {queue !== null && queue.items.length === 0 ? (
              <StatusPanel
                state="empty"
                title="No report is stored"
                message="The report queue exists and returned no records."
              />
            ) : null}
            {queue !== null && queue.items.length > 0 ? (
              <>
                <ReportTable items={queue.items} selected={selected} onOpen={openReport} />
                <div className="studio-cards">
                  {queue.items.map((item) => (
                    <article key={item.id} data-current={item.id === selected ? "true" : "false"}>
                      <h2>{statusLabels[item.status]}</h2>
                      <p>
                        {item.id} · Reporter {item.playerId} · {targetLabel(item.target)} ·{" "}
                        {reasonLabel(item.reason)}
                      </p>
                      <button type="button" onClick={() => openReport(item.id)}>
                        Open report
                      </button>
                    </article>
                  ))}
                </div>
              </>
            ) : null}
            {queue?.nextCursor !== null && queue?.nextCursor !== undefined ? (
              <button
                type="button"
                onClick={() => void more(queue.nextCursor ?? "")}
                disabled={paging}
              >
                {paging ? "Loading reports" : "More reports"}
              </button>
            ) : null}
          </section>
          <section className="studio-panel" aria-labelledby="report-title">
            <h2 id="report-title">Report</h2>
            {queue === null && queueFailure !== null ? (
              <p className="moderation-note">The report queue is not available.</p>
            ) : null}
            {detailFailure !== null ? <FailurePanel failure={detailFailure} /> : null}
            {queue !== null && report === null && detailFailure === null ? (
              <p className="moderation-note">Open a report from the queue.</p>
            ) : null}
            {report !== null ? (
              <ReportDetail
                report={report}
                canModerate={canModerate}
                pending={pending}
                saving={saving}
                onPending={setPending}
                onConfirm={(decision) => void confirm(decision)}
              />
            ) : null}
            {queue !== null && !canModerate ? (
              <p className="moderation-note">
                This role can read the queue. It cannot record a moderation decision.
              </p>
            ) : null}
          </section>
        </div>
      </div>
    </article>
  );
}

function FailurePanel({ failure }: { failure: Failure }) {
  const state = moderationPanelState(failure.code);
  const title =
    state === "restricted"
      ? "Access restricted"
      : state === "invalid"
        ? "Report not valid"
        : "Moderation unavailable";
  return <StatusPanel state={state} title={title} message={failure.message} />;
}

function ReportTable({
  items,
  selected,
  onOpen,
}: {
  items: Report[];
  selected: string | null;
  onOpen: (id: string) => void;
}) {
  return (
    <table className="studio-table">
      <thead>
        <tr>
          <th>Report</th>
          <th>Reporter</th>
          <th>Target</th>
          <th>Reason</th>
          <th>Status</th>
          <th>Submitted</th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => (
          <tr
            key={item.id}
            className="moderation-row"
            data-current={item.id === selected ? "true" : "false"}
          >
            <td>
              <button type="button" className="text-link" onClick={() => onOpen(item.id)}>
                {item.id}
              </button>
            </td>
            <td>{item.playerId}</td>
            <td>{targetLabel(item.target)}</td>
            <td>{reasonLabel(item.reason)}</td>
            <td>
              <span className="moderation-pill" data-status={item.status}>
                {statusLabels[item.status]}
              </span>
            </td>
            <td>{item.submittedAt}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function ReportDetail({
  report,
  canModerate,
  pending,
  saving,
  onPending,
  onConfirm,
}: {
  report: Report;
  canModerate: boolean;
  pending: Decision | null;
  saving: boolean;
  onPending: (decision: Decision | null) => void;
  onConfirm: (decision: Decision) => void;
}) {
  return (
    <>
      <dl className="moderation-facts">
        <dt>Report id</dt>
        <dd>{report.id}</dd>
        <dt>Reporter</dt>
        <dd>{report.playerId}</dd>
        <dt>Target</dt>
        <dd>{targetLabel(report.target)}</dd>
        <dt>Reported player</dt>
        <dd>No reported player id is stored.</dd>
        <dt>Challenge</dt>
        <dd>No challenge or content id is stored.</dd>
        <dt>Reason</dt>
        <dd>{reasonLabel(report.reason)}</dd>
        <dt>Explanation</dt>
        <dd>{report.explanation}</dd>
        <dt>Status</dt>
        <dd>{statusLabels[report.status]}</dd>
        <dt>Submitted</dt>
        <dd>{report.submittedAt}</dd>
        <dt>Moderated by</dt>
        <dd>{report.moderatedBy ?? "Not recorded"}</dd>
        <dt>Attachments</dt>
        <dd>
          {report.attachments.length === 0
            ? "None"
            : report.attachments
                .map((item) => `${item.contentType}, ${String(item.sizeBytes)} bytes`)
                .join("; ")}
        </dd>
      </dl>
      <p className="moderation-note">
        Appeal review and resolution stay on <Link href="/appeals">Appeals</Link>. An appeal outcome
        is not recorded from this page.
      </p>
      {canModerate ? (
        <DecisionPanel
          status={report.status}
          pending={pending}
          saving={saving}
          onPending={onPending}
          onConfirm={onConfirm}
        />
      ) : null}
    </>
  );
}

function DecisionPanel({
  status,
  pending,
  saving,
  onPending,
  onConfirm,
}: {
  status: Report["status"];
  pending: Decision | null;
  saving: boolean;
  onPending: (decision: Decision | null) => void;
  onConfirm: (decision: Decision) => void;
}) {
  const choices = decisionsFor(status);
  if (choices.length === 0) {
    return <p className="moderation-note">This report has no further moderation step.</p>;
  }
  return (
    <div className="moderation-actions">
      <p className="moderation-note">
        The decision body is empty. The server records the verified administrator. A client role,
        actor, time, or status is rejected.
      </p>
      {choices.map((choice) => (
        <button key={choice} type="button" onClick={() => onPending(choice)} disabled={saving}>
          {decisionLabel(choice)}
        </button>
      ))}
      {pending !== null ? (
        <section className="lock" aria-labelledby="confirm-title">
          <h2 id="confirm-title">Confirm {decisionLabel(pending).toLowerCase()}</h2>
          <p>{confirmCopy(pending)}</p>
          <button type="button" onClick={() => onConfirm(pending)} disabled={saving}>
            {saving ? "Recording" : "Confirm"}
          </button>
          <button type="button" onClick={() => onPending(null)} disabled={saving}>
            Cancel
          </button>
        </section>
      ) : null}
    </div>
  );
}

function targetLabel(target: string): string {
  return targetLabels[target] ?? target;
}

function reasonLabel(reason: string): string {
  return reasonLabels[reason] ?? reason;
}

function decisionsFor(status: Report["status"]): Decision[] {
  if (status === "submitted") {
    return ["review"];
  }
  if (status === "under_review") {
    return ["act", "dismiss"];
  }
  return [];
}

function decisionLabel(decision: Decision): string {
  if (decision === "review") {
    return "Start review";
  }
  if (decision === "act") {
    return "Record action";
  }
  return "Dismiss report";
}

function confirmCopy(decision: Decision): string {
  if (decision === "review") {
    return "This moves the report from submitted to under review.";
  }
  if (decision === "act") {
    return "This moves the report from under review to actioned. It does not ban, score, or delete an account.";
  }
  return "This moves the report from under review to dismissed. It does not change the player account.";
}

function confirmedCopy(decision: Decision): string {
  if (decision === "review") {
    return "The report is under review.";
  }
  if (decision === "act") {
    return "The report is actioned.";
  }
  return "The report is dismissed.";
}

async function moderation<T>(
  path: string,
  init?: { method: "POST"; body: string },
): Promise<{ ok: true; data: T } | { ok: false; error: Failure }> {
  try {
    const response = await adminApiFetch(`/api/moderation${path}`, {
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
          code: "policy_unconfigured",
          message: "The moderation service is unavailable.",
        },
      };
    }
    return { ok: true, data: body.data };
  } catch {
    return {
      ok: false,
      error: { code: "policy_unconfigured", message: "The moderation service is unavailable." },
    };
  }
}
