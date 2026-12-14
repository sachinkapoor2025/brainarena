import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { emailJobSchema } from "@brainarena/shared-validation";
import { createApplication } from "../../app.js";
import { createCognitoAccessTokenVerifier } from "../../auth/access-token-verifier.js";
import { createTokenFixture } from "../../auth/token-fixture.js";
import { logInfo } from "../../logging/log.js";
import { startServer } from "../../server.js";
import {
  createMemoryEmailQueue,
  createSqsEmailQueue,
  readEmailQueueSettings,
  type SqsSendPort,
} from "./email-queue.js";
import {
  createConfiguredEmailWorker,
  createEmailWorker,
  createMemoryEmailLedger,
  emailFailureKey,
  handleEmailQueueEvent,
} from "./email-worker.js";
import { renderEmailTemplate } from "./email-templates.js";
import { readSmtpConfig } from "./smtp-config.js";
import { welcomeEmailEligible } from "./welcome-email.js";

const config = {
  region: "us-east-1",
  userPoolId: "us-east-1_examplepool",
  appClientId: "exampleappclientid",
};

const job = {
  jobId: "email_job_1",
  recipient: "ada@example.com",
  templateId: "welcome",
  templateData: { displayName: "Ada" },
  createdAt: "2026-06-01T00:00:00.000Z",
  idempotencyKey: "welcome-ada-1",
};

test("email jobs accept the welcome contract and reject secrets and unknown templates", () => {
  assert.equal(emailJobSchema.safeParse(job).success, true);
  assert.equal(emailJobSchema.safeParse({ ...job, recipient: "not-an-email" }).success, false);
  assert.equal(
    emailJobSchema.safeParse({ ...job, password: "horse-battery-staple" }).success,
    false,
  );
  assert.equal(
    emailJobSchema.safeParse({
      ...job,
      templateData: { displayName: "Ada", recoveryCode: "123456" },
    }).success,
    false,
  );
  const rendered = renderEmailTemplate("verification", { displayName: "Ada" });
  assert.equal(rendered, "invalid_template");
  assert.equal(renderEmailTemplate("password_recovery", { code: "123456" }), "invalid_template");
  const welcome = renderEmailTemplate("welcome", { displayName: "Ada" });
  assert.notEqual(welcome, "invalid_template");
  if (welcome === "invalid_template" || welcome === "invalid_job") {
    return;
  }
  assert.equal(welcome.text.includes("123456"), false);
  assert.equal(welcome.text.includes("horse-battery-staple"), false);
});

test("the memory queue stores one job and a repeated key does not add another", async () => {
  const queue = createMemoryEmailQueue();
  const first = await queue.enqueue(job);
  assert.deepEqual(first, { ok: true, duplicate: false });
  const second = await queue.enqueue({ ...job, jobId: "email_job_2" });
  assert.deepEqual(second, { ok: true, duplicate: true });
  assert.equal(queue.jobs.length, 1);
  assert.equal(JSON.stringify(queue.jobs).includes("horse-battery-staple"), false);
  const invalid = await queue.enqueue({
    ...job,
    templateData: { displayName: "Ada", token: "abc" },
  });
  assert.deepEqual(invalid, { ok: false, retryable: false, code: "invalid_job" });
});

test("a queue failure can be retried and an SQS port is not called for an invalid job", async () => {
  const failing = createMemoryEmailQueue({ failures: 1 });
  const failed = await failing.enqueue(job);
  assert.deepEqual(failed, { ok: false, retryable: true, code: "queue_unavailable" });
  const retried = await failing.enqueue(job);
  assert.deepEqual(retried, { ok: true, duplicate: false });
  const sent: { fifo: boolean; body: string }[] = [];
  const port: SqsSendPort = {
    async send(input) {
      sent.push({ fifo: input.fifo, body: input.body });
      if (sent.length === 1) {
        throw new Error("smtp-password-must-not-leak");
      }
    },
  };
  const sqs = createSqsEmailQueue({
    queueUrl: "https://sqs.us-east-1.amazonaws.com/123456789012/brainarena-dev-email.fifo",
    port,
  });
  const firstSend = await sqs.enqueue(job);
  assert.equal(firstSend.ok, false);
  if (!firstSend.ok) {
    assert.equal(firstSend.retryable, true);
    assert.equal(JSON.stringify(firstSend).includes("smtp-password-must-not-leak"), false);
  }
  const secondSend = await sqs.enqueue(job);
  assert.deepEqual(secondSend, { ok: true, duplicate: false });
  assert.equal(sent[1]?.fifo, true);
  assert.equal(sent[1]?.body.includes("horse-battery-staple"), false);
  const again = await sqs.enqueue(job);
  assert.deepEqual(again, { ok: true, duplicate: true });
  assert.equal(sent.length, 2);
  const invalidJob = await sqs.enqueue({ ...job, recipient: "not-an-email" });
  assert.deepEqual(invalidJob, { ok: false, retryable: false, code: "invalid_job" });
  assert.equal(sent.length, 2);
  assert.equal(
    readEmailQueueSettings({
      BRAINARENA_EMAIL_QUEUE_URL: "https://example.com/queue",
      BRAINARENA_AWS_REGION: "us-east-1",
    }),
    null,
  );
});

