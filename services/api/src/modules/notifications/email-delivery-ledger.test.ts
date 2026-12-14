import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryDynamoPort } from "../../adapters/dynamodb/memory-port.js";
import type { DynamoPort } from "../../adapters/dynamodb/port.js";
import type { Clock } from "../clock.js";
import type { EmailTransport } from "./smtp-transport.js";
import {
  createDynamoEmailLedger,
  createEmailWorker,
  EMAIL_CLAIM_LEASE_MS,
  emailFailureKey,
  handleEmailQueueEvent,
  type EmailDeliveryLedger,
} from "./email-worker.js";

const from = "BrainArena <noreply@example.com>";
const tableName = "brainarena-test-app";

const job = {
  jobId: "email_job_1",
  recipient: "ada@example.com",
  templateId: "welcome",
  templateData: { displayName: "Ada" },
  createdAt: "2026-06-01T00:00:00.000Z",
  idempotencyKey: "welcome-ada-1",
};

const claim = {
  idempotencyKey: job.idempotencyKey,
  jobId: job.jobId,
  templateId: job.templateId,
};

test("two ledger instances cannot both claim one job", async () => {
  const { ledger } = shared();
  const [left, right] = await Promise.all([ledger().claim(claim), ledger().claim(claim)]);
  const outcomes = [left.outcome, right.outcome].sort();
  assert.deepEqual(outcomes, ["in_progress", "started"]);
  const stored = await ledger().read(job.idempotencyKey);
  assert.equal(stored?.status, "sending");
  const winner = left.outcome === "started" ? left : right;
  assert.equal(winner.outcome, "started");
  if (winner.outcome === "started") {
    assert.equal(stored?.claimId, winner.claimId);
  }
});

