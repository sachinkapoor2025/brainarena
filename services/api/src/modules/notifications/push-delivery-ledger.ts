import { and, eq, notExists, type WriteCondition } from "../../adapters/dynamodb/conditions.js";
import { pushDeliveryKey } from "../../adapters/dynamodb/keys.js";
import { createMemoryDynamoPort } from "../../adapters/dynamodb/memory-port.js";
import { isConditionalFailure, type DynamoPort } from "../../adapters/dynamodb/port.js";
import { randomIds, systemClock, type Clock } from "../clock.js";

export const PUSH_CLAIM_LEASE_MS = 120_000;

export interface PushDeliveryLedger {
  claim(input: {
    readonly idempotencyKey: string;
    readonly jobId: string;
  }): Promise<
    | { readonly outcome: "started"; readonly claimId: string }
    | { readonly outcome: "duplicate_sent" }
    | { readonly outcome: "duplicate_failed" }
    | { readonly outcome: "in_progress" }
  >;
  complete(idempotencyKey: string, claimId: string): Promise<boolean>;
  release(idempotencyKey: string, claimId: string): Promise<boolean>;
  fail(idempotencyKey: string, claimId: string): Promise<boolean>;
  read(idempotencyKey: string): Promise<{
    readonly status: "open" | "sending" | "sent" | "failed";
    readonly jobId: string;
  } | null>;
}

export function createMemoryPushDeliveryLedger(input?: {
  readonly clock?: Clock;
  readonly leaseMs?: number;
}): PushDeliveryLedger {
  return createDynamoPushDeliveryLedger({
    port: createMemoryDynamoPort(),
    tableName: "memory-push-delivery",
    clock: input?.clock,
    leaseMs: input?.leaseMs,
  });
}

export function createDynamoPushDeliveryLedger(input: {
  readonly port: DynamoPort;
  readonly tableName: string;
  readonly clock?: Clock;
  readonly leaseMs?: number;
}): PushDeliveryLedger {
  const clock = input.clock ?? systemClock;
  const leaseMs = input.leaseMs ?? PUSH_CLAIM_LEASE_MS;
  const tableName = input.tableName;

  async function load(idempotencyKey: string): Promise<Record<string, unknown> | null> {
    return input.port.get({ tableName, key: pushDeliveryKey(idempotencyKey) });
  }

  async function put(item: Record<string, unknown>, condition: WriteCondition): Promise<boolean> {
    try {
      await input.port.put({ tableName, item, condition });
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
        const current = await load(claim.idempotencyKey);
        const status = typeof current?.status === "string" ? current.status : null;
        if (status === "sent") {
          return { outcome: "duplicate_sent" };
        }
        if (status === "failed") {
          return { outcome: "duplicate_failed" };
        }
        if (status === "sending" && !stale(current, clock, leaseMs)) {
          return { outcome: "in_progress" };
        }
        const claimId = randomIds.next("claim");
        const now = clock.nowIso();
        const condition =
          current === null
            ? notExists("pk")
            : status === "open"
              ? and(eq("status", "open"), eq("claimId", stringField(current, "claimId")))
              : and(
                  eq("status", "sending"),
                  eq("claimId", stringField(current, "claimId")),
                  eq("claimedAt", stringField(current, "claimedAt")),
                );
        const saved = await put(
          itemFor(claim.idempotencyKey, {
            status: "sending",
            claimId,
            claimedAt: now,
            jobId: claim.jobId,
            completedAt: "",
          }),
          condition,
        );
        if (saved) {
          return { outcome: "started", claimId };
        }
      }
      return { outcome: "in_progress" };
    },
    async complete(idempotencyKey, claimId) {
      return transition(load, put, clock, idempotencyKey, claimId, "sent");
    },
    async release(idempotencyKey, claimId) {
      return transition(load, put, clock, idempotencyKey, claimId, "open");
    },
    async fail(idempotencyKey, claimId) {
      return transition(load, put, clock, idempotencyKey, claimId, "failed");
    },
    async read(idempotencyKey) {
      const current = await load(idempotencyKey);
      if (
        current === null ||
        (current.status !== "open" &&
          current.status !== "sending" &&
          current.status !== "sent" &&
          current.status !== "failed") ||
        typeof current.jobId !== "string"
      ) {
        return null;
      }
      return { status: current.status, jobId: current.jobId };
    },
  };
}

async function transition(
  load: (idempotencyKey: string) => Promise<Record<string, unknown> | null>,
  put: (item: Record<string, unknown>, condition: WriteCondition) => Promise<boolean>,
  clock: Clock,
  idempotencyKey: string,
  claimId: string,
  status: "open" | "sent" | "failed",
): Promise<boolean> {
  const current = await load(idempotencyKey);
  if (current === null || current.status !== "sending" || current.claimId !== claimId) {
    return false;
  }
  return put(
    itemFor(idempotencyKey, {
      status,
      claimId,
      claimedAt: stringField(current, "claimedAt"),
      jobId: stringField(current, "jobId"),
      completedAt: status === "open" ? "" : clock.nowIso(),
    }),
    and(eq("status", "sending"), eq("claimId", claimId)),
  );
}

function itemFor(
  idempotencyKey: string,
  fields: {
    readonly status: string;
    readonly claimId: string;
    readonly claimedAt: string;
    readonly jobId: string;
    readonly completedAt: string;
  },
): Record<string, unknown> {
  const key = pushDeliveryKey(idempotencyKey);
  return { pk: key.pk, sk: key.sk, entity: "push_delivery", ...fields };
}

function stale(item: Record<string, unknown> | null, clock: Clock, leaseMs: number): boolean {
  const claimed = Date.parse(stringField(item, "claimedAt"));
  const now = Date.parse(clock.nowIso());
  if (!Number.isFinite(claimed) || !Number.isFinite(now)) {
    return true;
  }
  return now - claimed >= leaseMs;
}

function stringField(item: Record<string, unknown> | null, name: string): string {
  const value = item?.[name];
  return typeof value === "string" ? value : "";
}