test("the worker sends a welcome message once and retries only a transient failure", async () => {
  const sent: { to: string; text: string }[] = [];
  let mode: "transient" | "ok" = "transient";
  const ledger = createMemoryEmailLedger();
  const worker = createEmailWorker({
    from: "BrainArena <noreply@example.com>",
    ledger,
    transport: {
      async send(message) {
        if (mode === "transient") {
          mode = "ok";
          throw Object.assign(new Error("timeout"), { code: "ETIMEDOUT" });
        }
        sent.push({ to: message.to, text: message.text });
      },
    },
  });
  const lines = captureLogs();
  try {
    const first = await worker.handle(job);
    assert.deepEqual(first, { ok: false, retryable: true, code: "transient" });
    const second = await worker.handle(job);
    assert.deepEqual(second, { ok: true, duplicate: false });
    const third = await worker.handle(job);
    assert.deepEqual(third, { ok: true, duplicate: true });
  } finally {
    lines.restore();
  }
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.to, "ada@example.com");
  assert.equal(sent[0]?.text.includes("Ada"), true);
  assert.equal(lines.text.includes("ada@example.com"), false);
  assert.equal(lines.text.includes("horse-battery-staple"), false);
  const batch = await handleEmailQueueEvent(
    {
      Records: [
        { messageId: "m-1", body: JSON.stringify(job) },
        { messageId: "m-2", body: "{" },
      ],
    },
    worker,
  );
  assert.deepEqual(batch.batchItemFailures, []);
  const rejected = await ledger.read(emailFailureKey("m-2"));
  assert.equal(rejected?.status, "failed");
  assert.equal(rejected?.failureCode, "invalid_job");
  assert.equal(rejected?.templateId, "unknown");
  const delivered = await ledger.read(job.idempotencyKey);
  assert.equal(delivered?.status, "sent");
  assert.equal(JSON.stringify(rejected).includes("ada@example.com"), false);
});

test("a permanent delivery failure is not success and is not retried", async () => {
  let calls = 0;
  const ledger = createMemoryEmailLedger();
  const worker = createEmailWorker({
    from: "BrainArena <noreply@example.com>",
    ledger,
    transport: {
      async send() {
        calls += 1;
        throw Object.assign(new Error("mailbox unavailable"), { responseCode: 550 });
      },
    },
  });
  const first = await worker.handle({ ...job, idempotencyKey: "welcome-permanent" });
  assert.deepEqual(first, { ok: false, retryable: false, code: "permanent" });
  const second = await worker.handle({ ...job, idempotencyKey: "welcome-permanent" });
  assert.deepEqual(second, { ok: false, retryable: false, code: "permanent" });
  assert.equal(calls, 1);
  const stored = await ledger.read("welcome-permanent");
  assert.equal(stored?.status, "failed");
  assert.equal(stored?.failureCode, "permanent");
  assert.equal(stored?.jobId, job.jobId);
  assert.equal(stored?.templateId, "welcome");
  assert.notEqual(stored?.status, "sent");
  assert.equal(JSON.stringify(stored).includes("ada@example.com"), false);
  const batch = await handleEmailQueueEvent(
    {
      Records: [
        {
          messageId: "permanent-1",
          body: JSON.stringify({ ...job, idempotencyKey: "welcome-permanent" }),
        },
      ],
    },
    worker,
  );
  assert.deepEqual(batch.batchItemFailures, []);
});

