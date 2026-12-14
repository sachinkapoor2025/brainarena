import assert from "node:assert/strict";
import test from "node:test";
import type { PlayerReport, StoredAppeal } from "@brainarena/shared-types";
import { createMemoryAdapters } from "../../adapters/memory.js";
import { PersistenceConflictError } from "../persistence-error.js";
import { createPlayerIdentityService } from "../identity/player-identity-service.js";
import { APPEAL_SLA_MS, transitionAppeal } from "./appeal.js";
import { createPlayerModerationService } from "./player-moderation-service.js";

const now = "2026-06-01T00:00:00.000Z";
const due = "2026-06-04T00:00:00.000Z";

test("a player files, lists, and reads only their own reports", async () => {
  const harness = createHarness();
  const player = await register(harness, "subject-1", "register-report-1");
  const other = await register(harness, "subject-2", "register-report-2");
  const identity = { subject: "subject-1", emailVerified: true };
  const otherIdentity = { subject: "subject-2", emailVerified: true };

  const invalidCategory = await harness.moderation.submitReport({
    identity,
    idempotencyKey: "report-category-1",
    untrusted: reportBody("report-category-1", { reason: "other" }),
  });
  assert.equal(invalidCategory.ok, false);
  if (!invalidCategory.ok) {
    assert.equal(invalidCategory.code, "validation_error");
  }
  const empty = await harness.moderation.submitReport({
    identity,
    idempotencyKey: "report-empty-1",
    untrusted: reportBody("report-empty-1", { explanation: "" }),
  });
  assert.equal(empty.ok, false);
  if (!empty.ok) {
    assert.equal(empty.code, "validation_error");
  }
  const blank = await harness.moderation.submitReport({
    identity,
    idempotencyKey: "report-blank-1",
    untrusted: reportBody("report-blank-1", { explanation: "   " }),
  });
  assert.equal(blank.ok, false);
  if (!blank.ok) {
    assert.equal(blank.code, "validation_error");
  }
  const tooLong = await harness.moderation.submitReport({
    identity,
    idempotencyKey: "report-long-1",
    untrusted: reportBody("report-long-1", { explanation: "a".repeat(2001) }),
  });
  assert.equal(tooLong.ok, false);
  if (!tooLong.ok) {
    assert.equal(tooLong.code, "validation_error");
  }
  const claimed = await harness.moderation.submitReport({
    identity,
    idempotencyKey: "report-owner-1",
    untrusted: reportBody("report-owner-1", { playerId: other.playerId }),
  });
  assert.equal(claimed.ok, false);
  if (!claimed.ok) {
    assert.equal(claimed.code, "client_identity_rejected");
  }
  const status = await harness.moderation.submitReport({
    identity,
    idempotencyKey: "report-status-1",
    untrusted: reportBody("report-status-1", { status: "actioned" }),
  });
  assert.equal(status.ok, false);
  if (!status.ok) {
    assert.equal(status.code, "client_identity_rejected");
  }
  const clock = await harness.moderation.submitReport({
    identity,
    idempotencyKey: "report-clock-1",
    untrusted: reportBody("report-clock-1", { submittedAt: "2020-01-01T00:00:00.000Z" }),
  });
  assert.equal(clock.ok, false);
  if (!clock.ok) {
    assert.equal(clock.code, "client_clock_rejected");
  }
  const notes = await harness.moderation.submitReport({
    identity,
    idempotencyKey: "report-notes-1",
    untrusted: reportBody("report-notes-1", { moderatorNote: "hidden" }),
  });
  assert.equal(notes.ok, false);
  if (!notes.ok) {
    assert.equal(notes.code, "validation_error");
  }

  const created = await harness.moderation.submitReport({
    identity,
    idempotencyKey: "report-create-1",
    untrusted: reportBody("report-create-1", { explanation: "a" }),
  });
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  assert.equal(created.data.playerId, player.playerId);
  assert.equal(created.data.status, "submitted");
  assert.equal(created.data.submittedAt, now);
  assert.equal(created.data.explanation, "a");
  assert.equal(created.data.id.startsWith("rpt-"), true);
  assert.deepEqual(reportKeys(created.data), visibleReportKeys);
  const exact = await harness.moderation.submitReport({
    identity,
    idempotencyKey: "report-create-2",
    untrusted: reportBody("report-create-2", { explanation: "b".repeat(2000) }),
  });
  assert.equal(exact.ok && exact.data.explanation.length, 2000);
  const replay = await harness.moderation.submitReport({
    identity,
    idempotencyKey: "report-create-1",
    untrusted: reportBody("report-create-1", { explanation: "a" }),
  });
  assert.equal(replay.ok && replay.data.id, created.data.id);
  const conflict = await harness.moderation.submitReport({
    identity,
    idempotencyKey: "report-create-1",
    untrusted: reportBody("report-create-1", { explanation: "different text" }),
  });
  assert.equal(conflict.ok, false);
  if (!conflict.ok) {
    assert.equal(conflict.code, "conflict");
  }
  const stolen = await harness.moderation.submitReport({
    identity: otherIdentity,
    idempotencyKey: "report-create-1",
    untrusted: reportBody("report-create-1", { explanation: "a" }),
  });
  assert.equal(stolen.ok, false);
  if (!stolen.ok) {
    assert.equal(stolen.code, "conflict");
  }

  const loaded = await harness.moderation.getReport(identity, created.data.id);
  assert.equal(loaded.ok && loaded.data.id, created.data.id);
  const hidden = await harness.moderation.getReport(otherIdentity, created.data.id);
  assert.equal(hidden.ok, false);
  if (!hidden.ok) {
    assert.equal(hidden.code, "not_found");
  }
  const firstPage = await harness.moderation.listReports(identity, { limit: 1 });
  assert.equal(firstPage.ok && firstPage.data.items.length, 1);
  assert.equal(firstPage.ok && firstPage.data.nextCursor !== null, true);
  const secondPage = await harness.moderation.listReports(identity, {
    limit: 1,
    cursor: firstPage.ok ? firstPage.data.nextCursor : null,
  });
  assert.equal(secondPage.ok && secondPage.data.items.length, 1);
  assert.equal(secondPage.ok && secondPage.data.nextCursor, null);
  const ids = [
    ...(firstPage.ok ? firstPage.data.items : []),
    ...(secondPage.ok ? secondPage.data.items : []),
  ].map((report) => report.id);
  assert.deepEqual(
    [...ids].sort((left, right) => left.localeCompare(right)),
    ids,
  );
  const repeated = await harness.moderation.listReports(identity, { limit: 1 });
  assert.equal(
    repeated.ok && repeated.data.items[0]?.id,
    firstPage.ok && firstPage.data.items[0]?.id,
  );
  const foreignPage = await harness.moderation.listReports(otherIdentity, {
    cursor: firstPage.ok ? firstPage.data.nextCursor : null,
  });
  assert.equal(foreignPage.ok, false);
  if (!foreignPage.ok) {
    assert.equal(foreignPage.code, "validation_error");
  }
  for (const report of firstPage.ok ? firstPage.data.items : []) {
    assert.equal(JSON.stringify(report).includes("moderatorNote"), false);
    assert.equal(JSON.stringify(report).includes("internalNote"), false);
  }
  const audits = await harness.adapters.audit.list();
  assert.equal(audits.filter((record) => record.action === "player_report_submitted").length, 2);
  assert.equal(
    audits.some((record) => JSON.stringify(record).includes("moderatorNote")),
    false,
  );
  assert.equal("decide" in harness.moderation, false);
  assert.equal("resolve" in harness.moderation, false);
});

