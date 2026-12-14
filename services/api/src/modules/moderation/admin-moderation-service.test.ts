import assert from "node:assert/strict";
import test from "node:test";
import type { PlayerReport } from "@brainarena/shared-types";
import { createMemoryAdapters } from "../../adapters/memory.js";
import { PersistenceConflictError } from "../persistence-error.js";
import { createPlayerIdentityService } from "../identity/player-identity-service.js";
import { createAdminModerationService, resolveAdminRole } from "./admin-moderation-service.js";
import { createPlayerModerationService } from "./player-moderation-service.js";

const now = "2026-06-01T00:00:00.000Z";
const due = "2026-06-04T00:00:00.000Z";
const reportText = "queue-report-text";
const appealText = "appeal-decision-text";

test("administrators moderate reports and decide appeals without judging their own action", async () => {
  const missing = resolveAdminRole([]);
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.code, "forbidden");
  }
  const conflicting = resolveAdminRole(["operations_manager", "super_admin"]);
  assert.equal(conflicting.ok, false);
  if (!conflicting.ok) {
    assert.equal(conflicting.message, "The administrative role is ambiguous.");
  }
  const unsupported = resolveAdminRole(["administrator"]);
  assert.equal(unsupported.ok, false);
  const operations = resolveAdminRole(["players", "operations_manager"]);
  assert.equal(operations.ok && operations.data, "operations_manager");

  const harness = createHarness();
  const player = await register(harness, "subject-1");
  const identity = { subject: "subject-1", emailVerified: true };
  const viewer = { subject: "content-1", role: "content_manager" as const };
  const reviewer = { subject: "review-1", role: "reviewer" as const };
  const starter = { subject: "ops-starter", role: "operations_manager" as const };
  const decider = { subject: "ops-decider", role: "operations_manager" as const };
  const chief = { subject: "super-1", role: "super_admin" as const };

  const first = await harness.players.submitReport({
    identity,
    idempotencyKey: "admin-report-1",
    untrusted: reportBody("admin-report-1"),
  });
  const second = await harness.players.submitReport({
    identity,
    idempotencyKey: "admin-report-2",
    untrusted: reportBody("admin-report-2"),
  });
  assert.equal(first.ok && second.ok, true);
  if (!first.ok || !second.ok) {
    throw new Error("reports were not filed");
  }
  const claimed = await harness.admin.reviewReport({
    actor: starter,
    recordId: first.data.id,
    untrusted: { role: "super_admin" },
  });
  assert.equal(claimed.ok, false);
  if (!claimed.ok) {
    assert.equal(claimed.code, "client_identity_rejected");
  }
  const clock = await harness.admin.actOnReport({
    actor: decider,
    recordId: first.data.id,
    untrusted: { resolvedAt: now },
  });
  assert.equal(clock.ok, false);
  if (!clock.ok) {
    assert.equal(clock.code, "client_clock_rejected");
  }
  const extra = await harness.admin.dismissReport({
    actor: decider,
    recordId: first.data.id,
    untrusted: { note: "internal" },
  });
  assert.equal(extra.ok, false);
  if (!extra.ok) {
    assert.equal(extra.code, "validation_error");
  }

  const page = await harness.admin.listReports(viewer, { limit: 1 });
  assert.equal(page.ok, true);
  if (!page.ok) {
    throw new Error("queue was not listed");
  }
  assert.equal(page.data.items.length, 1);
  assert.equal(page.data.items[0]?.explanation, reportText);
  assert.equal(page.data.items[0]?.moderatedBy, null);
  assert.equal(page.data.viewer.subject, viewer.subject);
  assert.equal(page.data.viewer.role, "content_manager");
  assert.ok(page.data.nextCursor !== null);
  const rest = await harness.admin.listReports(viewer, { limit: 1, cursor: page.data.nextCursor });
  assert.equal(rest.ok && rest.data.items[0]?.id, second.data.id);
  const opened = await harness.admin.getReport(reviewer, first.data.id);
  assert.equal(opened.ok && opened.data.status, "submitted");
  const blockedAct = await harness.admin.actOnReport({
    actor: viewer,
    recordId: first.data.id,
    untrusted: {},
  });
  assert.equal(blockedAct.ok, false);
  if (!blockedAct.ok) {
    assert.equal(blockedAct.code, "forbidden");
  }
  const blockedDismiss = await harness.admin.dismissReport({
    actor: reviewer,
    recordId: second.data.id,
    untrusted: {},
  });
  assert.equal(blockedDismiss.ok, false);

  const early = await harness.admin.actOnReport({
    actor: decider,
    recordId: first.data.id,
    untrusted: {},
  });
  assert.equal(early.ok, false);
  if (!early.ok) {
    assert.equal(early.code, "invalid_transition");
  }
  const reviewed = await harness.admin.reviewReport({
    actor: starter,
    recordId: first.data.id,
    untrusted: {},
  });
  assert.equal(reviewed.ok && reviewed.data.status, "under_review");
  assert.equal(reviewed.ok && reviewed.data.moderatedBy, starter.subject);
  const actioned = await harness.admin.actOnReport({
    actor: decider,
    recordId: first.data.id,
    untrusted: {},
  });
  assert.equal(actioned.ok && actioned.data.status, "actioned");
  assert.equal(actioned.ok && actioned.data.moderatedBy, decider.subject);
  const repeated = await harness.admin.actOnReport({
    actor: chief,
    recordId: first.data.id,
    untrusted: {},
  });
  assert.equal(repeated.ok, false);
  if (!repeated.ok) {
    assert.equal(repeated.code, "invalid_transition");
  }
  const secondReview = await harness.admin.reviewReport({
    actor: starter,
    recordId: second.data.id,
    untrusted: {},
  });
  assert.equal(secondReview.ok, true);
  const dismissed = await harness.admin.dismissReport({
    actor: starter,
    recordId: second.data.id,
    untrusted: {},
  });
  assert.equal(dismissed.ok && dismissed.data.status, "dismissed");
  assert.equal(dismissed.ok && dismissed.data.moderatedBy, starter.subject);

  const visible = await harness.players.getReport(identity, first.data.id);
  assert.equal(visible.ok && visible.data.status, "actioned");
  if (visible.ok) {
    assert.equal(Object.hasOwn(visible.data, "moderatedBy"), false);
  }
  const appeal = await harness.players.submitAppeal({
    identity,
    idempotencyKey: "admin-appeal-1",
    untrusted: appealBody("admin-appeal-1", first.data.id),
  });
  assert.equal(appeal.ok && appeal.data.slaDueAt, due);
  if (!appeal.ok) {
    throw new Error("appeal was not filed");
  }
  const appealQueue = await harness.admin.listAppeals(viewer, {});
  assert.equal(appealQueue.ok && appealQueue.data.items[0]?.explanation, appealText);
  assert.equal(appealQueue.ok && appealQueue.data.viewer.subject, viewer.subject);
  assert.equal(appealQueue.ok && appealQueue.data.viewer.role, "content_manager");
  const forgedOutcome = await harness.admin.resolveAppeal({
    actor: starter,
    recordId: appeal.data.id,
    untrusted: { outcome: "upheld" },
  });
  assert.equal(forgedOutcome.ok, false);
  if (!forgedOutcome.ok) {
    assert.equal(forgedOutcome.code, "client_identity_rejected");
  }
  const forgedClock = await harness.admin.resolveAppeal({
    actor: starter,
    recordId: appeal.data.id,
    untrusted: { resolvedAt: now },
  });
  assert.equal(forgedClock.ok, false);
  if (!forgedClock.ok) {
    assert.equal(forgedClock.code, "client_clock_rejected");
  }
  const forgedRole = await harness.admin.resolveAppeal({
    actor: starter,
    recordId: appeal.data.id,
    untrusted: { role: "super_admin" },
  });
  assert.equal(forgedRole.ok, false);
  if (!forgedRole.ok) {
    assert.equal(forgedRole.code, "client_identity_rejected");
  }
  const untouched = await harness.admin.getAppeal(viewer, appeal.data.id);
  assert.equal(untouched.ok && untouched.data.status, "submitted");
  assert.equal(untouched.ok && untouched.data.outcome, null);
  assert.equal(untouched.ok && untouched.data.resolvedAt, null);
  const ownReview = await harness.admin.reviewAppeal({
    actor: decider,
    recordId: appeal.data.id,
    untrusted: {},
  });
  assert.equal(ownReview.ok, false);
  if (!ownReview.ok) {
    assert.equal(ownReview.code, "forbidden");
    assert.match(ownReview.message, /own moderation action/);
  }
  const viewerDecision = await harness.admin.resolveAppeal({
    actor: viewer,
    recordId: appeal.data.id,
    untrusted: {},
  });
  assert.equal(viewerDecision.ok, false);
  if (!viewerDecision.ok) {
    assert.equal(viewerDecision.code, "forbidden");
  }
  const ownChief = await harness.admin.resolveAppeal({
    actor: { subject: decider.subject, role: "super_admin" },
    recordId: appeal.data.id,
    untrusted: {},
  });
  assert.equal(ownChief.ok, false);
  const started = await harness.admin.reviewAppeal({
    actor: starter,
    recordId: appeal.data.id,
    untrusted: {},
  });
  assert.equal(started.ok && started.data.status, "under_review");
  assert.equal(started.ok && started.data.outcome, null);
  const resolved = await harness.admin.resolveAppeal({
    actor: chief,
    recordId: appeal.data.id,
    untrusted: {},
  });
  assert.equal(resolved.ok, false);
  if (!resolved.ok) {
    assert.equal(resolved.code, "policy_unconfigured");
  }
  const held = await harness.admin.getAppeal(chief, appeal.data.id);
  assert.equal(held.ok && held.data.status, "under_review");
  assert.equal(held.ok && held.data.outcome, null);
  assert.equal(held.ok && held.data.resolvedAt, null);
  assert.equal(held.ok && held.data.explanation, appealText);
  const playerView = await harness.players.getAppeal(identity, appeal.data.id);
  assert.equal(playerView.ok && playerView.data.status, "under_review");
  assert.equal(playerView.ok && playerView.data.outcome, null);
  if (playerView.ok) {
    assert.equal(Object.hasOwn(playerView.data, "moderatedBy"), false);
  }

  const unknown: PlayerReport = {
    id: "decision-unknown",
    playerId: player.playerId,
    target: "profile",
    reason: "spam",
    explanation: reportText,
    attachments: [],
    status: "actioned",
    submittedAt: now,
    moderatedBy: null,
  };
  await harness.adapters.reports.save(unknown);
  const unknownAppeal = await harness.players.submitAppeal({
    identity,
    idempotencyKey: "admin-appeal-2",
    untrusted: appealBody("admin-appeal-2", unknown.id),
  });
  assert.equal(unknownAppeal.ok, true);
  if (!unknownAppeal.ok) {
    throw new Error("unknown-actor appeal was not filed");
  }
  const appealPage = await harness.admin.listAppeals(viewer, { limit: 1 });
  assert.equal(appealPage.ok && appealPage.data.items.length, 1);
  if (!appealPage.ok || appealPage.data.nextCursor === null) {
    throw new Error("appeal page was not listed");
  }
  const appealRest = await harness.admin.listAppeals(viewer, {
    limit: 1,
    cursor: appealPage.data.nextCursor,
  });
  assert.equal(appealRest.ok && appealRest.data.items.length, 1);
  const unknownDecision = await harness.admin.resolveAppeal({
    actor: chief,
    recordId: unknownAppeal.data.id,
    untrusted: {},
  });
  assert.equal(unknownDecision.ok, false);
  if (!unknownDecision.ok) {
    assert.equal(unknownDecision.code, "forbidden");
    assert.match(unknownDecision.message, /unknown/);
  }

  const audits = await harness.adapters.audit.list();
  const serialized = JSON.stringify(audits);
  assert.equal(serialized.includes(reportText), false);
  assert.equal(serialized.includes(appealText), false);
  assert.equal(
    audits.some((record) => record.action === "admin_report_actioned"),
    true,
  );
  assert.equal(
    audits.some((record) => record.action === "admin_appeal_resolved"),
    false,
  );
  assert.equal(
    audits.some((record) => record.action === "admin_appeal_reviewed"),
    true,
  );

  await assert.rejects(
    () =>
      harness.adapters.reports.commitTransition({
        previousStatus: "submitted",
        report: { ...unknown, status: "under_review", moderatedBy: chief.subject },
        audit: {
          action: "admin_report_reviewed",
          actorId: chief.subject,
          at: now,
          clockSource: "server",
        },
      }),
    (error: unknown) =>
      error instanceof PersistenceConflictError && error.persistenceCode === "revision_conflict",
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
  const players = createPlayerModerationService({
    players: adapters.players,
    reports: adapters.reports,
    appeals: adapters.appeals,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
  });
  const admin = createAdminModerationService({
    reports: adapters.reports,
    appeals: adapters.appeals,
    clock,
  });
  return { adapters, identity, players, admin };
}

async function register(harness: ReturnType<typeof createHarness>, subject: string) {
  const request = {
    displayName: "Ananya",
    ageCategory: "18+" as const,
    countryCode: "IN",
    guestSessionId: null,
    idempotencyKey: `register-${subject}`,
  };
  const created = await harness.identity.register({
    identity: { subject, emailVerified: true },
    request,
    idempotencyKey: request.idempotencyKey,
    untrusted: request,
  });
  assert.equal(created.ok, true);
  if (!created.ok) {
    throw new Error("player was not registered");
  }
  return created.data;
}

function reportBody(idempotencyKey: string) {
  return {
    target: "profile",
    reason: "spam",
    explanation: reportText,
    idempotencyKey,
    attachments: [],
  };
}

function appealBody(idempotencyKey: string, decisionId: string) {
  return {
    decisionId,
    explanation: appealText,
    idempotencyKey,
    attachments: [],
  };
}
