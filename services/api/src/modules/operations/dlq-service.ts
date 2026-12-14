import type { AdminRole } from "@brainarena/shared-types";
import { authorizeAdmin } from "../admin-access/permissions.js";
import { serviceError, type ServiceResult } from "../result.js";

export interface DlqActor {
  readonly subject: string;
  readonly role: AdminRole;
}

export const dlqRetentionDays = 14;
export const dlqMaxChainDepth = 3;

export const dlqRecordReason =
  "No dead-letter record is stored. Redrive, replacement, and final override are not registered.";

export const dlqOverrideReason =
  "Final override is limited to Super Admin. No dead-letter record is stored, so the override is not available.";

export const dlqCategories = ["permanent", "transient", "unknown"] as const;

export const dlqReasonCodes = [
  "DATA_CORRECTION",
  "SCHEMA_COMPATIBILITY",
  "UPSTREAM_RESTORED",
] as const;

const identityFields = [
  "role",
  "actorId",
  "subject",
  "sub",
  "groups",
  "playerId",
  "id",
  "jobId",
  "outcome",
  "status",
] as const;

const clockFields = [
  "at",
  "timestamp",
  "createdAt",
  "executedAt",
  "failedAt",
  "resolvedAt",
] as const;

export interface DlqSnapshot {
  readonly viewer: DlqActor;
  readonly retentionDays: typeof dlqRetentionDays;
  readonly maxChainDepth: typeof dlqMaxChainDepth;
  readonly messages: {
    readonly items: readonly [];
    readonly available: false;
    readonly reason: string;
  };
  readonly categories: readonly {
    readonly name: (typeof dlqCategories)[number];
    readonly count: null;
  }[];
  readonly chain: {
    readonly available: false;
    readonly items: readonly [];
    readonly reason: string;
  };
  readonly override: {
    readonly available: false;
    readonly reasonCodes: typeof dlqReasonCodes;
    readonly reason: string;
  };
  readonly actions: readonly [];
}

export function createDlqService() {
  return {
    snapshot(
      actor: DlqActor,
      query: Readonly<Record<string, string | undefined>>,
    ): ServiceResult<DlqSnapshot> {
      const rejected = rejectFields(query);
      if (rejected !== null) {
        return rejected;
      }
      return { ok: true, data: snapshotOf(actor) };
    },
    override(actor: DlqActor, untrusted: unknown): ServiceResult<never> {
      if (!isRecord(untrusted)) {
        return serviceError("validation_error", "The request is not valid.");
      }
      const rejected = rejectFields(untrusted);
      if (rejected !== null) {
        return rejected;
      }
      const decision = authorizeAdmin({
        role: actor.role,
        roleSource: "server",
        capability: "dlq_override",
        actorId: actor.subject,
      });
      if (!decision.allowed) {
        return serviceError("forbidden", "This role cannot override a dead-letter record.");
      }
      return serviceError("policy_unconfigured", dlqOverrideReason);
    },
  };
}

export type DlqService = ReturnType<typeof createDlqService>;

function snapshotOf(actor: DlqActor): DlqSnapshot {
  return {
    viewer: { subject: actor.subject, role: actor.role },
    retentionDays: dlqRetentionDays,
    maxChainDepth: dlqMaxChainDepth,
    messages: { items: [], available: false, reason: dlqRecordReason },
    categories: dlqCategories.map((name) => ({ name, count: null })),
    chain: { available: false, items: [], reason: dlqRecordReason },
    override: {
      available: false,
      reasonCodes: dlqReasonCodes,
      reason: dlqOverrideReason,
    },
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
