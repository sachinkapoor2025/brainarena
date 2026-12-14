import { emailJobSchema } from "@brainarena/shared-validation";
import type { EmailJob } from "@brainarena/shared-types";
import { readPersistenceMode } from "../../adapters/dynamodb/config.js";
import { renderEmailTemplate } from "./email-templates.js";
import { logInfo } from "../../logging/log.js";
import { readSmtpConfig } from "./smtp-config.js";
import { createSmtpTransport, smtpFailureKind, type EmailTransport } from "./smtp-transport.js";
import {
  createMemoryEmailLedger,
  emailFailureKey,
  type EmailDeliveryLedger,
} from "./email-delivery-store.js";

export type { EmailDeliveryLedger, EmailDeliveryRecord } from "./email-delivery-store.js";
export {
  EMAIL_CLAIM_LEASE_MS,
  createDynamoEmailLedger,
  createMemoryEmailLedger,
  emailFailureKey,
} from "./email-delivery-store.js";

export type EmailWorkerResult =
  | { readonly ok: true; readonly duplicate: boolean }
  | {
      readonly ok: false;
      readonly retryable: boolean;
      readonly code:
        | "invalid_job"
        | "invalid_template"
        | "transient"
        | "permanent"
        | "not_configured"
        | "in_progress";
    };

export interface EmailWorker {
  handle(body: unknown, messageId?: string | null): Promise<EmailWorkerResult>;
}

export interface EmailQueueEvent {
  readonly Records?: readonly { readonly messageId?: string; readonly body?: string }[];
}

/**
 * Explicit local and test worker. It uses the in-memory ledger only when
 * persistence is unset or `memory`. DynamoDB mode is refused here so this
 * helper cannot become a production fallback. The SQS handler does not call it.
 */
export function createConfiguredEmailWorker(env: NodeJS.ProcessEnv): EmailWorker {
  if (!isExplicitLocalPersistence(env)) {
    return {
      async handle() {
        logInfo("email_not_configured", { code: "not_configured" });
        return { ok: false, retryable: true, code: "not_configured" };
      },
    };
  }
  const smtp = readSmtpConfig(env);
  return createEmailWorker({
    transport: smtp.ok ? createSmtpTransport(smtp.config) : null,
    from: smtp.ok ? smtp.config.from : null,
    ledger: createMemoryEmailLedger(),
  });
}

function isExplicitLocalPersistence(env: NodeJS.ProcessEnv): boolean {
  try {
    return readPersistenceMode(env) === "memory";
  } catch {
    return false;
  }
}

export function createEmailWorker(input: {
  readonly transport: EmailTransport | null;
  readonly from: string | null;
  readonly ledger: EmailDeliveryLedger;
}): EmailWorker {
  return {
    async handle(body, messageId) {
      const parsed = emailJobSchema.safeParse(body);
      if (!parsed.success) {
        const recorded = await retainRejection(input.ledger, messageId, "invalid_job");
        logInfo("email_job_rejected", { code: "invalid_job" });
        return { ok: false, retryable: !recorded, code: "invalid_job" };
      }
      const job: EmailJob = parsed.data;
      if (input.transport === null || input.from === null) {
        logInfo("email_not_configured", { templateId: job.templateId });
        return { ok: false, retryable: true, code: "not_configured" };
      }
      const rendered = renderEmailTemplate(job.templateId, job.templateData);
      if (rendered === "invalid_template" || rendered === "invalid_job") {
        const recorded = await persistFailure(input.ledger, job, rendered);
        logInfo("email_job_rejected", { code: rendered, templateId: job.templateId });
        return { ok: false, retryable: !recorded, code: rendered };
      }
      let claim: Awaited<ReturnType<EmailDeliveryLedger["claim"]>>;
      try {
        claim = await input.ledger.claim({
          idempotencyKey: job.idempotencyKey,
          jobId: job.jobId,
          templateId: job.templateId,
        });
      } catch {
        logInfo("email_not_recorded", {
          templateId: job.templateId,
          code: "transient",
          retryable: true,
        });
        return { ok: false, retryable: true, code: "transient" };
      }
      if (claim.outcome === "duplicate_sent") {
        logInfo("email_duplicate", { templateId: job.templateId });
        return { ok: true, duplicate: true };
      }
      if (claim.outcome === "duplicate_failed") {
        logInfo("email_duplicate", { templateId: job.templateId, code: "permanent" });
        return { ok: false, retryable: false, code: failureResultCode(claim.failureCode) };
      }
      if (claim.outcome === "in_progress") {
        logInfo("email_not_sent", {
          templateId: job.templateId,
          code: "in_progress",
          retryable: true,
        });
        return { ok: false, retryable: true, code: "in_progress" };
      }
      try {
        await input.transport.send({
          from: input.from,
          to: job.recipient,
          subject: rendered.subject,
          text: rendered.text,
        });
      } catch (error) {
        const kind = smtpFailureKind(error);
        if (kind === "transient") {
          await releaseClaim(input.ledger, job, claim.claimId);
          logInfo("email_not_sent", {
            templateId: job.templateId,
            code: "transient",
            retryable: true,
          });
          return { ok: false, retryable: true, code: "transient" };
        }
        const recorded = await failClaim(input.ledger, job, claim.claimId, "permanent");
        logInfo("email_not_sent", {
          templateId: job.templateId,
          code: recorded ? "permanent" : "transient",
          retryable: !recorded,
        });
        return { ok: false, retryable: !recorded, code: recorded ? "permanent" : "transient" };
      }
      // SMTP has accepted the message. This write is a separate operation.
      // A crash before it lands leaves `sending` until the lease expires, and a later
      // worker can send a second copy. That is not exactly-once delivery.
      const saved = await finishClaim(input.ledger, job, claim.claimId);
      if (!saved) {
        logInfo("email_not_recorded", {
          templateId: job.templateId,
          code: "transient",
          retryable: true,
        });
        return { ok: false, retryable: true, code: "transient" };
      }
      logInfo("email_sent", { templateId: job.templateId });
      return { ok: true, duplicate: false };
    },
  };
}

