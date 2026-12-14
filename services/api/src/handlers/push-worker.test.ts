import assert from "node:assert/strict";
import test from "node:test";
import type { PushNotificationJob, RegisteredPlayer } from "@brainarena/shared-types";
import { createMemoryDynamoPort } from "../adapters/dynamodb/memory-port.js";
import type { DynamoPort } from "../adapters/dynamodb/port.js";
import { createDynamoAdapters } from "../adapters/dynamodb/repositories.js";
import type { Clock } from "../modules/clock.js";
import type { VerifiedPlayerIdentity } from "../modules/identity/player-identity-service.js";
import {
  createDynamoPushDeliveryLedger,
  PUSH_CLAIM_LEASE_MS,
} from "../modules/notifications/push-delivery-ledger.js";
import { createPushDeviceService } from "../modules/notifications/push-device-service.js";
import {
  PushProviderError,
  type PushProviders,
  type PushTransport,
} from "../modules/notifications/push-providers.js";
import { composeProductionPushWorker, runPushWorker, type PushQueueEvent } from "./push-worker.js";

const tableName = "brainarena-test-app";
const deviceToken = "ExponentPushToken[worker-device]";
const providerSecret = "local-only-not-a-credential";
const messageText = "Signed in from a new browser.";

const productionEnv = {
  BRAINARENA_PERSISTENCE: "dynamodb",
  BRAINARENA_AWS_REGION: "us-east-1",
  BRAINARENA_DYNAMODB_TABLE_NAME: tableName,
  BRAINARENA_PUSH_EXPO_ACCESS_TOKEN: providerSecret,
  BRAINARENA_PUSH_WORKER_ENABLED: "true",
};

const job: PushNotificationJob = {
  jobId: "push_job_1",
  playerId: "player-1",
  category: "security",
  templateId: "security_alert",
  templateData: { summary: messageText },
  createdAt: "2026-06-01T12:00:00.000Z",
  idempotencyKey: "push-worker-1",
};

test("the production worker writes the durable claim and does not send a completed job again", async () => {
  const port = createMemoryDynamoPort();
  await seed(port);
  let region = "";
  let sends = 0;
  const first = await runPushWorker(queueEvent("prod-1", job), productionEnv, {
    createPort(nextRegion) {
      region = nextRegion;
      return port;
    },
    createProviders: () =>
      providers(() => {
        sends += 1;
      }),
  });
  assert.equal(region, "us-east-1");
  assert.deepEqual(first.batchItemFailures, []);
  assert.equal(sends, 1);
  assert.equal((await read(port, job.idempotencyKey))?.status, "sent");
  assert.equal(deliveryJson(port).includes(deviceToken), false);
  assert.equal(deliveryJson(port).includes(providerSecret), false);
  const second = await runPushWorker(queueEvent("prod-2", job), productionEnv, {
    createPort: () => port,
    createProviders: () =>
      providers(() => {
        sends += 1;
      }),
  });
  assert.deepEqual(second.batchItemFailures, []);
  assert.equal(sends, 1);
});

test("invalid and transient messages share one batch", async () => {
  const port = createMemoryDynamoPort();
  await seed(port);
  const steps: Array<"ok" | "transient" | "permanent"> = ["ok", "transient"];
  let sends = 0;
  const overrides = {
    createPort: () => port,
    createProviders: () =>
      providers(() => {
        sends += 1;
        const step = steps.shift();
        if (step === "transient") {
          throw new PushProviderError("transient");
        }
      }),
  };
  const transientJob = { ...job, jobId: "push_job_2", idempotencyKey: "push-worker-2" };
  const lines = captureLogs();
  let result: Awaited<ReturnType<typeof runPushWorker>>;
  try {
    result = await runPushWorker(
      {
        Records: [
          { messageId: "ok-1", body: JSON.stringify(job) },
          { messageId: "retry-1", body: JSON.stringify(transientJob) },
          {
            messageId: "bad-1",
            body: JSON.stringify({
              ...job,
              idempotencyKey: "push-worker-3",
              templateData: { summary: messageText, password: "horse-battery-staple" },
            }),
          },
          { messageId: "bad-2", body: "not-json" },
        ],
      },
      productionEnv,
      overrides,
    );
  } finally {
    lines.restore();
  }
  assert.deepEqual(result.batchItemFailures, [{ itemIdentifier: "retry-1" }]);
  assert.equal(sends, 2);
  assert.equal((await read(port, job.idempotencyKey))?.status, "sent");
  assert.equal((await read(port, transientJob.idempotencyKey))?.status, "open");
  assert.equal(await read(port, "push-worker-3"), null);
  assert.equal(lines.text.includes(deviceToken), false);
  assert.equal(lines.text.includes(providerSecret), false);
  assert.equal(lines.text.includes(messageText), false);
  assert.equal(lines.text.includes("horse-battery-staple"), false);
  const retried = await runPushWorker(
    queueEvent("retry-2", transientJob),
    productionEnv,
    overrides,
  );
  assert.deepEqual(retried.batchItemFailures, []);
  assert.equal((await read(port, transientJob.idempotencyKey))?.status, "sent");
});

