import { readDynamoConfig, readPersistenceMode } from "../adapters/dynamodb/config.js";
import type { DynamoPort } from "../adapters/dynamodb/port.js";
import { logInfo } from "../logging/log.js";
import type { Clock } from "../modules/clock.js";
import { createDynamoEmailLedger } from "../modules/notifications/email-delivery-store.js";
import {
  createEmailWorker,
  handleEmailQueueEvent,
  type EmailQueueEvent,
  type EmailWorker,
} from "../modules/notifications/email-worker.js";
import { readSmtpConfig, type SmtpConfig } from "../modules/notifications/smtp-config.js";
import {
  createSmtpTransport,
  type EmailTransport,
} from "../modules/notifications/smtp-transport.js";

export type { EmailQueueEvent };

export interface ProductionEmailOverrides {
  readonly createPort?: (region: string) => DynamoPort | Promise<DynamoPort>;
  readonly createTransport?: (config: SmtpConfig) => EmailTransport;
  readonly clock?: Clock;
}

/**
 * SQS entry for welcome delivery. `main.ts` is the API server and does not call this.
 * Lambda invokes `handler`. This file does not create a queue, a function, or a table.
 */
export function handler(event: EmailQueueEvent) {
  return runEmailWorker(event, process.env);
}

export async function runEmailWorker(
  event: EmailQueueEvent,
  env: NodeJS.ProcessEnv,
  overrides: ProductionEmailOverrides = {},
): Promise<{ readonly batchItemFailures: readonly { readonly itemIdentifier: string }[] }> {
  const composed = await composeProductionEmailWorker(env, overrides);
  if (!composed.ok) {
    logInfo("email_not_configured", { code: "not_configured" });
    return failClosed(event);
  }
  return handleEmailQueueEvent(event, composed.worker);
}

/**
 * Production composition. Memory persistence is not a fallback. The worker stays
 * inactive unless BRAINARENA_EMAIL_WORKER_ENABLED is true and SMTP settings pass
 * readSmtpConfig. Either miss returns before a ledger or a transport is constructed.
 */
export async function composeProductionEmailWorker(
  env: NodeJS.ProcessEnv,
  overrides: ProductionEmailOverrides = {},
): Promise<
  | { readonly ok: true; readonly worker: EmailWorker }
  | { readonly ok: false; readonly code: "not_configured" }
> {
  let mode: ReturnType<typeof readPersistenceMode>;
  try {
    mode = readPersistenceMode(env);
  } catch {
    return { ok: false, code: "not_configured" };
  }
  if (mode !== "dynamodb") {
    return { ok: false, code: "not_configured" };
  }
  const dynamo = readDynamoConfig(env);
  if (!dynamo.ok) {
    return { ok: false, code: "not_configured" };
  }
  if (env.BRAINARENA_EMAIL_WORKER_ENABLED !== "true") {
    return { ok: false, code: "not_configured" };
  }
  const smtp = readSmtpConfig(env);
  if (!smtp.ok) {
    return { ok: false, code: "not_configured" };
  }
  const createPort = overrides.createPort ?? createProductionDynamoPort;
  const createTransport = overrides.createTransport ?? createSmtpTransport;
  const port = await createPort(dynamo.config.region);
  const transport = createTransport(smtp.config);
  return {
    ok: true,
    worker: createEmailWorker({
      transport,
      from: smtp.config.from,
      ledger: createDynamoEmailLedger({
        port,
        tableName: dynamo.config.tableName,
        clock: overrides.clock,
      }),
    }),
  };
}

async function createProductionDynamoPort(region: string): Promise<DynamoPort> {
  const { createAwsDynamoPort } = await import("../adapters/dynamodb/aws-port.js");
  return createAwsDynamoPort(region);
}

function failClosed(event: EmailQueueEvent): {
  readonly batchItemFailures: readonly { readonly itemIdentifier: string }[];
} {
  const records = event.Records ?? [];
  const failures: { itemIdentifier: string }[] = [];
  for (const record of records) {
    if (typeof record.messageId !== "string" || record.messageId.length === 0) {
      throw new Error("Email delivery is not configured.");
    }
    failures.push({ itemIdentifier: record.messageId });
  }
  return { batchItemFailures: failures };
}
