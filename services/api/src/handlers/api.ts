import { readDynamoConfig, readPersistenceMode } from "../adapters/dynamodb/config.js";
import type { DynamoPort } from "../adapters/dynamodb/port.js";
import { createApplication, type Application } from "../app.js";
import { logInfo } from "../logging/log.js";
import { queuesFromEnv } from "../runtime.js";
import { dispatchApiEvent, type HttpApiResult } from "./api-gateway.js";

export interface LambdaApiOverrides {
  readonly createPort?: (region: string) => DynamoPort | Promise<DynamoPort>;
}

export function createApiHandler(
  env: NodeJS.ProcessEnv,
  overrides: LambdaApiOverrides = {},
): (event: unknown) => Promise<HttpApiResult> {
  let warm: Promise<Application | null> | undefined;
  return (event) => {
    warm ??= createLambdaApplication(env, overrides);
    return warm.then((application) => dispatchApiEvent(event, application));
  };
}

/**
 * API Gateway HTTP API entry. Warm invocations reuse one application.
 * The local Node listener stays in `main.ts`. This module does not call `listen`.
 * Persistence must be DynamoDB. Memory mode is not a production fallback.
 */
const warmHandler = createApiHandler(process.env);

export function handler(event: unknown): Promise<HttpApiResult> {
  return warmHandler(event);
}

export async function createLambdaApplication(
  env: NodeJS.ProcessEnv,
  overrides: LambdaApiOverrides = {},
): Promise<Application | null> {
  let mode: ReturnType<typeof readPersistenceMode>;
  try {
    mode = readPersistenceMode(env);
  } catch {
    logInfo("api_not_configured", { code: "not_configured" });
    return null;
  }
  if (mode !== "dynamodb") {
    logInfo("api_not_configured", { code: "not_configured" });
    return null;
  }
  const config = readDynamoConfig(env);
  if (!config.ok) {
    logInfo("api_not_configured", { code: "not_configured" });
    return null;
  }
  const queues = await queuesFromEnv(env);
  const createPort = overrides.createPort ?? createProductionPort;
  let port: DynamoPort;
  try {
    port = await createPort(config.config.region);
  } catch {
    logInfo("api_not_configured", { code: "not_configured" });
    return null;
  }
  const { createDynamoAdapters } = await import("../adapters/dynamodb/repositories.js");
  return createApplication({
    adapters: createDynamoAdapters({ port, tableName: config.config.tableName }),
    emailQueue: queues.emailQueue,
    pushQueue: queues.pushQueue,
  });
}

async function createProductionPort(region: string): Promise<DynamoPort> {
  const { createAwsDynamoPort } = await import("../adapters/dynamodb/aws-port.js");
  return createAwsDynamoPort(region);
}
