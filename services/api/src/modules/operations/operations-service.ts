import type { AdminRole } from "@brainarena/shared-types";
import { healthPayload } from "../../handlers/health.js";
import { masteryRecalculationReason } from "../achievements/achievement-management-service.js";
import { serviceError, type ServiceResult } from "../result.js";

export interface OperationsActor {
  readonly subject: string;
  readonly role: AdminRole;
}

export const executionHistoryLimit = 5;
export const executionRetentionDays = 30;

export const queueMetricReason =
  "No queue depth, age, latency, or error count is stored in this application. This view does not read CloudWatch.";

export const notificationDeliveryReason =
  "Notification preferences are stored on a player profile. Push delivery claims and security publication intents are stored separately. This view does not read them. No scheduler or delivery count is available.";

export const emailDeliveryReason =
  "The email worker can store a delivery claim. This view does not read it. No queue depth, send count, or mailbox status is available.";

export const executionHistoryReason =
  "Execution history is not stored. The approved retention is the latest 5 records for 30 days, and no execution record exists.";

export const operationActionReason =
  "No operational action is registered. Retry, replay, send, restart, and DLQ override stay unavailable.";

const queueDefinitions = [
  { name: "critical", label: "Critical Queue" },
  { name: "standard", label: "Standard Queue" },
  { name: "analytics", label: "Analytics Queue" },
] as const;

const identityFields = [
  "role",
  "actorId",
  "subject",
  "sub",
  "groups",
  "playerId",
  "moderatedBy",
  "outcome",
  "id",
] as const;

const clockFields = [
  "at",
  "timestamp",
  "submittedAt",
  "resolvedAt",
  "createdAt",
  "executedAt",
] as const;

export interface OperationsQueue {
  readonly name: (typeof queueDefinitions)[number]["name"];
  readonly label: string;
  readonly available: false;
  readonly depth: null;
  readonly oldestAge: null;
  readonly latencyP95: null;
  readonly errors: null;
  readonly dlqDepth: null;
  readonly status: "unconfigured";
  readonly reason: string;
}

export interface OperationsSnapshot {
  readonly viewer: OperationsActor;
  readonly api: {
    readonly service: "api";
    readonly productRoutesEnabled: boolean;
    readonly source: "health";
  };
  readonly queues: readonly OperationsQueue[];
  readonly jobs: {
    readonly items: readonly [];
    readonly available: false;
    readonly source: "mastery";
    readonly reason: string;
  };
  readonly notifications: {
    readonly available: false;
    readonly source: "player-profile-preferences";
    readonly reason: string;
  };
  readonly email: {
    readonly available: false;
    readonly source: "none";
    readonly reason: string;
  };
  readonly executions: {
    readonly items: readonly [];
    readonly limit: typeof executionHistoryLimit;
    readonly retentionDays: typeof executionRetentionDays;
    readonly nextCursor: null;
    readonly available: false;
    readonly reason: string;
  };
  readonly actions: readonly [];
}

export function createOperationsService() {
  return {
    snapshot(
      actor: OperationsActor,
      query: Readonly<Record<string, string | undefined>>,
    ): ServiceResult<OperationsSnapshot> {
      const rejected = rejectFields(query);
      if (rejected !== null) {
        return rejected;
      }
      return { ok: true, data: snapshotOf(actor) };
    },
    act(actor: OperationsActor, untrusted: unknown): ServiceResult<never> {
      void actor;
      if (!isRecord(untrusted)) {
        return serviceError("validation_error", "The request is not valid.");
      }
      const rejected = rejectFields(untrusted);
      if (rejected !== null) {
        return rejected;
      }
      return serviceError("not_found", operationActionReason);
    },
  };
}

export type OperationsService = ReturnType<typeof createOperationsService>;

function snapshotOf(actor: OperationsActor): OperationsSnapshot {
  const health = healthPayload().data;
  return {
    viewer: { subject: actor.subject, role: actor.role },
    api: {
      service: health.service,
      productRoutesEnabled: health.productRoutesEnabled,
      source: "health",
    },
    queues: queueDefinitions.map((queue) => ({
      name: queue.name,
      label: queue.label,
      available: false,
      depth: null,
      oldestAge: null,
      latencyP95: null,
      errors: null,
      dlqDepth: null,
      status: "unconfigured",
      reason: queueMetricReason,
    })),
    jobs: {
      items: [],
      available: false,
      source: "mastery",
      reason: masteryRecalculationReason,
    },
    notifications: {
      available: false,
      source: "player-profile-preferences",
      reason: notificationDeliveryReason,
    },
    email: {
      available: false,
      source: "none",
      reason: emailDeliveryReason,
    },
    executions: {
      items: [],
      limit: executionHistoryLimit,
      retentionDays: executionRetentionDays,
      nextCursor: null,
      available: false,
      reason: executionHistoryReason,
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
