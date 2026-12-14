import { readDynamoConfig, readPersistenceMode } from "../adapters/dynamodb/config.js";
import type { DynamoPort } from "../adapters/dynamodb/port.js";
import { logInfo } from "../logging/log.js";
import { systemClock, type Clock } from "../modules/clock.js";
import { configuredPushProviders } from "../modules/notifications/create-push-providers.js";
import { createDynamoPushDeliveryLedger } from "../modules/notifications/push-delivery-ledger.js";
import {
  createPushDispatcher,
  type PushDispatchResult,
} from "../modules/notifications/push-dispatcher.js";
import type { ProviderHttp } from "../modules/notifications/provider-http.js";
import { readPushProviderConfig } from "../modules/notifications/push-provider-config.js";
import type { PushProviders } from "../modules/notifications/push-providers.js";
import { handlePushQueueEvent, type PushQueueEvent } from "../modules/notifications/push-worker.js";

export type { PushQueueEvent };

export interface ProductionPushOverrides {
  readonly createPort?: (region: string) => DynamoPort | Promise<DynamoPort>;
  readonly createProviders?: () => PushProviders;
  readonly createHttp?: () => ProviderHttp;
  readonly clock?: Clock;
}

/**
 * SQS entry for push delivery. `main.ts` is the API server and does not call this.
 * Lambda invokes `handler`. This file does not create a queue, a function, or a table.
 * Provider acceptance and the `sent` write stay separate. A crash between them leaves
 * `sending` until the 120-second lease ends, and a later worker can deliver another
 * copy. That is not exactly-once delivery.
 */
export function handler(event: PushQueueEvent) {
  return runPushWorker(event, process.env);
}

export async function runPushWorker(
  event: PushQueueEvent,
  env: NodeJS.ProcessEnv,
  overrides: ProductionPushOverrides = {},
): Promise<{ readonly batchItemFailures: readonly { readonly itemIdentifier: string }[] }> {
  const composed = await composeProductionPushWorker(env, overrides);
  if (!composed.ok) {
    logInfo("push_not_configured", { code: "not_configured" });
    return failClosed(event);
  }
  return handlePushQueueEvent(event, (body) => composed.dispatch(body));
}

/**
 * Production composition. Memory persistence is not a fallback. The worker stays
 * inactive unless BRAINARENA_PUSH_WORKER_ENABLED is true and at least one provider
 * passes readPushProviderConfig. A miss returns before a ledger is opened.
 * A complete setting constructs that provider's HTTP client. Tests pass `createHttp`
 * so the client never contacts Expo, FCM, APNs, or a push service.
 */
export async function composeProductionPushWorker(
  env: NodeJS.ProcessEnv,
  overrides: ProductionPushOverrides = {},
): Promise<
  | {
      readonly ok: true;
      readonly dispatch: (body: unknown) => Promise<PushDispatchResult>;
    }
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
  if (env.BRAINARENA_PUSH_WORKER_ENABLED !== "true") {
    return { ok: false, code: "not_configured" };
  }
  const providersConfigured = readPushProviderConfig(env);
  if (
    !providersConfigured.expo &&
    !providersConfigured.fcm &&
    !providersConfigured.apns &&
    !providersConfigured.webPush
  ) {
    return { ok: false, code: "not_configured" };
  }
  const providers =
    overrides.createProviders?.() ?? configuredPushProviders(env, overrides.createHttp?.() ?? null);
  if (
    providers.expo === null &&
    providers.fcm === null &&
    providers.apns === null &&
    providers.webPush === null
  ) {
    return { ok: false, code: "not_configured" };
  }
  const createPort = overrides.createPort ?? createProductionDynamoPort;
  const port = await createPort(dynamo.config.region);
  const { createDynamoAdapters } = await import("../adapters/dynamodb/repositories.js");
  const adapters = createDynamoAdapters({ port, tableName: dynamo.config.tableName });
  const clock = overrides.clock ?? systemClock;
  const dispatcher = createPushDispatcher({
    players: adapters.players,
    devices: adapters.pushDevices,
    ledger: createDynamoPushDeliveryLedger({
      port,
      tableName: dynamo.config.tableName,
      clock,
    }),
    providers,
    clock,
  });
  return { ok: true, dispatch: (body) => dispatcher.dispatch(body) };
}

async function createProductionDynamoPort(region: string): Promise<DynamoPort> {
  const { createAwsDynamoPort } = await import("../adapters/dynamodb/aws-port.js");
  return createAwsDynamoPort(region);
}

function failClosed(event: PushQueueEvent): {
  readonly batchItemFailures: readonly { readonly itemIdentifier: string }[];
} {
  const records = event.Records ?? [];
  const failures: { itemIdentifier: string }[] = [];
  for (const record of records) {
    if (typeof record.messageId !== "string" || record.messageId.length === 0) {
      throw new Error("Push delivery is not configured.");
    }
    failures.push({ itemIdentifier: record.messageId });
  }
  return { batchItemFailures: failures };
}