test("missing SMTP configuration fails closed and does not echo the password", async () => {
  const ready = readSmtpConfig({
    BRAINARENA_SMTP_HOST: "smtp.example.com",
    BRAINARENA_SMTP_PORT: "587",
    BRAINARENA_SMTP_SECURE: "false",
    BRAINARENA_SMTP_USERNAME: "mailer",
    BRAINARENA_SMTP_PASSWORD: "local-only",
    BRAINARENA_SMTP_FROM: "noreply@example.com",
  });
  assert.equal(ready.ok, true);
  if (ready.ok) {
    assert.equal(ready.config.port, 587);
    assert.equal(ready.config.secure, false);
  }
  const missing = readSmtpConfig({ BRAINARENA_SMTP_PASSWORD: "super-secret-smtp" });
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.message, "Email delivery is not configured.");
    assert.equal(missing.message.includes("super-secret-smtp"), false);
  }
  const worker = createConfiguredEmailWorker({});
  const result = await worker.handle(job);
  assert.deepEqual(result, { ok: false, retryable: true, code: "not_configured" });
  const invalid = await createEmailWorker({
    from: "BrainArena <noreply@example.com>",
    ledger: createMemoryEmailLedger(),
    transport: { async send() {} },
  }).handle({ ...job, templateId: "verification" });
  assert.deepEqual(invalid, { ok: false, retryable: false, code: "invalid_template" });
});

test("logs drop authentication secrets", () => {
  const lines = captureLogs();
  try {
    logInfo("email_probe", {
      password: "horse-battery-staple",
      recipient: "ada@example.com",
      recoveryCode: "123456",
      templateId: "welcome",
    });
  } finally {
    lines.restore();
  }
  assert.equal(lines.text.includes("horse-battery-staple"), false);
  assert.equal(lines.text.includes("ada@example.com"), false);
  assert.equal(lines.text.includes("123456"), false);
  assert.equal(lines.text.includes("welcome"), true);
});

test("a welcome email is queued only after a new profile is stored", async () => {
  assert.equal(welcomeEmailEligible({ profileCreated: false }), false);
  assert.equal(welcomeEmailEligible({ profileCreated: true }), true);
  const queue = createMemoryEmailQueue();
  const harness = await listen(queue);
  try {
    const withoutEmail = harness.token({ sub: "subject-no-mail", email: "not-an-email" });
    const skipped = await createProfile(harness, withoutEmail, "profile-skip", "Noa");
    assert.equal(skipped.status, 201);
    assert.equal(queue.jobs.length, 0);
    const token = harness.token({ sub: "subject-ada", email: "ada@example.com" });
    const created = await createProfile(harness, token, "profile-ada", "Ada");
    assert.equal(created.status, 201);
    const body = (await created.json()) as { data: { displayName: string } };
    assert.equal(body.data.displayName, "Ada");
    assert.equal(JSON.stringify(body).includes("ada@example.com"), false);
    assert.equal(JSON.stringify(body).includes("created"), false);
    assert.equal(queue.jobs.length, 1);
    assert.equal(queue.jobs[0]?.templateId, "welcome");
    assert.equal(queue.jobs[0]?.recipient, "ada@example.com");
    assert.equal(queue.jobs[0]?.idempotencyKey, "profile-ada");
    assert.equal(queue.jobs[0]?.templateData["displayName"], "Ada");
    const replay = await createProfile(harness, token, "profile-ada", "Ada");
    assert.equal(replay.status, 201);
    assert.equal(queue.jobs.length, 1);
    const renamed = await createProfile(harness, token, "profile-ada-2", "Ada Renamed");
    assert.equal(renamed.status, 409);
    assert.equal(queue.jobs.length, 1);
  } finally {
    await close(harness.server);
  }
});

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

async function listen(queue: ReturnType<typeof createMemoryEmailQueue>) {
  const clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };
  const fixture = createTokenFixture(config);
  const verifier = createCognitoAccessTokenVerifier({ config, jwks: fixture.jwks, clock });
  const server = startServer(
    0,
    "127.0.0.1",
    createApplication({ clock, verifier, emailQueue: queue }),
  );
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  return {
    server,
    base: `http://127.0.0.1:${address.port}`,
    token(overrides: { sub: string; email: string }) {
      return fixture.sign(
        fixture.accessClaims({
          sub: overrides.sub,
          email: overrides.email,
          email_verified: true,
          origin_jti: `origin-${overrides.sub}`,
        }),
      );
    },
  };
}

function createProfile(harness: { base: string }, token: string, key: string, displayName: string) {
  return fetch(`${harness.base}/players`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      "idempotency-key": key,
    },
    body: JSON.stringify({
      displayName,
      ageCategory: "18+",
      countryCode: "IN",
      guestSessionId: null,
      idempotencyKey: key,
    }),
  });
}

function close(server: { close: (callback: () => void) => void }): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => {
      resolve();
    });
  });
}
