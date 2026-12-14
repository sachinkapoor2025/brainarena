import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryDynamoPort } from "../adapters/dynamodb/memory-port.js";
import type { DynamoPort } from "../adapters/dynamodb/port.js";
import type { Clock } from "../modules/clock.js";
import {
  createDynamoEmailLedger,
  EMAIL_CLAIM_LEASE_MS,
} from "../modules/notifications/email-delivery-store.js";
import { createConfiguredEmailWorker } from "../modules/notifications/email-worker.js";
import type { SmtpConfig } from "../modules/notifications/smtp-config.js";
import type { EmailTransport } from "../modules/notifications/smtp-transport.js";
import {
  composeProductionEmailWorker,
  runEmailWorker,
  type EmailQueueEvent,
} from "./email-worker.js";

const tableName = "brainarena-test-app";

const job = {
  jobId: "email_job_1",
  recipient: "ada@example.com",
  templateId: "welcome",
  templateData: { displayName: "Ada" },
  createdAt: "2026-06-01T00:00:00.000Z",
  idempotencyKey: "welcome-ada-1",
};

const smtpEnv = {
  BRAINARENA_SMTP_HOST: "smtp.example.com",
  BRAINARENA_SMTP_PORT: "587",
  BRAINARENA_SMTP_SECURE: "false",
  BRAINARENA_SMTP_USERNAME: "mailer",
  BRAINARENA_SMTP_PASSWORD: "local-only",
  BRAINARENA_SMTP_FROM: "noreply@example.com",
};

const productionEnv = {
  ...smtpEnv,
  BRAINARENA_PERSISTENCE: "dynamodb",
  BRAINARENA_AWS_REGION: "us-east-1",
  BRAINARENA_DYNAMODB_TABLE_NAME: tableName,
  BRAINARENA_EMAIL_WORKER_ENABLED: "true",
};

test("the production worker writes the claim through the DynamoDB port", async () => {
  const port = createMemoryDynamoPort();
  let region = "";
  let sends = 0;
  const first = await runEmailWorker(queueEvent("prod-1"), productionEnv, {
    createPort(nextRegion) {
      region = nextRegion;
      return port;
    },
    createTransport: countingTransport(() => {
      sends += 1;
    }),
  });
  assert.equal(region, "us-east-1");
  assert.deepEqual(first.batchItemFailures, []);
  assert.equal(sends, 1);
  const stored = await createDynamoEmailLedger({ port, tableName }).read(job.idempotencyKey);
  assert.equal(stored?.status, "sent");
  assert.equal(JSON.stringify(port.inspect()).includes("ada@example.com"), false);
  assert.equal(JSON.stringify(port.inspect()).includes("local-only"), false);
  const second = await runEmailWorker(queueEvent("prod-2"), productionEnv, {
    createPort: () => port,
    createTransport: countingTransport(() => {
      sends += 1;
    }),
  });
  assert.deepEqual(second.batchItemFailures, []);
  assert.equal(sends, 1);
  assert.equal(
    (await createDynamoEmailLedger({ port, tableName }).read(job.idempotencyKey))?.status,
    "sent",
  );
});

test("missing persistence does not fall back to the in-memory ledger", async () => {
  const bodies = [
    { ...smtpEnv },
    { ...smtpEnv, BRAINARENA_PERSISTENCE: "memory" },
    { ...productionEnv, BRAINARENA_DYNAMODB_TABLE_NAME: "" },
    { ...smtpEnv, BRAINARENA_PERSISTENCE: "local" },
  ];
  for (const env of bodies) {
    let portCalls = 0;
    let transportCalls = 0;
    const lines = captureLogs();
    let result: Awaited<ReturnType<typeof runEmailWorker>>;
    try {
      result = await runEmailWorker(queueEvent("missing-persistence"), env, {
        createPort() {
          portCalls += 1;
          return createMemoryDynamoPort();
        },
        createTransport() {
          transportCalls += 1;
          return { async send() {} };
        },
      });
    } finally {
      lines.restore();
    }
    assert.deepEqual(result.batchItemFailures, [{ itemIdentifier: "missing-persistence" }]);
    assert.equal(portCalls, 0);
    assert.equal(transportCalls, 0);
    assert.equal(lines.text.includes("ada@example.com"), false);
    assert.equal(lines.text.includes("local-only"), false);
    assert.equal(lines.text.includes(job.idempotencyKey), false);
  }
});