test("a player appeals only an owned decided report inside the 72-hour SLA", async () => {
  const harness = createHarness();
  const player = await register(harness, "subject-1", "register-appeal-1");
  const other = await register(harness, "subject-2", "register-appeal-2");
  const identity = { subject: "subject-1", emailVerified: true };
  const otherIdentity = { subject: "subject-2", emailVerified: true };
  const filed = await harness.moderation.submitReport({
    identity,
    idempotencyKey: "report-open-1",
    untrusted: reportBody("report-open-1"),
  });
  assert.equal(filed.ok, true);
  if (!filed.ok) {
    return;
  }
  await harness.adapters.reports.save(decidedReport(player.playerId, "decision-1", "actioned"));
  await harness.adapters.reports.save(decidedReport(player.playerId, "decision-2", "dismissed"));
  await harness.adapters.reports.save(decidedReport(other.playerId, "decision-other", "actioned"));

  const ineligible = await harness.moderation.submitAppeal({
    identity,
    idempotencyKey: "appeal-open-1",
    untrusted: appealBody("appeal-open-1", filed.data.id),
  });
  assert.equal(ineligible.ok, false);
  if (!ineligible.ok) {
    assert.equal(ineligible.code, "invalid_transition");
  }
  const missing = await harness.moderation.submitAppeal({
    identity,
    idempotencyKey: "appeal-missing-1",
    untrusted: appealBody("appeal-missing-1", "missing-decision"),
  });
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.code, "not_found");
  }
  const unrelated = await harness.moderation.submitAppeal({
    identity,
    idempotencyKey: "appeal-other-1",
    untrusted: appealBody("appeal-other-1", "decision-other"),
  });
  assert.equal(unrelated.ok, false);
  if (!unrelated.ok) {
    assert.equal(unrelated.code, "not_found");
  }
  const deadline = await harness.moderation.submitAppeal({
    identity,
    idempotencyKey: "appeal-deadline-1",
    untrusted: appealBody("appeal-deadline-1", "decision-1", {
      slaDueAt: "2026-06-04T00:00:00.000Z",
    }),
  });
  assert.equal(deadline.ok, false);
  if (!deadline.ok) {
    assert.equal(deadline.code, "client_clock_rejected");
  }
  const timestamp = await harness.moderation.submitAppeal({
    identity,
    idempotencyKey: "appeal-time-1",
    untrusted: appealBody("appeal-time-1", "decision-1", {
      submittedAt: "2020-01-01T00:00:00.000Z",
    }),
  });
  assert.equal(timestamp.ok, false);
  if (!timestamp.ok) {
    assert.equal(timestamp.code, "client_clock_rejected");
  }
  const status = await harness.moderation.submitAppeal({
    identity,
    idempotencyKey: "appeal-status-1",
    untrusted: appealBody("appeal-status-1", "decision-1", { status: "resolved" }),
  });
  assert.equal(status.ok, false);
  if (!status.ok) {
    assert.equal(status.code, "client_identity_rejected");
  }
  const empty = await harness.moderation.submitAppeal({
    identity,
    idempotencyKey: "appeal-empty-1",
    untrusted: appealBody("appeal-empty-1", "decision-1", { explanation: "" }),
  });
  assert.equal(empty.ok, false);
  if (!empty.ok) {
    assert.equal(empty.code, "validation_error");
  }
  const tooLong = await harness.moderation.submitAppeal({
    identity,
    idempotencyKey: "appeal-long-1",
    untrusted: appealBody("appeal-long-1", "decision-1", { explanation: "c".repeat(2001) }),
  });
  assert.equal(tooLong.ok, false);
  if (!tooLong.ok) {
    assert.equal(tooLong.code, "validation_error");
  }

  const created = await harness.moderation.submitAppeal({
    identity,
    idempotencyKey: "appeal-create-1",
    untrusted: appealBody("appeal-create-1", "decision-1", { explanation: "owner-appeal-text" }),
  });
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  assert.equal(created.data.playerId, player.playerId);
  assert.equal(created.data.decisionId, "decision-1");
  assert.equal(created.data.status, "submitted");
  assert.equal(created.data.submittedAt, now);
  assert.equal(created.data.slaDueAt, due);
  assert.equal(created.data.resolvedAt, null);
  assert.equal(created.data.withinSla, null);
  assert.equal(created.data.outcome, null);
  assert.equal(created.data.explanation, "owner-appeal-text");
  assert.equal(Date.parse(created.data.slaDueAt ?? "") - Date.parse(now), APPEAL_SLA_MS);
  assert.deepEqual(appealKeys(created.data), visibleAppealKeys);
  const dismissed = await harness.moderation.submitAppeal({
    identity,
    idempotencyKey: "appeal-create-2",
    untrusted: appealBody("appeal-create-2", "decision-2", { explanation: "e".repeat(2000) }),
  });
  assert.equal(dismissed.ok && dismissed.data.status, "submitted");
  assert.equal(dismissed.ok && dismissed.data.decisionId, "decision-2");
  assert.equal(dismissed.ok && dismissed.data.explanation.length, 2000);
  const duplicate = await harness.moderation.submitAppeal({
    identity,
    idempotencyKey: "appeal-create-3",
    untrusted: appealBody("appeal-create-3", "decision-1"),
  });
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) {
    assert.equal(duplicate.code, "appeal_exists");
  }
  const replay = await harness.moderation.submitAppeal({
    identity,
    idempotencyKey: "appeal-create-1",
    untrusted: appealBody("appeal-create-1", "decision-1", { explanation: "owner-appeal-text" }),
  });
  assert.equal(replay.ok && replay.data.id, created.data.id);
  assert.equal(replay.ok && replay.data.slaDueAt, due);
  assert.equal(replay.ok && replay.data.explanation, "owner-appeal-text");
  const loaded = await harness.moderation.getAppeal(identity, created.data.id);
  assert.equal(loaded.ok && loaded.data.decisionId, "decision-1");
  assert.equal(loaded.ok && loaded.data.explanation, "owner-appeal-text");
  const hidden = await harness.moderation.getAppeal(otherIdentity, created.data.id);
  assert.equal(hidden.ok, false);
  if (!hidden.ok) {
    assert.equal(hidden.code, "not_found");
  }
  const page = await harness.moderation.listAppeals(identity, { limit: 1 });
  assert.equal(page.ok && page.data.items.length, 1);
  assert.equal(page.ok && page.data.nextCursor !== null, true);
  const next = await harness.moderation.listAppeals(identity, {
    limit: 1,
    cursor: page.ok ? page.data.nextCursor : null,
  });
  assert.equal(next.ok && next.data.items.length, 1);
  assert.equal(next.ok && next.data.nextCursor, null);
  const listedAppeals = [...(page.ok ? page.data.items : []), ...(next.ok ? next.data.items : [])];
  const decisionIds = listedAppeals.map((appeal) => appeal.decisionId);
  assert.deepEqual(
    listedAppeals.map((appeal) => appeal.explanation),
    ["owner-appeal-text", "e".repeat(2000)],
  );
  assert.deepEqual(decisionIds, ["decision-1", "decision-2"]);
  const otherList = await harness.moderation.listAppeals(otherIdentity, {});
  assert.equal(otherList.ok && otherList.data.items.length, 0);
  const illegal = transitionAppeal(
    {
      status: created.data.status,
      submittedAt: created.data.submittedAt,
      slaDueAt: created.data.slaDueAt,
      resolvedAt: created.data.resolvedAt,
      withinSla: created.data.withinSla,
      outcome: null,
    },
    { type: "resolve", clock: { source: "server", at: now } },
  );
  assert.equal(illegal.ok, false);
  if (!illegal.ok) {
    assert.equal(illegal.code, "policy_unconfigured");
  }
  assert.equal("decide" in harness.moderation, false);
  const stored = await harness.adapters.appeals.findByPlayerDecision(player.playerId, "decision-1");
  assert.equal(stored?.status, "submitted");
  assert.equal(stored?.outcome, null);
  assert.equal(stored?.explanation, "owner-appeal-text");
  const repeated = await harness.adapters.appeals.findForPlayer(player.playerId, created.data.id);
  assert.equal(repeated?.explanation, "owner-appeal-text");
  const audits = await harness.adapters.audit.list();
  assert.equal(
    audits.some((record) => JSON.stringify(record).includes("owner-appeal-text")),
    false,
  );
});

