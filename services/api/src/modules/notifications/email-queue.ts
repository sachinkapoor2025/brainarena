import { emailJobSchema } from "@brainarena/shared-validation";
import type { EmailJob } from "@brainarena/shared-types";

export type EmailEnqueueResult =
  | { readonly ok: true; readonly duplicate: boolean }
  | {
      readonly ok: false;
      readonly retryable: boolean;
      readonly code: "invalid_job" | "queue_unavailable";
    };

export interface EmailQueue {
  enqueue(job: EmailJob): Promise<EmailEnqueueResult>;
}

const queueUrlPattern =
  /^https:\/\/sqs\.[a-z0-9-]+\.amazonaws\.com\/[0-9]{12}\/[A-Za-z0-9_-]{1,80}(?:\.fifo)?$/;
const regionPattern = /^[a-z]{2}(?:-[a-z]+)+-\d+$/;

export function readEmailQueueSettings(
  env: NodeJS.ProcessEnv,
): { readonly queueUrl: string; readonly region: string } | null {
  const queueUrl = env.BRAINARENA_EMAIL_QUEUE_URL ?? "";
  const region = env.BRAINARENA_AWS_REGION ?? "";
  if (queueUrl.length === 0 && region.length === 0) {
    return null;
  }
  if (!queueUrlPattern.test(queueUrl) || !regionPattern.test(region)) {
    return null;
  }
  return { queueUrl, region };
}

export interface SqsSendPort {
  send(input: {
    readonly queueUrl: string;
    readonly body: string;
    readonly deduplicationId: string;
    readonly fifo: boolean;
    readonly groupId?: string;
  }): Promise<void>;
}

export function createMemoryEmailQueue(options?: { readonly failures?: number }): EmailQueue & {
  readonly jobs: EmailJob[];
} {
  const jobs: EmailJob[] = [];
  const keys = new Set<string>();
  let failures = options?.failures ?? 0;
  return {
    jobs,
    async enqueue(job) {
      if (!emailJobSchema.safeParse(job).success) {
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

export function createSqsEmailQueue(input: {
  readonly queueUrl: string;
  readonly port: SqsSendPort;
}): EmailQueue {
  const seen = new Set<string>();
  return {
    async enqueue(job) {
      if (!emailJobSchema.safeParse(job).success) {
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
          groupId: "email",
        });
      } catch {
        return { ok: false, retryable: true, code: "queue_unavailable" };
      }
      seen.add(job.idempotencyKey);
      return { ok: true, duplicate: false };
    },
  };
}