test("a permanent provider failure stays failed and an invalid token is deactivated", async () => {
  const port = createMemoryDynamoPort();
  await seed(port);
  let sends = 0;
  const permanent = await runPushWorker(
    queueEvent("fail-1", { ...job, idempotencyKey: "push-permanent-1", jobId: "push_job_perm" }),
    productionEnv,
    {
      createPort: () => port,
      createProviders: () =>
        providers(() => {
          sends += 1;
          throw new PushProviderError("permanent");
        }),
    },
  );
  assert.deepEqual(permanent.batchItemFailures, []);
  assert.equal((await read(port, "push-permanent-1"))?.status, "failed");
  const again = await runPushWorker(
    queueEvent("fail-2", { ...job, idempotencyKey: "push-permanent-1", jobId: "push_job_perm" }),
    productionEnv,
    {
      createPort: () => port,
      createProviders: () =>
        providers(() => {
          sends += 1;
        }),
    },
  );
  assert.deepEqual(again.batchItemFailures, []);
  assert.equal(sends, 1);
  const invalidJob = { ...job, jobId: "push_job_invalid", idempotencyKey: "push-invalid-1" };
  const invalid = await runPushWorker(queueEvent("invalid-1", invalidJob), productionEnv, {
    createPort: () => port,
    createProviders: () =>
      providers(() => {
        throw new PushProviderError("invalid_token");
      }),
  });
  assert.deepEqual(invalid.batchItemFailures, []);
  assert.equal((await read(port, invalidJob.idempotencyKey))?.status, "failed");
  const adapters = createDynamoAdapters({ port, tableName });
  assert.equal((await adapters.pushDevices.listActive("player-1")).length, 0);
});

test("a live claim blocks a second worker and an expired claim can be sent once", async () => {
  let now = "2026-06-01T12:00:00.000Z";
  const clock: Clock = { nowIso: () => now };
  const port = createMemoryDynamoPort();
  await seed(port, clock);
  const ledger = createDynamoPushDeliveryLedger({ port, tableName, clock });
  const held = await ledger.claim({ idempotencyKey: job.idempotencyKey, jobId: job.jobId });
  assert.equal(held.outcome, "started");
  let sends = 0;
  const overrides = {
    clock,
    createPort: () => port,
    createProviders: () =>
      providers(() => {
        sends += 1;
      }),
  };
  const blocked = await runPushWorker(queueEvent("live-1", job), productionEnv, overrides);
  assert.deepEqual(blocked.batchItemFailures, [{ itemIdentifier: "live-1" }]);
  assert.equal(sends, 0);
  assert.equal((await read(port, job.idempotencyKey))?.status, "sending");
  now = new Date(Date.parse(now) + PUSH_CLAIM_LEASE_MS).toISOString();
  const reclaimed = await runPushWorker(queueEvent("live-2", job), productionEnv, overrides);
  assert.deepEqual(reclaimed.batchItemFailures, []);
  assert.equal(sends, 1);
  assert.equal((await read(port, job.idempotencyKey))?.status, "sent");
});

test("two workers cannot both send one live claim", async () => {
  const port = createMemoryDynamoPort();
  await seed(port);
  let release = (): void => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let sends = 0;
  const overrides = {
    createPort: () => port,
    createProviders: () =>
      providers(async () => {
        sends += 1;
        await gate;
      }),
  };
  const pending = Promise.all([
    runPushWorker(queueEvent("race-1", job), productionEnv, overrides),
    runPushWorker(queueEvent("race-2", job), productionEnv, overrides),
  ]);
  await waitFor(() => sends === 1);
  release();
  const [first, second] = await pending;
  const failures = [...first.batchItemFailures, ...second.batchItemFailures];
  assert.equal(sends, 1);
  assert.equal(failures.length, 1);
  assert.equal((await read(port, job.idempotencyKey))?.status, "sent");
  const replay = await runPushWorker(
    queueEvent(failures[0]?.itemIdentifier ?? "race-3", job),
    productionEnv,
    {
      createPort: () => port,
      createProviders: () =>
        providers(async () => {
          sends += 1;
        }),
    },
  );
  assert.deepEqual(replay.batchItemFailures, []);
  assert.equal(sends, 1);
});

