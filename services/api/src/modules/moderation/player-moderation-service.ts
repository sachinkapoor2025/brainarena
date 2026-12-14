import type {
  PlayerReport,
  ReportAttachment,
  ReportStatus,
  StoredAppeal,
} from "@brainarena/shared-types";
import { appealCreateSchema, reportCreateSchema } from "@brainarena/shared-validation";
import { recordAudit } from "../audit/record.js";
import { requestHash } from "../clock.js";
import type { Clock, IdSource } from "../clock.js";
import { claimIdempotency } from "../idempotency-gate.js";
import type { VerifiedPlayerIdentity } from "../identity/player-identity-service.js";
import { isPersistenceConflict, PersistenceRejectedError } from "../persistence-error.js";
import type {
  AppealRepository,
  AuditRepository,
  IdempotencyRepository,
  PageRequest,
  PageResult,
  PlayerRepository,
  ReportRepository,
} from "../repositories.js";
import { serviceError } from "../result.js";
import type { ServiceResult } from "../result.js";
import { newAppeal, transitionAppeal } from "./appeal.js";

export interface PlayerModerationServiceDeps {
  readonly players: PlayerRepository;
  readonly reports: ReportRepository;
  readonly appeals: AppealRepository;
  readonly idempotency: IdempotencyRepository;
  readonly audit: AuditRepository;
  readonly clock: Clock;
  readonly ids: IdSource;
}

const recordIdPattern = /^[A-Za-z0-9_.:@+-]{1,128}$/;

const identityFields = [
  "role",
  "playerId",
  "reporterId",
  "guestId",
  "id",
  "sub",
  "subject",
  "email",
  "emailVerified",
  "groups",
  "cognito",
  "username",
  "token",
  "status",
  "outcome",
  "kind",
  "provider",
] as const;

const clockFields = [
  "submittedAt",
  "slaDueAt",
  "resolvedAt",
  "createdAt",
  "updatedAt",
  "deadline",
  "timestamp",
  "withinSla",
  "graceEndsAt",
  "deletedAt",
] as const;

const reportFields = ["target", "reason", "explanation", "idempotencyKey", "attachments"] as const;
const appealFields = ["decisionId", "explanation", "idempotencyKey", "attachments"] as const;

const decidedReportStatuses = new Set<ReportStatus>(["actioned", "dismissed"]);

type PlayerVisibleReport = Omit<PlayerReport, "moderatedBy">;

export function createPlayerModerationService(deps: PlayerModerationServiceDeps) {
  return {
    submitReport(input: {
      readonly identity: VerifiedPlayerIdentity;
      readonly idempotencyKey: string;
      readonly untrusted: Readonly<Record<string, unknown>>;
    }): Promise<ServiceResult<PlayerVisibleReport>> {
      return submitReport(deps, input);
    },
    listReports(
      identity: VerifiedPlayerIdentity,
      page: PageRequest,
    ): Promise<ServiceResult<PageResult<PlayerVisibleReport>>> {
      return listReports(deps, identity, page);
    },
    getReport(
      identity: VerifiedPlayerIdentity,
      reportId: string,
    ): Promise<ServiceResult<PlayerVisibleReport>> {
      return getReport(deps, identity, reportId);
    },
    submitAppeal(input: {
      readonly identity: VerifiedPlayerIdentity;
      readonly idempotencyKey: string;
      readonly untrusted: Readonly<Record<string, unknown>>;
    }): Promise<ServiceResult<StoredAppeal>> {
      return submitAppeal(deps, input);
    },
    listAppeals(
      identity: VerifiedPlayerIdentity,
      page: PageRequest,
    ): Promise<ServiceResult<PageResult<StoredAppeal>>> {
      return listAppeals(deps, identity, page);
    },
    getAppeal(
      identity: VerifiedPlayerIdentity,
      appealId: string,
    ): Promise<ServiceResult<StoredAppeal>> {
      return getAppeal(deps, identity, appealId);
    },
  };
}

export type PlayerModerationService = ReturnType<typeof createPlayerModerationService>;

