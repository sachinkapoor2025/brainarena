import assert from "node:assert/strict";
import test from "node:test";
import type { PushNotificationJob } from "@brainarena/shared-types";
import type { SqsSendPort } from "./email-queue.js";
import { createMemoryPushQueue, createSqsPushQueue, readPushQueueSettings } from "./push-queue.js";

const job: PushNotificationJob = {
  jobId: "push_job_1",
  playerId: "player-1",
  category: "security",
  templateId: "security_alert",
  templateData: { summary: "A saved case is ready." },
  createdAt: "2026-06-01T12:00:00.000Z",
  idempotencyKey: "push-job-key-1",
};

const queueUrl = "https://sqs.us-east-1.amazonaws.com/123456789012/brainarena-dev-push.fifo";

test("a push job is validated before it is enqueued and a key is kept once", async () => {
  const queue = createMemoryPushQueue();
  const first = await queue.enqueue(job);
  assert.deepEqual(first, { ok: true, duplicate: false });
  const second = await queue.enqueue({ ...job, jobId: "push_job_2" });
  assert.deepEqual(second, { ok: true, duplicate: true });
  assert.equal(queue.jobs.length, 1);
  const invalid = await queue.enqueue({
    ...job,
    idempotencyKey: "push-job-key-2",
    templateData: { summary: "A saved case is ready.", token: "ExponentPushToken[secret]" },
  });
  assert.deepEqual(invalid, { ok: false, retryable: false, code: "invalid_job" });
  assert.equal(queue.jobs.length, 1);
  assert.equal(JSON.stringify(queue.jobs).includes("ExponentPushToken"), false);
});

test("a queue failure can be retried and an invalid job never reaches SQS", async () => {
  const failing = createMemoryPushQueue({ failures: 1 });
  const failed = await failing.enqueue(job);
  assert.deepEqual(failed, { ok: false, retryable: true, code: "queue_unavailable" });
  const retried = await failing.enqueue(job);
  assert.deepEqual(retried, { ok: true, duplicate: false });
  const sent: { fifo: boolean; groupId?: string; deduplicationId: string }[] = [];
  const port: SqsSendPort = {
    async send(input) {
      sent.push({
        fifo: input.fifo,
        groupId: input.groupId,
        deduplicationId: input.deduplicationId,
      });
      if (sent.length === 1) {
        throw new Error("provider-secret-must-not-leak");
      }
    },
  };
  const sqs = createSqsPushQueue({ queueUrl, port });
  const firstSend = await sqs.enqueue(job);
  assert.equal(firstSend.ok, false);
  if (!firstSend.ok) {
    assert.equal(firstSend.code, "queue_unavailable");
    assert.equal(firstSend.retryable, true);
    assert.equal(JSON.stringify(firstSend).includes("provider-secret-must-not-leak"), false);
  }
  const secondSend = await sqs.enqueue(job);
  assert.deepEqual(secondSend, { ok: true, duplicate: false });
  assert.equal(sent[1]?.fifo, true);
  assert.equal(sent[1]?.groupId, "push");
  assert.equal(sent[1]?.deduplicationId, job.idempotencyKey);
  const again = await sqs.enqueue(job);
  assert.deepEqual(again, { ok: true, duplicate: true });
  assert.equal(sent.length, 2);
  const invalidJob = await sqs.enqueue({
    ...job,
    idempotencyKey: "push-job-key-9",
    templateData: { summary: "Ready.", password: "horse-battery-staple" },
  });
  assert.deepEqual(invalidJob, { ok: false, retryable: false, code: "invalid_job" });
  assert.equal(sent.length, 2);
});

test("push queue settings fail closed unless the URL and region are both valid", () => {
  assert.equal(readPushQueueSettings({}), null);
  assert.equal(
    readPushQueueSettings({
      BRAINARENA_PUSH_QUEUE_URL: queueUrl,
      BRAINARENA_AWS_REGION: "not-a-region",
    }),
    null,
  );
  assert.deepEqual(
    readPushQueueSettings({
      BRAINARENA_PUSH_QUEUE_URL: queueUrl,
      BRAINARENA_AWS_REGION: "us-east-1",
    }),
    { queueUrl, region: "us-east-1" },
  );
});
