import { and, eq, notExists, type WriteCondition } from "../../adapters/dynamodb/conditions.js";
import { emailDeliveryKey } from "../../adapters/dynamodb/keys.js";
import { assertNoSecrets } from "../../adapters/dynamodb/items.js";
import { isConditionalFailure, type DynamoPort } from "../../adapters/dynamodb/port.js";
import { createMemoryDynamoPort } from "../../adapters/dynamodb/memory-port.js";
import { hashSecret, randomIds, systemClock, type Clock } from "../clock.js";

/** A live claim blocks other workers for this long. It is not an exactly-once guarantee. */
export const EMAIL_CLAIM_LEASE_MS = 120_000;

const deliveryStatuses = ["open", "sending", "sent", "failed"] as const;

export type EmailDeliveryStatus = (typeof deliveryStatuses)[number];

export interface EmailDeliveryRecord {
  readonly idempotencyKey: string;
  readonly jobId: string;
  readonly templateId: string;
  readonly status: EmailDeliveryStatus;
  readonly claimId: string;
  readonly claimedAt: string;
  readonly completedAt: string;
  readonly failureCode: string;
}

export type EmailClaimResult =
  | { readonly outcome: "started"; readonly claimId: string }
  | { readonly outcome: "duplicate_sent" }
  | { readonly outcome: "duplicate_failed"; readonly failureCode: string }
  | { readonly outcome: "in_progress" };

export interface EmailDeliveryClaim {
  readonly idempotencyKey: string;
  readonly jobId: string;
  readonly templateId: string;
}

export interface EmailDeliveryLedger {
  claim(input: EmailDeliveryClaim): Promise<EmailClaimResult>;
  complete(idempotencyKey: string, claimId: string): Promise<boolean>;
  release(idempotencyKey: string, claimId: string): Promise<boolean>;
  fail(idempotencyKey: string, claimId: string, failureCode: string): Promise<boolean>;
  recordPermanent(input: EmailDeliveryClaim & { readonly failureCode: string }): Promise<boolean>;
  read(idempotencyKey: string): Promise<EmailDeliveryRecord | null>;
}

/**
 * Failure key for a message that has no safe job id. The hash does not include the body.
 */
export function emailFailureKey(messageId: string): string {
  return `msg_${hashSecret(messageId).slice(0, 32)}`;
}

export function createMemoryEmailLedger(input?: {
  readonly clock?: Clock;
  readonly leaseMs?: number;
}): EmailDeliveryLedger {
  return createDynamoEmailLedger({
    port: createMemoryDynamoPort(),
    tableName: "memory-email-delivery",
    clock: input?.clock,
    leaseMs: input?.leaseMs,
  });
}

/**
 * Delivery claims on the existing application table. The port has no delete, so a
 * released claim stays as `open`. `sent` and `failed` have no TTL.
 */
export function createDynamoEmailLedger(input: {
  readonly port: DynamoPort;
  readonly tableName: string;
  readonly clock?: Clock;
  readonly leaseMs?: number;
}): EmailDeliveryLedger {
  const clock = input.clock ?? systemClock;
  const leaseMs = input.leaseMs ?? EMAIL_CLAIM_LEASE_MS;
  const tableName = input.tableName;

  async function load(
    idempotencyKey: string,
  ): Promise<
    | { readonly kind: "missing" }
    | { readonly kind: "record"; readonly record: EmailDeliveryRecord }
    | { readonly kind: "blocked" }
  > {
    const item = await input.port.get({
      tableName,
      key: emailDeliveryKey(idempotencyKey),
    });
    if (item === null) {
      return { kind: "missing" };
    }
    const record = readDeliveryItem(item, idempotencyKey);
    return record === null ? { kind: "blocked" } : { kind: "record", record };
  }

  async function putItem(
    idempotencyKey: string,
    record: EmailDeliveryRecord,
    condition: WriteCondition,
  ): Promise<boolean> {
    try {
      await input.port.put({
        tableName,
        item: deliveryItem(idempotencyKey, record),
        condition,
      });
      return true;
    } catch (error) {
      if (isConditionalFailure(error)) {
        return false;
      }
      throw error;
    }
  }

  return {
    async claim(claim) {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const loaded = await load(claim.idempotencyKey);
        if (loaded.kind === "blocked") {
          return { outcome: "in_progress" };
        }
        if (loaded.kind === "record") {
          if (loaded.record.status === "sent") {
            return { outcome: "duplicate_sent" };
          }
          if (loaded.record.status === "failed") {
            return { outcome: "duplicate_failed", failureCode: loaded.record.failureCode };
          }
          if (loaded.record.status === "sending" && !isStale(loaded.record, clock, leaseMs)) {
            return { outcome: "in_progress" };
          }
        }
        const now = clock.nowIso();
        const next = sendingRecord(claim, randomIds.next("claim"), now);
        const condition =
          loaded.kind === "missing"
            ? notExists("pk")
            : loaded.record.status === "open"
              ? and(eq("status", "open"), eq("claimId", loaded.record.claimId))
              : and(
                  eq("status", "sending"),
                  eq("claimId", loaded.record.claimId),
                  eq("claimedAt", loaded.record.claimedAt),
                );
        if (await putItem(claim.idempotencyKey, next, condition)) {
          return { outcome: "started", claimId: next.claimId };
        }
      }
      return { outcome: "in_progress" };
    },

    async complete(idempotencyKey, claimId) {
      return transition(load, putItem, clock, idempotencyKey, claimId, "sent", "");
    },

    async release(idempotencyKey, claimId) {
      return transition(load, putItem, clock, idempotencyKey, claimId, "open", "");
    },

    async fail(idempotencyKey, claimId, failureCode) {
      return transition(load, putItem, clock, idempotencyKey, claimId, "failed", failureCode);
    },

    async recordPermanent(claim) {
      const loaded = await load(claim.idempotencyKey);
      if (loaded.kind === "blocked") {
        return false;
      }
      if (loaded.kind === "record") {
        if (loaded.record.status === "failed") {
          return true;
        }
        if (loaded.record.status === "sent") {
          return false;
        }
        if (loaded.record.status === "sending" && !isStale(loaded.record, clock, leaseMs)) {
          return false;
        }
      }
      const now = clock.nowIso();
      const next: EmailDeliveryRecord = {
        idempotencyKey: claim.idempotencyKey,
        jobId: claim.jobId,
        templateId: claim.templateId,
        status: "failed",
        claimId: "none",
        claimedAt: now,
        completedAt: now,
        failureCode: claim.failureCode,
      };
      const condition =
        loaded.kind === "missing"
          ? notExists("pk")
          : and(
              eq("status", loaded.record.status),
              eq("claimId", loaded.record.claimId),
              eq("claimedAt", loaded.record.claimedAt),
            );
      const saved = await putItem(claim.idempotencyKey, next, condition);
      if (saved) {
        return true;
      }
      const again = await load(claim.idempotencyKey);
      return again.kind === "record" && again.record.status === "failed";
    },

    async read(idempotencyKey) {
      const loaded = await load(idempotencyKey);
      return loaded.kind === "record" ? loaded.record : null;
    },
  };
}