async function submitReport(
  deps: PlayerModerationServiceDeps,
  input: {
    readonly identity: VerifiedPlayerIdentity;
    readonly idempotencyKey: string;
    readonly untrusted: Readonly<Record<string, unknown>>;
  },
): Promise<ServiceResult<PlayerVisibleReport>> {
  const rejected = rejectFields(input.untrusted, reportFields);
  if (rejected !== null) {
    return rejected;
  }
  const parsed = reportCreateSchema.safeParse(input.untrusted);
  if (!parsed.success || parsed.data.idempotencyKey !== input.idempotencyKey) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const player = await mutablePlayer(deps, input.identity);
  if (!player.ok) {
    return player;
  }
  const hash = requestHash("report", {
    playerId: player.data.playerId,
    target: parsed.data.target,
    reason: parsed.data.reason,
    explanation: parsed.data.explanation,
    attachments: parsed.data.attachments,
  });
  const gate = await claimIdempotency(deps.idempotency, input.idempotencyKey, "report", hash);
  if (gate.kind === "error") {
    return gate.error;
  }
  if (gate.kind === "replay") {
    return replayReport(deps, player.data.playerId, gate.record.responseRef);
  }
  const at = deps.clock.nowIso();
  if (Number.isNaN(Date.parse(at))) {
    return serviceError("validation_error", "The server clock is not valid.");
  }
  const report: PlayerReport = {
    id: deps.ids.next("rpt"),
    playerId: player.data.playerId,
    target: parsed.data.target,
    reason: parsed.data.reason,
    explanation: parsed.data.explanation,
    attachments: attachmentView(parsed.data.attachments),
    status: "submitted",
    submittedAt: new Date(Date.parse(at)).toISOString(),
    moderatedBy: null,
  };
  const recorded = recordAudit({
    action: "player_report_submitted",
    actorId: player.data.playerId,
    clock: { source: "server", at },
  });
  if (!recorded.ok) {
    return serviceError(recorded.code, "The server clock is not valid.");
  }
  try {
    await deps.reports.commitNew({
      report,
      idempotency: {
        key: input.idempotencyKey,
        operation: "report",
        requestHash: hash,
        responseRef: report.id,
      },
      audit: recorded.record,
    });
  } catch (error) {
    if (!isPersistenceConflict(error)) {
      throw error;
    }
    const stored = await deps.idempotency.find(input.idempotencyKey);
    if (stored !== null && stored.operation === "report" && stored.requestHash === hash) {
      return replayReport(deps, player.data.playerId, stored.responseRef);
    }
    return serviceError("conflict", "The idempotency key was reused with a different request.");
  }
  return { ok: true, data: playerReportView(report) };
}

async function listReports(
  deps: PlayerModerationServiceDeps,
  identity: VerifiedPlayerIdentity,
  page: PageRequest,
): Promise<ServiceResult<PageResult<PlayerVisibleReport>>> {
  const player = await readablePlayer(deps, identity);
  if (!player.ok) {
    return player;
  }
  try {
    const listed = await deps.reports.listForPlayer(player.data.playerId, page);
    return {
      ok: true,
      data: {
        items: listed.items.map((report) => playerReportView(report)),
        nextCursor: listed.nextCursor,
      },
    };
  } catch (error) {
    if (error instanceof PersistenceRejectedError) {
      return serviceError("validation_error", "The request is not valid.");
    }
    throw error;
  }
}