test("two worker instances send one welcome and a new instance does not send it again", async () => {
  const { ledger, port } = shared();
  let sends = 0;
  let release = (): void => {};
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const transport = {
    async send() {
      sends += 1;
      if (sends === 1) {
        await hold;
      }
    },
  };
  const pending = Promise.all([
    worker(ledger(), transport).handle(job),
    worker(ledger(), transport).handle(job),
  ]);
  for (let attempt = 0; attempt < 20 && sends === 0; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  release();
  const results = await pending;
  assert.equal(sends, 1);
  assert.equal(results.filter((result) => result.ok && result.duplicate === false).length, 1);
  const stored = await ledger().read(job.idempotencyKey);
  assert.equal(stored?.status, "sent");
  assert.equal(JSON.stringify(stored).includes("ada@example.com"), false);
  assert.equal(JSON.stringify(port.inspect()).includes("ada@example.com"), false);
  assert.equal(
    port.inspect().some((item) => item.entity === "email_delivery" && "ttl" in item),
    false,
  );
  const replay = await worker(ledger(), transport).handle(job);
  assert.deepEqual(replay, { ok: true, duplicate: true });
  assert.equal(sends, 1);
  assert.equal((await ledger().read(job.idempotencyKey))?.status, "sent");
});

test("a transient failure can be retried by a new worker and is not marked sent", async () => {
  const { ledger } = shared();
  let fail = true;
  let sends = 0;
  const transport = {
    async send() {
      if (fail) {
        fail = false;
        throw Object.assign(new Error("timeout"), { code: "ETIMEDOUT" });
      }
      sends += 1;
    },
  };
  const first = await worker(ledger(), transport).handle(job);
  assert.deepEqual(first, { ok: false, retryable: true, code: "transient" });
  assert.equal((await ledger().read(job.idempotencyKey))?.status, "open");
  const second = await worker(ledger(), transport).handle(job);
  assert.deepEqual(second, { ok: true, duplicate: false });
  assert.equal(sends, 1);
  assert.equal((await ledger().read(job.idempotencyKey))?.status, "sent");
});

test("an interrupted claim is not sent until the lease expires", async () => {
  let now = "2026-06-01T00:00:00.000Z";
  const clock: Clock = { nowIso: () => now };
  const { ledger } = shared(clock);
  const held = await ledger().claim(claim);
  assert.equal(held.outcome, "started");
  let sends = 0;
  const transport = {
    async send() {
      sends += 1;
    },
  };
  const during = await worker(ledger(), transport).handle(job);
  assert.deepEqual(during, { ok: false, retryable: true, code: "in_progress" });
  assert.equal(sends, 0);
  assert.equal((await ledger().read(job.idempotencyKey))?.status, "sending");
  const response = await handleEmailQueueEvent(
    { Records: [{ messageId: "inflight-1", body: JSON.stringify(job) }] },
    worker(ledger(), transport),
  );
  assert.deepEqual(response.batchItemFailures, [{ itemIdentifier: "inflight-1" }]);
  assert.equal(sends, 0);
  now = new Date(Date.parse(now) + EMAIL_CLAIM_LEASE_MS).toISOString();
  const after = await worker(ledger(), transport).handle(job);
  assert.deepEqual(after, { ok: true, duplicate: false });
  assert.equal(sends, 1);
  assert.equal((await ledger().read(job.idempotencyKey))?.status, "sent");
});

test("a permanent failure is kept and a later instance does not report it delivered", async () => {
  const { ledger } = shared();
  let sends = 0;
  const transport = {
    async send() {
      sends += 1;
      throw Object.assign(new Error("mailbox unavailable"), { responseCode: 550 });
    },
  };
  const lines = captureLogs();
  let first: Awaited<ReturnType<ReturnType<typeof worker>["handle"]>>;
  try {
    first = await worker(ledger(), transport).handle(job);
  } finally {
    lines.restore();
  }
  assert.deepEqual(first, { ok: false, retryable: false, code: "permanent" });
  assert.equal(lines.text.includes("ada@example.com"), false);
  const stored = await ledger().read(job.idempotencyKey);
  assert.equal(stored?.status, "failed");
  assert.equal(stored?.failureCode, "permanent");
  assert.equal(stored?.jobId, job.jobId);
  assert.equal(stored?.templateId, "welcome");
  assert.equal(JSON.stringify(stored).includes("ada@example.com"), false);
  const replay = await worker(ledger(), transport).handle(job);
  assert.deepEqual(replay, { ok: false, retryable: false, code: "permanent" });
  assert.equal(sends, 1);
  assert.equal((await ledger().read(job.idempotencyKey))?.status, "failed");
  const batch = await handleEmailQueueEvent(
    { Records: [{ messageId: "permanent-row", body: JSON.stringify(job) }] },
    worker(ledger(), transport),
  );
  assert.deepEqual(batch.batchItemFailures, []);
  assert.equal((await ledger().read(job.idempotencyKey))?.status, "failed");
});

test("an invalid message keeps a failure id and drops the body", async () => {
  const { ledger } = shared();
  const lines = captureLogs();
  let response: Awaited<ReturnType<typeof handleEmailQueueEvent>>;
  try {
    response = await handleEmailQueueEvent(
      {
        Records: [
          {
            messageId: "msg-bad",
            body: JSON.stringify({
              recipient: "ada@example.com",
              password: "horse-battery-staple",
            }),
          },
        ],
      },
      worker(ledger(), { async send() {} }),
    );
  } finally {
    lines.restore();
  }
  assert.deepEqual(response.batchItemFailures, []);
  const stored = await ledger().read(emailFailureKey("msg-bad"));
  assert.equal(stored?.status, "failed");
  assert.equal(stored?.failureCode, "invalid_job");
  assert.equal(stored?.jobId, emailFailureKey("msg-bad"));
  const text = JSON.stringify(stored);
  assert.equal(text.includes("ada@example.com"), false);
  assert.equal(text.includes("horse-battery-staple"), false);
  assert.equal(lines.text.includes("ada@example.com"), false);
  assert.equal(lines.text.includes("horse-battery-staple"), false);
  const again = await ledger().read(emailFailureKey("msg-bad"));
  assert.equal(again?.status, "failed");
});

test("a permanent failure stays retryable when the failure row cannot be written", async () => {
  const base = createMemoryDynamoPort();
  const port = failingFailurePut(base);
  const ledger = createDynamoEmailLedger({ port, tableName });
  const lines = captureLogs();
  let result: Awaited<ReturnType<ReturnType<typeof worker>["handle"]>>;
  try {
    result = await worker(ledger, {
      async send() {
        throw Object.assign(new Error("mailbox unavailable"), { responseCode: 550 });
      },
    }).handle(job);
  } finally {
    lines.restore();
  }
  assert.deepEqual(result, { ok: false, retryable: true, code: "transient" });
  assert.equal(lines.text.includes("table-unavailable"), false);
  assert.equal(lines.text.includes("ada@example.com"), false);
  const stored = await ledger.read(job.idempotencyKey);
  assert.equal(stored?.status, "sending");
  assert.notEqual(stored?.status, "sent");
  const batch = await handleEmailQueueEvent(
    { Records: [{ messageId: "keep-1", body: JSON.stringify(job) }] },
    worker(ledger, {
      async send() {
        throw Object.assign(new Error("mailbox unavailable"), { responseCode: 550 });
      },
    }),
  );
  assert.deepEqual(batch.batchItemFailures, [{ itemIdentifier: "keep-1" }]);
  assert.notEqual((await ledger.read(job.idempotencyKey))?.status, "sent");
});

function shared(clock?: Clock): {
  readonly port: ReturnType<typeof createMemoryDynamoPort>;
  readonly ledger: () => EmailDeliveryLedger;
} {
  const port = createMemoryDynamoPort();
  return {
    port,
    ledger: () => createDynamoEmailLedger({ port, tableName, clock }),
  };
}

function worker(ledger: EmailDeliveryLedger, transport: EmailTransport) {
  return createEmailWorker({ from, ledger, transport });
}

function failingFailurePut(base: DynamoPort): DynamoPort {
  return {
    get: (input) => base.get(input),
    query: (input) => base.query(input),
    transactWrite: (input) => base.transactWrite(input),
    async put(input) {
      if (input.item.status === "failed") {
        throw new Error("table-unavailable");
      }
      await base.put(input);
    },
  };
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