test("memory report and appeal commits keep one record under contention", async () => {
  const harness = createHarness();
  const player = await register(harness, "subject-1", "register-race-1");
  await harness.adapters.reports.save(decidedReport(player.playerId, "decision-race", "actioned"));
  const identity = { subject: "subject-1", emailVerified: true };
  const [first, second] = await Promise.all([
    harness.moderation.submitReport({
      identity,
      idempotencyKey: "report-race-1",
      untrusted: reportBody("report-race-1"),
    }),
    harness.moderation.submitReport({
      identity,
      idempotencyKey: "report-race-1",
      untrusted: reportBody("report-race-1"),
    }),
  ]);
  assert.equal(first.ok && second.ok && first.data.id === second.data.id, true);
  const reports = await harness.adapters.reports.listForPlayer(player.playerId);
  assert.equal(reports.items.filter((report) => report.status === "submitted").length, 1);
  const [won, lost] = await Promise.all([
    harness.moderation.submitAppeal({
      identity,
      idempotencyKey: "appeal-race-1",
      untrusted: appealBody("appeal-race-1", "decision-race"),
    }),
    harness.moderation.submitAppeal({
      identity,
      idempotencyKey: "appeal-race-2",
      untrusted: appealBody("appeal-race-2", "decision-race"),
    }),
  ]);
  const results = [won, lost];
  assert.equal(results.filter((result) => result.ok).length, 1);
  assert.equal(
    results.some((result) => !result.ok && result.code === "appeal_exists"),
    true,
  );
  const appeals = await harness.adapters.appeals.listForPlayer(player.playerId);
  assert.equal(appeals.items.length, 1);
  await assert.rejects(
    () =>
      harness.adapters.reports.commitNew({
        report: decidedReport(player.playerId, reports.items[0]?.id ?? "rpt-1", "submitted"),
        idempotency: {
          key: "report-commit-dup",
          operation: "report",
          requestHash: "hash-a",
          responseRef: reports.items[0]?.id ?? "rpt-1",
        },
        audit: null,
      }),
    (error: unknown) =>
      error instanceof PersistenceConflictError && error.persistenceCode === "conditional_failed",
  );
  await assert.rejects(
    () =>
      harness.adapters.appeals.commitNew({
        appeal: {
          id: "apl-extra",
          playerId: player.playerId,
          decisionId: "decision-race",
          status: "submitted",
          submittedAt: now,
          slaDueAt: due,
          explanation: "Please review this decision.",
          resolvedAt: null,
          withinSla: null,
          outcome: null,
        },
        idempotency: {
          key: "appeal-commit-dup",
          operation: "appeal",
          requestHash: "hash-b",
          responseRef: "apl-extra",
        },
        audit: null,
      }),
    (error: unknown) =>
      error instanceof PersistenceConflictError && error.persistenceCode === "conditional_failed",
  );
});