test("missing persistence does not fall back to an in-memory ledger", async () => {
  const bodies = [
    { BRAINARENA_PUSH_EXPO_ACCESS_TOKEN: providerSecret },
    { ...productionEnv, BRAINARENA_PERSISTENCE: "memory" },
    { ...productionEnv, BRAINARENA_DYNAMODB_TABLE_NAME: "" },
    { ...productionEnv, BRAINARENA_PERSISTENCE: "local" },
  ];
  for (const env of bodies) {
    let portCalls = 0;
    const lines = captureLogs();
    let result: Awaited<ReturnType<typeof runPushWorker>>;
    try {
      result = await runPushWorker(queueEvent("missing-persistence", job), env, {
        createPort() {
          portCalls += 1;
          return createMemoryDynamoPort();
        },
        createProviders: () => providers(() => {}),
      });
    } finally {
      lines.restore();
    }
    assert.deepEqual(result.batchItemFailures, [{ itemIdentifier: "missing-persistence" }]);
    assert.equal(portCalls, 0);
    assert.equal(lines.text.includes(deviceToken), false);
    assert.equal(lines.text.includes(providerSecret), false);
    assert.equal(lines.text.includes(messageText), false);
  }
});

test("missing provider configuration does not mark a job sent", async () => {
  const port = createMemoryDynamoPort();
  await seed(port);
  let portCalls = 0;
  const result = await runPushWorker(
    queueEvent("missing-provider", job),
    {
      BRAINARENA_PERSISTENCE: "dynamodb",
      BRAINARENA_AWS_REGION: "us-east-1",
      BRAINARENA_DYNAMODB_TABLE_NAME: tableName,
    },
    {
      createPort() {
        portCalls += 1;
        return port;
      },
      createProviders: () => providers(() => {}),
    },
  );
  assert.deepEqual(result.batchItemFailures, [{ itemIdentifier: "missing-provider" }]);
  assert.equal(portCalls, 0);
  assert.equal(await read(port, job.idempotencyKey), null);
  const composed = await composeProductionPushWorker({
    ...productionEnv,
    BRAINARENA_PUSH_EXPO_ACCESS_TOKEN: "",
  });
  assert.deepEqual(composed, { ok: false, code: "not_configured" });
});

test("the production worker uses the Expo transport and does not open a live connection", async () => {
  const port = createMemoryDynamoPort();
  await seed(port);
  const calls: { url: string; authorization: string; to: string }[] = [];
  const lines = captureLogs();
  let result: Awaited<ReturnType<typeof runPushWorker>>;
  try {
    result = await runPushWorker(queueEvent("expo-live", job), productionEnv, {
      createPort: () => port,
      createHttp: () => ({
        async request(input) {
          const posted = JSON.parse(Buffer.from(input.body).toString("utf8")) as { to?: string };
          calls.push({
            url: input.url,
            authorization: input.headers.authorization ?? "",
            to: posted.to ?? "",
          });
          return {
            status: 200,
            body: JSON.stringify({ data: { status: "ok", id: "ticket-1" } }),
          };
        },
      }),
    });
  } finally {
    lines.restore();
  }
  assert.deepEqual(result.batchItemFailures, []);
  assert.equal((await read(port, job.idempotencyKey))?.status, "sent");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, "https://exp.host/--/api/v2/push/send");
  assert.equal(calls[0]?.authorization, `Bearer ${providerSecret}`);
  assert.equal(calls[0]?.to, deviceToken);
  assert.equal(lines.text.includes(providerSecret), false);
  assert.equal(lines.text.includes(deviceToken), false);
  assert.equal(lines.text.includes(messageText), false);
});

test("promotional push stays unconfigured outside quiet hours", async () => {
  const port = createMemoryDynamoPort();
  await seed(port, fixedClock("2026-06-01T12:00:00.000Z"), {
    engagement: true,
    dailyCase: true,
    promotionalEmail: true,
    quiet: false,
  });
  let sends = 0;
  const result = await runPushWorker(
    queueEvent("promo-open", {
      ...job,
      jobId: "push_job_promo_open",
      category: "promotional",
      templateId: "promotional_notice",
      idempotencyKey: "push-promo-open",
    }),
    productionEnv,
    {
      createPort: () => port,
      createProviders: () =>
        providers(() => {
          sends += 1;
        }),
    },
  );
  assert.deepEqual(result.batchItemFailures, []);
  assert.equal(sends, 0);
  assert.equal(await read(port, "push-promo-open"), null);
});