/**
 * A retryable result stays on the queue. A permanent result is omitted only after
 * its failure row exists, so SQS can delete that message without dropping the
 * investigation record. A failure write that did not land stays in this list.
 */
export async function handleEmailQueueEvent(
  event: EmailQueueEvent,
  worker: EmailWorker,
): Promise<{ readonly batchItemFailures: readonly { readonly itemIdentifier: string }[] }> {
  const failures: { itemIdentifier: string }[] = [];
  for (const record of event.Records ?? []) {
    let body: unknown = record.body;
    if (typeof record.body === "string") {
      try {
        body = JSON.parse(record.body) as unknown;
      } catch {
        body = null;
      }
    }
    const messageId = typeof record.messageId === "string" ? record.messageId : null;
    const result = await worker.handle(body, messageId);
    if (!result.ok && result.retryable && messageId !== null) {
      failures.push({ itemIdentifier: messageId });
    }
  }
  return { batchItemFailures: failures };
}

async function retainRejection(
  ledger: EmailDeliveryLedger,
  messageId: string | null | undefined,
  failureCode: string,
): Promise<boolean> {
  if (messageId === null || messageId === undefined || messageId.length === 0) {
    return false;
  }
  const key = emailFailureKey(messageId);
  return persistOutcome(ledger, {
    idempotencyKey: key,
    jobId: key,
    templateId: "unknown",
    failureCode,
  });
}

async function persistFailure(
  ledger: EmailDeliveryLedger,
  job: EmailJob,
  failureCode: string,
): Promise<boolean> {
  return persistOutcome(ledger, {
    idempotencyKey: job.idempotencyKey,
    jobId: job.jobId,
    templateId: job.templateId,
    failureCode,
  });
}

async function persistOutcome(
  ledger: EmailDeliveryLedger,
  input: {
    readonly idempotencyKey: string;
    readonly jobId: string;
    readonly templateId: string;
    readonly failureCode: string;
  },
): Promise<boolean> {
  try {
    return await ledger.recordPermanent(input);
  } catch {
    return false;
  }
}

async function releaseClaim(
  ledger: EmailDeliveryLedger,
  job: EmailJob,
  claimId: string,
): Promise<void> {
  try {
    await ledger.release(job.idempotencyKey, claimId);
  } catch {
    logInfo("email_not_recorded", {
      templateId: job.templateId,
      code: "transient",
      retryable: true,
    });
  }
}

async function failClaim(
  ledger: EmailDeliveryLedger,
  job: EmailJob,
  claimId: string,
  failureCode: string,
): Promise<boolean> {
  try {
    return await ledger.fail(job.idempotencyKey, claimId, failureCode);
  } catch {
    return false;
  }
}

async function finishClaim(
  ledger: EmailDeliveryLedger,
  job: EmailJob,
  claimId: string,
): Promise<boolean> {
  try {
    return await ledger.complete(job.idempotencyKey, claimId);
  } catch {
    return false;
  }
}

function failureResultCode(failureCode: string): "invalid_job" | "invalid_template" | "permanent" {
  if (failureCode === "invalid_job" || failureCode === "invalid_template") {
    return failureCode;
  }
  return "permanent";
}