function createHarness() {
  const adapters = createMemoryAdapters();
  const clock = { nowIso: () => now };
  let sequence = 0;
  const ids = {
    next(prefix: string) {
      sequence += 1;
      return `${prefix}-${String(sequence)}`;
    },
  };
  const identity = createPlayerIdentityService({
    players: adapters.players,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
  });
  const moderation = createPlayerModerationService({
    players: adapters.players,
    reports: adapters.reports,
    appeals: adapters.appeals,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
  });
  return { adapters, identity, moderation };
}

async function register(
  harness: ReturnType<typeof createHarness>,
  subject: string,
  idempotencyKey: string,
) {
  const request = {
    displayName: "Ananya",
    ageCategory: "18+" as const,
    countryCode: "IN",
    guestSessionId: null,
    idempotencyKey,
  };
  const created = await harness.identity.register({
    identity: { subject, emailVerified: true },
    request,
    idempotencyKey,
    untrusted: request,
  });
  assert.equal(created.ok, true);
  if (!created.ok) {
    throw new Error("player was not registered");
  }
  return created.data;
}

function reportBody(idempotencyKey: string, extra: Record<string, unknown> = {}) {
  return {
    target: "profile",
    reason: "spam",
    explanation: "This profile repeats a promo link.",
    idempotencyKey,
    attachments: [],
    ...extra,
  };
}

function appealBody(
  idempotencyKey: string,
  decisionId: string,
  extra: Record<string, unknown> = {},
) {
  return {
    decisionId,
    explanation: "Please review this decision.",
    idempotencyKey,
    attachments: [],
    ...extra,
  };
}

function decidedReport(playerId: string, id: string, status: PlayerReport["status"]): PlayerReport {
  return {
    id,
    playerId,
    target: "profile",
    reason: "harassment",
    explanation: "The review already recorded a decision.",
    attachments: [],
    status,
    submittedAt: "2026-05-01T00:00:00.000Z",
    moderatedBy: null,
  };
}

const visibleReportKeys = [
  "attachments",
  "explanation",
  "id",
  "playerId",
  "reason",
  "status",
  "submittedAt",
  "target",
];

const visibleAppealKeys = [
  "decisionId",
  "explanation",
  "id",
  "outcome",
  "playerId",
  "resolvedAt",
  "slaDueAt",
  "status",
  "submittedAt",
  "withinSla",
];

function reportKeys(report: object): string[] {
  return Object.keys(report).sort();
}

function appealKeys(appeal: StoredAppeal): string[] {
  return Object.keys(appeal).sort();
}
