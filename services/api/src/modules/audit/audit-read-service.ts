import type { AdminRole } from "@brainarena/shared-types";
import { serviceError, type ServiceResult } from "../result.js";

export interface AuditActor {
  readonly subject: string;
  readonly role: AdminRole;
}

export const auditCheckpointInterval = 10;

export const auditHistoryReason =
  "Audit records are stored under one actor partition. No shared ledger, sequence, previousHash, or currentHash is stored. The hash chain is not implemented, so integrity is not verified.";

export const auditMutationReason =
  "Audit records are append-only. This route does not append, rewrite, verify, or repair a record.";

const identityFields = [
  "role",
  "actorId",
  "actor",
  "subject",
  "sub",
  "groups",
  "action",
  "id",
  "previousHash",
  "currentHash",
  "hash",
  "status",
  "outcome",
] as const;

const clockFields = ["at", "timestamp", "createdAt", "verifiedAt"] as const;

export interface AuditStatus {
  readonly viewer: AuditActor;
  readonly integrity: {
    readonly status: "not_verified";
    readonly checked: false;
    readonly reason: string;
  };
  readonly checkpoints: {
    readonly interval: typeof auditCheckpointInterval;
    readonly latest: null;
    readonly available: false;
    readonly reason: string;
  };
  readonly history: {
    readonly items: readonly [];
    readonly nextCursor: null;
    readonly available: false;
    readonly reason: string;
  };
  readonly actions: readonly [];
}

export function createAuditReadService() {
  return {
    snapshot(
      actor: AuditActor,
      query: Readonly<Record<string, string | undefined>>,
    ): ServiceResult<AuditStatus> {
      const rejected = rejectFields(query);
      if (rejected !== null) {
        return rejected;
      }
      return { ok: true, data: statusOf(actor) };
    },
    mutate(actor: AuditActor, untrusted: unknown): ServiceResult<never> {
      void actor;
      if (!isRecord(untrusted)) {
        return serviceError("validation_error", "The request is not valid.");
      }
      const rejected = rejectFields(untrusted);
      if (rejected !== null) {
        return rejected;
      }
      return serviceError("not_found", auditMutationReason);
    },
  };
}

export type AuditReadService = ReturnType<typeof createAuditReadService>;

function statusOf(actor: AuditActor): AuditStatus {
  return {
    viewer: { subject: actor.subject, role: actor.role },
    integrity: { status: "not_verified", checked: false, reason: auditHistoryReason },
    checkpoints: {
      interval: auditCheckpointInterval,
      latest: null,
      available: false,
      reason: auditHistoryReason,
    },
    history: { items: [], nextCursor: null, available: false, reason: auditHistoryReason },
    actions: [],
  };
}

function rejectFields(fields: Readonly<Record<string, unknown>>): ServiceResult<never> | null {
  for (const key of Object.keys(fields)) {
    if (identityFields.includes(key as (typeof identityFields)[number])) {
      return serviceError("client_identity_rejected", "The server assigns identity.");
    }
    if (clockFields.includes(key as (typeof clockFields)[number])) {
      return serviceError("client_clock_rejected", "The server does not accept that time.");
    }
    return serviceError("validation_error", "The request is not valid.");
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
