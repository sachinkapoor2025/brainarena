import {
  adminRoles,
  type AdminRole,
  type PlayerReport,
  type StoredAppeal,
} from "@brainarena/shared-types";
import { adminRoleFromVerifiedGroups } from "../../auth/admin-groups.js";
import { authorizeAdmin } from "../admin-access/permissions.js";
import { recordAudit } from "../audit/record.js";
import type { Clock } from "../clock.js";
import { PersistenceConflictError, PersistenceRejectedError } from "../persistence-error.js";
import type {
  AppealRepository,
  PageRequest,
  PageResult,
  ReportRepository,
} from "../repositories.js";
import { serviceError, type ServiceResult } from "../result.js";
import { transitionAppeal, transitionReport } from "./appeal.js";

export interface AdminActor {
  readonly subject: string;
  readonly role: AdminRole;
}

export interface AdminModerationServiceDeps {
  readonly reports: ReportRepository;
  readonly appeals: AppealRepository;
  readonly clock: Clock;
}

const identityFields = [
  "role",
  "playerId",
  "groups",
  "moderatedBy",
  "status",
  "outcome",
  "id",
  "subject",
  "sub",
] as const;

const clockFields = [
  "submittedAt",
  "slaDueAt",
  "resolvedAt",
  "withinSla",
  "deadline",
  "timestamp",
  "createdAt",
] as const;

export function resolveAdminRole(groups: readonly string[]): ServiceResult<AdminRole> {
  const matches = adminRoles.filter((role) => groups.includes(role));
  if (matches.length === 0) {
    return serviceError("forbidden", "This account is not an administrator.");
  }
  if (matches.length > 1) {
    return serviceError("forbidden", "The administrative role is ambiguous.");
  }
  const role = matches[0];
  if (role === undefined) {
    return serviceError("forbidden", "This account is not an administrator.");
  }
  const confirmed = adminRoleFromVerifiedGroups({
    groups,
    source: "verified_access_token",
  });
  if (confirmed !== role) {
    return serviceError("forbidden", "This account is not an administrator.");
  }
  return { ok: true, data: role };
}

export function createAdminModerationService(deps: AdminModerationServiceDeps) {
  return {
    listReports(actor: AdminActor, page: PageRequest): Promise<ServiceResult<ReportQueue>> {
      return listReports(deps, actor, page);
    },
    getReport(actor: AdminActor, reportId: string): Promise<ServiceResult<PlayerReport>> {
      return getReport(deps, actor, reportId);
    },
    reviewReport(input: AdminDecisionInput): Promise<ServiceResult<PlayerReport>> {
      return moveReport(deps, input, "review", "admin_report_reviewed");
    },
    actOnReport(input: AdminDecisionInput): Promise<ServiceResult<PlayerReport>> {
      return moveReport(deps, input, "act", "admin_report_actioned");
    },
    dismissReport(input: AdminDecisionInput): Promise<ServiceResult<PlayerReport>> {
      return moveReport(deps, input, "dismiss", "admin_report_dismissed");
    },
    listAppeals(actor: AdminActor, page: PageRequest): Promise<ServiceResult<AppealQueue>> {
      return listAppeals(deps, actor, page);
    },
    getAppeal(actor: AdminActor, appealId: string): Promise<ServiceResult<StoredAppeal>> {
      return getAppeal(deps, actor, appealId);
    },
    reviewAppeal(input: AdminDecisionInput): Promise<ServiceResult<StoredAppeal>> {
      return moveAppeal(deps, input, "start_review", "admin_appeal_reviewed");
    },
    resolveAppeal(input: AdminDecisionInput): Promise<ServiceResult<StoredAppeal>> {
      return moveAppeal(deps, input, "resolve", "admin_appeal_resolved");
    },
  };
}

export interface ReportQueue extends PageResult<PlayerReport> {
  readonly viewer: AdminActor;
}

export interface AppealQueue extends PageResult<StoredAppeal> {
  readonly viewer: AdminActor;
}