async function transition(
  load: (
    idempotencyKey: string,
  ) => Promise<
    | { readonly kind: "missing" }
    | { readonly kind: "record"; readonly record: EmailDeliveryRecord }
    | { readonly kind: "blocked" }
  >,
  putItem: (
    idempotencyKey: string,
    record: EmailDeliveryRecord,
    condition: WriteCondition,
  ) => Promise<boolean>,
  clock: Clock,
  idempotencyKey: string,
  claimId: string,
  status: "open" | "sent" | "failed",
  failureCode: string,
): Promise<boolean> {
  const loaded = await load(idempotencyKey);
  if (
    loaded.kind !== "record" ||
    loaded.record.status !== "sending" ||
    loaded.record.claimId !== claimId
  ) {
    return false;
  }
  const now = clock.nowIso();
  return putItem(
    idempotencyKey,
    {
      ...loaded.record,
      status,
      failureCode,
      completedAt: status === "open" ? "" : now,
    },
    and(eq("status", "sending"), eq("claimId", claimId)),
  );
}

function sendingRecord(
  claim: EmailDeliveryClaim,
  claimId: string,
  now: string,
): EmailDeliveryRecord {
  return {
    idempotencyKey: claim.idempotencyKey,
    jobId: claim.jobId,
    templateId: claim.templateId,
    status: "sending",
    claimId,
    claimedAt: now,
    completedAt: "",
    failureCode: "",
  };
}

function isStale(record: EmailDeliveryRecord, clock: Clock, leaseMs: number): boolean {
  const claimed = Date.parse(record.claimedAt);
  const now = Date.parse(clock.nowIso());
  if (!Number.isFinite(claimed) || !Number.isFinite(now)) {
    return true;
  }
  return now - claimed >= leaseMs;
}

function deliveryItem(
  idempotencyKey: string,
  record: EmailDeliveryRecord,
): Record<string, unknown> {
  const key = emailDeliveryKey(idempotencyKey);
  const item: Record<string, unknown> = {
    pk: key.pk,
    sk: key.sk,
    entity: "email_delivery",
    status: record.status,
    claimId: record.claimId,
    claimedAt: record.claimedAt,
    jobId: record.jobId,
    templateId: record.templateId,
    failureCode: record.failureCode,
    completedAt: record.completedAt,
  };
  assertNoSecrets(item);
  return item;
}

function readDeliveryItem(
  item: Record<string, unknown>,
  idempotencyKey: string,
): EmailDeliveryRecord | null {
  if (item.entity !== "email_delivery" || typeof item.status !== "string") {
    return null;
  }
  if (!deliveryStatuses.includes(item.status as EmailDeliveryStatus)) {
    return null;
  }
  if (
    typeof item.claimId !== "string" ||
    typeof item.claimedAt !== "string" ||
    typeof item.jobId !== "string" ||
    typeof item.templateId !== "string" ||
    typeof item.failureCode !== "string" ||
    typeof item.completedAt !== "string"
  ) {
    return null;
  }
  return {
    idempotencyKey,
    jobId: item.jobId,
    templateId: item.templateId,
    status: item.status as EmailDeliveryStatus,
    claimId: item.claimId,
    claimedAt: item.claimedAt,
    completedAt: item.completedAt,
    failureCode: item.failureCode,
  };
}