test("promotional push is not sent and security still bypasses quiet hours", async () => {
  const port = createMemoryDynamoPort();
  const clock = fixedClock("2026-06-01T23:30:00.000Z");
  await seed(port, clock, {
    engagement: false,
    dailyCase: false,
    promotionalEmail: true,
    quiet: true,
  });
  let sends = 0;
  const overrides = {
    clock,
    createPort: () => port,
    createProviders: () =>
      providers(() => {
        sends += 1;
      }),
  };
  const promotional = await runPushWorker(
    queueEvent("promo-1", {
      ...job,
      jobId: "push_job_promo",
      category: "promotional",
      templateId: "promotional_notice",
      idempotencyKey: "push-promo-1",
    }),
    productionEnv,
    overrides,
  );
  assert.deepEqual(promotional.batchItemFailures, []);
  assert.equal(sends, 0);
  assert.equal(await read(port, "push-promo-1"), null);
  const security = await runPushWorker(queueEvent("secure-1", job), productionEnv, overrides);
  assert.deepEqual(security.batchItemFailures, []);
  assert.equal(sends, 1);
  assert.equal((await read(port, job.idempotencyKey))?.status, "sent");
});

async function seed(
  port: DynamoPort,
  clock: Clock = fixedClock("2026-06-01T12:00:00.000Z"),
  preferences: {
    readonly engagement: boolean;
    readonly dailyCase: boolean;
    readonly promotionalEmail: boolean;
    readonly quiet: boolean;
  } = { engagement: true, dailyCase: true, promotionalEmail: false, quiet: false },
): Promise<void> {
  const adapters = createDynamoAdapters({ port, tableName });
  await adapters.players.save(player(preferences));
  const registered = await createPushDeviceService({
    players: adapters.players,
    devices: adapters.pushDevices,
    clock,
  }).register(identity(), {
    platform: "android",
    pushToken: deviceToken,
    idempotencyKey: "register-worker-1",
  });
  assert.equal(registered.ok, true);
}

function providers(send: () => void | Promise<void>): PushProviders {
  const transport: PushTransport = {
    async send() {
      await send();
    },
  };
  return { expo: transport, fcm: null, apns: null, webPush: null };
}

function queueEvent(messageId: string, body: PushNotificationJob): PushQueueEvent {
  return { Records: [{ messageId, body: JSON.stringify(body) }] };
}

function read(port: DynamoPort, idempotencyKey: string) {
  return createDynamoPushDeliveryLedger({ port, tableName }).read(idempotencyKey);
}

function deliveryJson(port: ReturnType<typeof createMemoryDynamoPort>): string {
  return JSON.stringify(port.inspect().filter((item) => item.entity === "push_delivery"));
}

function fixedClock(now: string): Clock {
  return { nowIso: () => now };
}

async function waitFor(ready: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (ready()) {
      return;
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
  }
  throw new Error("The worker did not reach the provider.");
}

function player(preferences: {
  readonly engagement: boolean;
  readonly dailyCase: boolean;
  readonly promotionalEmail: boolean;
  readonly quiet: boolean;
}): RegisteredPlayer {
  return {
    playerId: "player-1",
    kind: "registered",
    cognito: { provider: "cognito_user_pool", subject: "subject-1" },
    displayName: "Ananya",
    ageCategory: "18+",
    countryCode: "IN",
    emailVerified: true,
    status: "active",
    privacy: {
      worldLeaderboardVisibility: true,
      showRegisteredCountry: true,
      spoilerFreeShareCards: true,
    },
    aiHelper: { nudges: false, postCaseExplanation: false, strictSolo: false },
    notifications: {
      dailyCase: preferences.dailyCase,
      engagement: preferences.engagement,
      promotionalEmail: preferences.promotionalEmail,
      quietHours: {
        enabled: preferences.quiet,
        start: "22:00",
        end: "07:00",
        timeZone: "UTC",
      },
    },
    mergedGuestSessionIds: [],
  };
}

function identity(): VerifiedPlayerIdentity {
  return { subject: "subject-1", emailVerified: true, email: null, originJti: "origin-a" };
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