export type AdminModerationService = ReturnType<typeof createAdminModerationService>;

interface AdminDecisionInput {
  readonly actor: AdminActor;
  readonly recordId: string;
  readonly untrusted: unknown;
}

async function listReports(
  deps: AdminModerationServiceDeps,
  actor: AdminActor,
  page: PageRequest,
): Promise<ServiceResult<ReportQueue>> {
  const allowed = viewQueue(actor);
  if (!allowed.ok) {
    return allowed;
  }
  try {
    const listed = await deps.reports.listQueue(page);
    return {
      ok: true,
      data: { ...listed, viewer: { subject: actor.subject, role: actor.role } },
    };
  } catch (error) {
    if (error instanceof PersistenceRejectedError) {
      return serviceError("validation_error", "The request is not valid.");
    }
    throw error;
  }
}

async function getReport(
  deps: AdminModerationServiceDeps,
  actor: AdminActor,
  reportId: string,
): Promise<ServiceResult<PlayerReport>> {
  const allowed = viewQueue(actor);
  if (!allowed.ok) {
    return allowed;
  }
  if (!recordId(reportId)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const report = await deps.reports.findById(reportId);
  if (report === null) {
    return serviceError("not_found", "The report is unknown.");
  }
  return { ok: true, data: report };
}

async function moveReport(
  deps: AdminModerationServiceDeps,
  input: AdminDecisionInput,
  event: "review" | "act" | "dismiss",
  action: string,
): Promise<ServiceResult<PlayerReport>> {
  const body = rejectDecisionBody(input.untrusted);
  if (!body.ok) {
    return body;
  }
  const allowed = authorizeAdmin({
    actorId: input.actor.subject,
    role: input.actor.role,
    roleSource: "server",
    capability: "moderate",
  });
  if (!allowed.allowed) {
    return serviceError("forbidden", "This role cannot record a moderation decision.");
  }
  if (!recordId(input.recordId)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const report = await deps.reports.findById(input.recordId);
  if (report === null) {
    return serviceError("not_found", "The report is unknown.");
  }
  const moved = transitionReport(report.status, event);
  if (!moved.ok) {
    return serviceError(moved.code, "That report cannot take this moderation step.");
  }
  const at = deps.clock.nowIso();
  const recorded = recordAudit({
    action,
    actorId: input.actor.subject,
    clock: { source: "server", at },
  });
  if (!recorded.ok) {
    return serviceError(recorded.code, "The server clock is not valid.");
  }
  const next: PlayerReport = {
    ...report,
    status: moved.status,
    moderatedBy: input.actor.subject,
  };
  try {
    await deps.reports.commitTransition({
      previousStatus: report.status,
      report: next,
      audit: recorded.record,
    });
  } catch (error) {
    if (error instanceof PersistenceConflictError) {
      return serviceError("conflict", "The report changed before this decision was recorded.");
    }
    throw error;
  }
  return { ok: true, data: next };
}

async function listAppeals(
  deps: AdminModerationServiceDeps,
  actor: AdminActor,
  page: PageRequest,
): Promise<ServiceResult<AppealQueue>> {
  const allowed = viewQueue(actor);
  if (!allowed.ok) {
    return allowed;
  }
  try {
    const listed = await deps.appeals.listQueue(page);
    return {
      ok: true,
      data: { ...listed, viewer: { subject: actor.subject, role: actor.role } },
    };
  } catch (error) {
    if (error instanceof PersistenceRejectedError) {
      return serviceError("validation_error", "The request is not valid.");
    }
    throw error;
  }
}

async function getAppeal(
  deps: AdminModerationServiceDeps,
  actor: AdminActor,
  appealId: string,
): Promise<ServiceResult<StoredAppeal>> {
  const allowed = viewQueue(actor);
  if (!allowed.ok) {
    return allowed;
  }
  if (!recordId(appealId)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const appeal = await deps.appeals.findQueued(appealId);
  if (appeal === null) {
    return serviceError("not_found", "The appeal is unknown.");
  }
  return { ok: true, data: appeal };
}

async function moveAppeal(
  deps: AdminModerationServiceDeps,
  input: AdminDecisionInput,
  event: "start_review" | "resolve",
  action: string,
): Promise<ServiceResult<StoredAppeal>> {
  const body = rejectDecisionBody(input.untrusted);
  if (!body.ok) {
    return body;
  }
  if (!recordId(input.recordId)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const appeal = await deps.appeals.findQueued(input.recordId);
  if (appeal === null) {
    return serviceError("not_found", "The appeal is unknown.");
  }
  const decision = await deps.reports.findById(appeal.decisionId);
  if (decision === null || decision.playerId !== appeal.playerId) {
    return serviceError("not_found", "The decision is unknown.");
  }
  if (decision.moderatedBy === null) {
    return serviceError("forbidden", "The original moderation actor is unknown.");
  }
  if (input.actor.subject === decision.moderatedBy) {
    return serviceError(
      "forbidden",
      "An administrator cannot decide an appeal of their own moderation action.",
    );
  }
  const allowed = authorizeAdmin({
    actorId: input.actor.subject,
    role: input.actor.role,
    roleSource: "server",
    capability: "decide_appeal",
    appealOriginActorId: decision.moderatedBy,
  });
  if (!allowed.allowed) {
    return serviceError("forbidden", "This role cannot decide an appeal.");
  }
  const at = deps.clock.nowIso();
  const moved = transitionAppeal(
    {
      status: appeal.status,
      submittedAt: appeal.submittedAt,
      slaDueAt: appeal.slaDueAt,
      resolvedAt: appeal.resolvedAt,
      withinSla: appeal.withinSla,
      outcome: null,
    },
    { type: event, clock: { source: "server", at } },
  );
  if (!moved.ok) {
    if (moved.code === "policy_unconfigured") {
      return serviceError("policy_unconfigured", "Appeal decision outcomes are not defined.");
    }
    return serviceError(moved.code, "That appeal cannot take this moderation step.");
  }
  const recorded = recordAudit({
    action,
    actorId: input.actor.subject,
    clock: { source: "server", at },
  });
  if (!recorded.ok) {
    return serviceError(recorded.code, "The server clock is not valid.");
  }
  const next: StoredAppeal = {
    ...appeal,
    status: moved.state.status,
    submittedAt: moved.state.submittedAt,
    slaDueAt: moved.state.slaDueAt,
    resolvedAt: moved.state.resolvedAt,
    withinSla: moved.state.withinSla,
    outcome: null,
  };
  try {
    await deps.appeals.commitTransition({
      previousStatus: appeal.status,
      appeal: next,
      audit: recorded.record,
    });
  } catch (error) {
    if (error instanceof PersistenceConflictError) {
      return serviceError("conflict", "The appeal changed before this decision was recorded.");
    }
    throw error;
  }
  return { ok: true, data: next };
}

function viewQueue(actor: AdminActor): ServiceResult<true> {
  const allowed = authorizeAdmin({
    actorId: actor.subject,
    role: actor.role,
    roleSource: "server",
    capability: "view_moderation",
  });
  if (!allowed.allowed) {
    return serviceError("forbidden", "This role cannot view the moderation queue.");
  }
  return { ok: true, data: true };
}

function rejectDecisionBody(value: unknown): ServiceResult<true> {
  if (!isRecord(value)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  if (identityFields.some((field) => field in value)) {
    return serviceError(
      "client_identity_rejected",
      "The server records the administrator and the decision.",
    );
  }
  if (clockFields.some((field) => field in value)) {
    return serviceError("client_clock_rejected", "The server sets moderation time.");
  }
  if (Object.keys(value).length > 0) {
    return serviceError("validation_error", "The request is not valid.");
  }
  return { ok: true, data: true };
}

function recordId(value: string): boolean {
  return /^[A-Za-z0-9_-]{1,80}$/.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
