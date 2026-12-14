import { pushNotificationJobSchema } from "@brainarena/shared-validation";
import type { PushNotificationJob } from "@brainarena/shared-types";
import type { SqsSendPort } from "./email-queue.js";

export type PushEnqueueResult =
  | { readonly ok: true; readonly duplicate: boolean }
  | {
      readonly ok: false;
      readonly retryable: boolean;
      readonly code: "invalid_job" | "queue_unavailable";
    };

/**
 * Enqueue side of a push job. The worker claims `JOB#<idempotency key>` / `PUSH`
 * before any provider call. This process remembers a key it has already accepted.
 * A restart, or another process, can enqueue the same key again. The ledger then
 * refuses a second send after `sent` or `failed`. A FIFO queue would also dedupe
 * on this key for its own window. No queue is created here.
 */
export interface PushQueue {
  enqueue(job: PushNotificationJob): Promise<PushEnqueueResult>;
}

const queueUrlPattern =
  /^https:\/\/sqs\.[a-z0-9-]+\.amazonaws\.com\/[0-9]{12}\/[A-Za-z0-9_-]{1,80}(?:\.fifo)?$/;
const regionPattern = /^[a-z]{2}(?:-[a-z]+)+-\d+$/;

export function readPushQueueSettings(
  env: NodeJS.ProcessEnv,
): { readonly queueUrl: string; readonly region: string } | null {
  const queueUrl = env.BRAINARENA_PUSH_QUEUE_URL ?? "";
  const region = env.BRAINARENA_AWS_REGION ?? "";
  if (queueUrl.length === 0 && region.length === 0) {
    return null;
  }
  if (!queueUrlPattern.test(queueUrl) || !regionPattern.test(region)) {
    return null;
  }
  return { queueUrl, region };
}

export function createMemoryPushQueue(options?: { readonly failures?: number }): PushQueue & {
  readonly jobs: PushNotificationJob[];
} {
  const jobs: PushNotificationJob[] = [];
  const keys = new Set<string>();
  let failures = options?.failures ?? 0;
  return {
    jobs,
    async enqueue(job) {
      if (!pushNotificationJobSchema.safeParse(job).success) {
        return { ok: false, retryable: false, code: "invalid_job" };
      }
      if (keys.has(job.idempotencyKey)) {
        return { ok: true, duplicate: true };
      }
      if (failures > 0) {
        failures -= 1;
        return { ok: false, retryable: true, code: "queue_unavailable" };
      }
      keys.add(job.idempotencyKey);
      jobs.push(job);
      return { ok: true, duplicate: false };
    },
  };
}

export function createSqsPushQueue(input: {
  readonly queueUrl: string;
  readonly port: SqsSendPort;
}): PushQueue {
  const seen = new Set<string>();
  return {
    async enqueue(job) {
      if (!pushNotificationJobSchema.safeParse(job).success) {
        return { ok: false, retryable: false, code: "invalid_job" };
      }
      if (seen.has(job.idempotencyKey)) {
        return { ok: true, duplicate: true };
      }
      try {
        await input.port.send({
          queueUrl: input.queueUrl,
          body: JSON.stringify(job),
          deduplicationId: job.idempotencyKey,
          fifo: input.queueUrl.endsWith(".fifo"),
          groupId: "push",
        });
      } catch {
        return { ok: false, retryable: true, code: "queue_unavailable" };
      }
      seen.add(job.idempotencyKey);
      return { ok: true, duplicate: false };
    },
  };
}