test("missing SMTP configuration does not mark a job sent", async () => {
  const port = createMemoryDynamoPort();
  let portCalls = 0;
  let transportCalls = 0;
  const result = await runEmailWorker(
    queueEvent("missing-smtp"),
    {
      BRAINARENA_PERSISTENCE: "dynamodb",
      BRAINARENA_AWS_REGION: "us-east-1",
      BRAINARENA_DYNAMODB_TABLE_NAME: tableName,
      BRAINARENA_SMTP_PASSWORD: "local-only",
    },
    {
      createPort() {
        portCalls += 1;
        return port;
      },
      createTransport() {
        transportCalls += 1;
        return { async send() {} };
      },
    },
  );
  assert.deepEqual(result.batchItemFailures, [{ itemIdentifier: "missing-smtp" }]);
  assert.equal(portCalls, 0);
  assert.equal(transportCalls, 0);
  assert.equal(port.inspect().length, 0);
  const composed = await composeProductionEmailWorker({
    ...productionEnv,
    BRAINARENA_SMTP_HOST: "",
  });
  assert.deepEqual(composed, { ok: false, code: "not_configured" });
});

test("the production worker keeps claim, retry, failure, and duplicate behavior", async () => {
  const port = createMemoryDynamoPort();
  let mode: "transient" | "ok" = "transient";
  let sends = 0;
  const transport = countingTransport(() => {
    if (mode === "transient") {
      mode = "ok";
      throw Object.assign(new Error("timeout"), { code: "ETIMEDOUT" });
    }
    sends += 1;
  });
  const overrides = { createPort: () => port, createTransport: transport };
  const transient = await runEmailWorker(queueEvent("retry-1"), productionEnv, overrides);
  assert.deepEqual(transient.batchItemFailures, [{ itemIdentifier: "retry-1" }]);
  assert.equal((await read(port))?.status, "open");
  const delivered = await runEmailWorker(queueEvent("retry-2"), productionEnv, overrides);
  assert.deepEqual(delivered.batchItemFailures, []);
  assert.equal(sends, 1);
  assert.equal((await read(port))?.status, "sent");
  const duplicate = await runEmailWorker(queueEvent("retry-3"), productionEnv, overrides);
  assert.deepEqual(duplicate.batchItemFailures, []);
  assert.equal(sends, 1);
  assert.equal((await read(port))?.status, "sent");
});

test("a live claim blocks the production worker and an expired claim can be sent once", async () => {
  let now = "2026-06-01T00:00:00.000Z";
  const clock: Clock = { nowIso: () => now };
  const port = createMemoryDynamoPort();
  const ledger = createDynamoEmailLedger({ port, tableName, clock });
  const held = await ledger.claim({
    idempotencyKey: job.idempotencyKey,
    jobId: job.jobId,
    templateId: job.templateId,
  });
  assert.equal(held.outcome, "started");
  let sends = 0;
  const overrides = {
    clock,
    createPort: () => port,
    createTransport: countingTransport(() => {
      sends += 1;
    }),
  };
  const blocked = await runEmailWorker(queueEvent("live-1"), productionEnv, overrides);
  assert.deepEqual(blocked.batchItemFailures, [{ itemIdentifier: "live-1" }]);
  assert.equal(sends, 0);
  assert.equal((await read(port))?.status, "sending");
  now = new Date(Date.parse(now) + EMAIL_CLAIM_LEASE_MS).toISOString();
  const reclaimed = await runEmailWorker(queueEvent("live-2"), productionEnv, overrides);
  assert.deepEqual(reclaimed.batchItemFailures, []);
  assert.equal(sends, 1);
  assert.equal((await read(port))?.status, "sent");
});

test("a permanent failure stays failed for a later production invocation", async () => {
  const port = createMemoryDynamoPort();
  let sends = 0;
  const overrides = {
    createPort: () => port,
    createTransport: countingTransport(() => {
      sends += 1;
      throw Object.assign(new Error("mailbox unavailable"), { responseCode: 550 });
    }),
  };
  const first = await runEmailWorker(queueEvent("fail-1"), productionEnv, overrides);
  assert.deepEqual(first.batchItemFailures, []);
  assert.equal((await read(port))?.status, "failed");
  assert.equal((await read(port))?.failureCode, "permanent");
  const second = await runEmailWorker(queueEvent("fail-2"), productionEnv, overrides);
  assert.deepEqual(second.batchItemFailures, []);
  assert.equal(sends, 1);
  assert.equal((await read(port))?.status, "failed");
});

test("the local worker refuses DynamoDB mode instead of using its memory ledger", async () => {
  const worker = createConfiguredEmailWorker(productionEnv);
  const result = await worker.handle(job);
  assert.deepEqual(result, { ok: false, retryable: true, code: "not_configured" });
});

function queueEvent(messageId: string): EmailQueueEvent {
  return { Records: [{ messageId, body: JSON.stringify(job) }] };
}

function countingTransport(
  send: () => void | Promise<void>,
): (config: SmtpConfig) => EmailTransport {
  return () => ({
    async send() {
      await send();
    },
  });
}

function read(port: DynamoPort) {
  return createDynamoEmailLedger({ port, tableName }).read(job.idempotencyKey);
}

function captureLogs(): { text: string; restore(): void } {
  const chunks: string[] = [];
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  return {
    get text() {
      return chunks.join("");
    },
    restore() {
      process.stdout.write = original;
    },
  };
}