async function getReport(
  deps: PlayerModerationServiceDeps,
  identity: VerifiedPlayerIdentity,
  reportId: string,
): Promise<ServiceResult<PlayerVisibleReport>> {
  if (!recordIdPattern.test(reportId)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const player = await readablePlayer(deps, identity);
  if (!player.ok) {
    return player;
  }
  const report = await deps.reports.findById(reportId);
  if (report === null || report.playerId !== player.data.playerId) {
    return serviceError("not_found", "The report is unknown.");
  }
  return { ok: true, data: playerReportView(report) };
}

async function submitAppeal(
  deps: PlayerModerationServiceDeps,
  input: {
    readonly identity: VerifiedPlayerIdentity;
    readonly idempotencyKey: string;
    readonly untrusted: Readonly<Record<string, unknown>>;
  },
): Promise<ServiceResult<StoredAppeal>> {
  const rejected = rejectFields(input.untrusted, appealFields);
  if (rejected !== null) {
    return rejected;
  }
  const parsed = appealCreateSchema.safeParse(input.untrusted);
  if (!parsed.success || parsed.data.idempotencyKey !== input.idempotencyKey) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const player = await mutablePlayer(deps, input.identity);
  if (!player.ok) {
    return player;
  }
  const hash = requestHash("appeal", {
    playerId: player.data.playerId,
    decisionId: parsed.data.decisionId,
    explanation: parsed.data.explanation,
    attachments: parsed.data.attachments,
  });
  const gate = await claimIdempotency(deps.idempotency, input.idempotencyKey, "appeal", hash);
  if (gate.kind === "error") {
    return gate.error;
  }
  if (gate.kind === "replay") {
    return replayAppeal(deps, player.data.playerId, gate.record.responseRef);
  }
  const decision = await loadDecision(deps, player.data.playerId, parsed.data.decisionId);
  if (!decision.ok) {
    return decision;
  }
  const existing = await deps.appeals.findByPlayerDecision(
    player.data.playerId,
    parsed.data.decisionId,
  );
  if (existing !== null) {
    return serviceError("appeal_exists", "An appeal for that decision already exists.");
  }
  const at = deps.clock.nowIso();
  const transitioned = transitionAppeal(newAppeal(), {
    type: "submit",
    clock: { source: "server", at },
    explanation: parsed.data.explanation,
  });
  if (
    !transitioned.ok ||
    transitioned.state.submittedAt === null ||
    transitioned.state.slaDueAt === null
  ) {
    return serviceError(
      transitioned.ok ? "validation_error" : transitioned.code,
      "That appeal cannot be submitted.",
    );
  }
  const appeal = playerAppealView({
    id: deps.ids.next("apl"),
    playerId: player.data.playerId,
    decisionId: decision.data.id,
    explanation: parsed.data.explanation,
    status: transitioned.state.status,
    submittedAt: transitioned.state.submittedAt,
    slaDueAt: transitioned.state.slaDueAt,
    resolvedAt: transitioned.state.resolvedAt,
    withinSla: transitioned.state.withinSla,
    outcome: null,
  });
  const recorded = recordAudit({
    action: "player_appeal_submitted",
    actorId: player.data.playerId,
    clock: { source: "server", at },
  });
  if (!recorded.ok) {
    return serviceError(recorded.code, "The server clock is not valid.");
  }
  try {
    await deps.appeals.commitNew({
      appeal,
      idempotency: {
        key: input.idempotencyKey,
        operation: "appeal",
        requestHash: hash,
        responseRef: appeal.id,
      },
      audit: recorded.record,
    });
  } catch (error) {
    if (!isPersistenceConflict(error)) {
      throw error;
    }
    const stored = await deps.idempotency.find(input.idempotencyKey);
    if (stored !== null && stored.operation === "appeal" && stored.requestHash === hash) {
      return replayAppeal(deps, player.data.playerId, stored.responseRef);
    }
    const raced = await deps.appeals.findByPlayerDecision(
      player.data.playerId,
      parsed.data.decisionId,
    );
    if (raced !== null) {
      return serviceError("appeal_exists", "An appeal for that decision already exists.");
    }
    return serviceError("conflict", "The idempotency key was reused with a different request.");
  }
  return { ok: true, data: appeal };
}

async function listAppeals(
  deps: PlayerModerationServiceDeps,
  identity: VerifiedPlayerIdentity,
  page: PageRequest,
): Promise<ServiceResult<PageResult<StoredAppeal>>> {
  const player = await readablePlayer(deps, identity);
  if (!player.ok) {
    return player;
  }
  try {
    const listed = await deps.appeals.listForPlayer(player.data.playerId, page);
    return {
      ok: true,
      data: {
        items: listed.items.map((appeal) => playerAppealView(appeal)),
        nextCursor: listed.nextCursor,
      },
    };
  } catch (error) {
    if (error instanceof PersistenceRejectedError) {
      return serviceError("validation_error", "The request is not valid.");
    }
    throw error;
  }
}

async function getAppeal(
  deps: PlayerModerationServiceDeps,
  identity: VerifiedPlayerIdentity,
  appealId: string,
): Promise<ServiceResult<StoredAppeal>> {
  if (!recordIdPattern.test(appealId)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const player = await readablePlayer(deps, identity);
  if (!player.ok) {
    return player;
  }
  let appeal: StoredAppeal | null;
  try {
    appeal = await deps.appeals.findForPlayer(player.data.playerId, appealId);
  } catch (error) {
    if (error instanceof PersistenceRejectedError) {
      return serviceError("validation_error", "The request is not valid.");
    }
    throw error;
  }
  if (appeal === null || appeal.playerId !== player.data.playerId) {
    return serviceError("not_found", "The appeal is unknown.");
  }
  return { ok: true, data: playerAppealView(appeal) };
}

async function loadDecision(
  deps: PlayerModerationServiceDeps,
  playerId: string,
  decisionId: string,
): Promise<ServiceResult<PlayerReport>> {
  const report = await deps.reports.findById(decisionId);
  if (report === null || report.playerId !== playerId) {
    return serviceError("not_found", "The decision is unknown.");
  }
  if (!decidedReportStatuses.has(report.status)) {
    return serviceError("invalid_transition", "That record is not an appealable decision.");
  }
  return { ok: true, data: report };
}

async function replayReport(
  deps: PlayerModerationServiceDeps,
  playerId: string,
  reportId: string,
): Promise<ServiceResult<PlayerVisibleReport>> {
  const report = await deps.reports.findById(reportId);
  if (report === null || report.playerId !== playerId) {
    return serviceError("conflict", "The idempotency key was reused with a different request.");
  }
  return { ok: true, data: playerReportView(report) };
}

async function replayAppeal(
  deps: PlayerModerationServiceDeps,
  playerId: string,
  appealId: string,
): Promise<ServiceResult<StoredAppeal>> {
  const appeal = await deps.appeals.findForPlayer(playerId, appealId);
  if (appeal === null || appeal.playerId !== playerId) {
    return serviceError("conflict", "The idempotency key was reused with a different request.");
  }
  return { ok: true, data: playerAppealView(appeal) };
}

async function readablePlayer(deps: PlayerModerationServiceDeps, identity: VerifiedPlayerIdentity) {
  const player = await deps.players.findByCognitoSubject(identity.subject);
  if (player === null) {
    return serviceError("not_found", "The registered player is unknown.");
  }
  if (player.status === "deleted") {
    return serviceError("account_unavailable", "This account is not available.");
  }
  return { ok: true as const, data: player };
}

async function mutablePlayer(deps: PlayerModerationServiceDeps, identity: VerifiedPlayerIdentity) {
  const player = await readablePlayer(deps, identity);
  if (!player.ok) {
    return player;
  }
  if (player.data.status === "suspended") {
    return serviceError("account_unavailable", "This account is not available.");
  }
  return player;
}

function rejectFields(
  body: Readonly<Record<string, unknown>>,
  allowed: readonly string[],
): ReturnType<typeof serviceError> | null {
  for (const field of identityFields) {
    if (field in body) {
      return serviceError("client_identity_rejected", "The server assigns identity and status.");
    }
  }
  for (const field of clockFields) {
    if (field in body) {
      return serviceError("client_clock_rejected", "The server sets the time.");
    }
  }
  const permitted = new Set<string>(allowed);
  for (const field of Object.keys(body)) {
    if (!permitted.has(field)) {
      return serviceError("validation_error", "The request is not valid.");
    }
  }
  return null;
}

function playerReportView(report: PlayerReport): PlayerVisibleReport {
  return {
    id: report.id,
    playerId: report.playerId,
    target: report.target,
    reason: report.reason,
    explanation: report.explanation,
    attachments: attachmentView(report.attachments),
    status: report.status,
    submittedAt: report.submittedAt,
  };
}

function playerAppealView(appeal: StoredAppeal): StoredAppeal {
  return {
    id: appeal.id,
    playerId: appeal.playerId,
    decisionId: appeal.decisionId,
    explanation: appeal.explanation,
    status: appeal.status,
    submittedAt: appeal.submittedAt,
    slaDueAt: appeal.slaDueAt,
    resolvedAt: appeal.resolvedAt,
    withinSla: appeal.withinSla,
    outcome: null,
  };
}

function attachmentView(attachments: readonly ReportAttachment[]): readonly ReportAttachment[] {
  return attachments.map((attachment) => ({
    contentType: attachment.contentType,
    sizeBytes: attachment.sizeBytes,
  }));
}
