import { readDynamoConfig, readPersistenceMode } from "./adapters/dynamodb/config.js";
import { createApplication } from "./app.js";
import { queuesFromEnv } from "./runtime.js";
import { readPort, startServer } from "./server.js";

async function start(): Promise<void> {
  const queues = await queuesFromEnv(process.env);
  const mode = readPersistenceMode(process.env);
  if (mode === "memory") {
    startServer(
      readPort(process.env.PORT),
      "127.0.0.1",
      createApplication({ emailQueue: queues.emailQueue, pushQueue: queues.pushQueue }),
    );
    return;
  }
  const config = readDynamoConfig(process.env);
  if (!config.ok) {
    throw new Error(config.message);
  }
  const { createAwsDynamoPort } = await import("./adapters/dynamodb/aws-port.js");
  const { createDynamoAdapters } = await import("./adapters/dynamodb/repositories.js");
  startServer(
    readPort(process.env.PORT),
    "127.0.0.1",
    createApplication({
      adapters: createDynamoAdapters({
        port: createAwsDynamoPort(config.config.region),
        tableName: config.config.tableName,
      }),
      emailQueue: queues.emailQueue,
      pushQueue: queues.pushQueue,
    }),
  );
}

start().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "The API could not start.";
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
