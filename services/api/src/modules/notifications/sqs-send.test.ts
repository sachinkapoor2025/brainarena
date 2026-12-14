import assert from "node:assert/strict";
import test from "node:test";
import type { EmailJob } from "@brainarena/shared-types";
import { createSqsEmailQueue, type SqsSendPort } from "./email-queue.js";
import { createSqsPushQueue } from "./push-queue.js";
import { sqsFifoAttributes } from "./sqs-send.js";

const emailJob: EmailJob = {
  jobId: "email_job_1",
  recipient: "ada@example.com",
  templateId: "welcome",
  templateData: { displayName: "Ada" },
  createdAt: "2026-06-01T00:00:00.000Z",
  idempotencyKey: "welcome-ada-1",
};

const pushJob = {
  jobId: "push_job_1",
  playerId: "player-1",
  category: "security" as const,
  templateId: "security_alert",
  templateData: { summary: "A saved case is ready." },
  createdAt: "2026-06-01T12:00:00.000Z",
  idempotencyKey: "push-job-key-1",
};

test("FIFO sends set MessageGroupId and MessageDeduplicationId and a failed send can be retried once", async () => {
  const emailUrl = "https://sqs.us-east-1.amazonaws.com/123456789012/brainarena-dev-email.fifo";
  const pushUrl = "https://sqs.us-east-1.amazonaws.com/123456789012/brainarena-dev-push.fifo";
  const emailCalls: Parameters<SqsSendPort["send"]>[0][] = [];
  const pushCalls: Parameters<SqsSendPort["send"]>[0][] = [];
  const email = createSqsEmailQueue({
    queueUrl: emailUrl,
    port: {
      async send(input) {
        emailCalls.push(input);
        if (emailCalls.length === 1) {
          throw new Error("temporary");
        }
      },
    },
  });
  const push = createSqsPushQueue({
    queueUrl: pushUrl,
    port: {
      async send(input) {
        pushCalls.push(input);
        if (pushCalls.length === 1) {
          throw new Error("temporary");
        }
      },
    },
  });

  assert.equal((await email.enqueue(emailJob)).ok, false);
  assert.deepEqual(await email.enqueue(emailJob), { ok: true, duplicate: false });
  assert.deepEqual(await email.enqueue(emailJob), { ok: true, duplicate: true });
  assert.equal(emailCalls.length, 2);
  assert.deepEqual(sqsFifoAttributes(emailCalls[0]!), {
    MessageDeduplicationId: "welcome-ada-1",
    MessageGroupId: "email",
  });
  assert.deepEqual(sqsFifoAttributes(emailCalls[1]!), sqsFifoAttributes(emailCalls[0]!));

  assert.equal((await push.enqueue(pushJob)).ok, false);
  assert.deepEqual(await push.enqueue(pushJob), { ok: true, duplicate: false });
  assert.deepEqual(await push.enqueue(pushJob), { ok: true, duplicate: true });
  assert.equal(pushCalls.length, 2);
  assert.deepEqual(sqsFifoAttributes(pushCalls[0]!), {
    MessageDeduplicationId: "push-job-key-1",
    MessageGroupId: "push",
  });
  assert.deepEqual(sqsFifoAttributes(pushCalls[1]!), sqsFifoAttributes(pushCalls[0]!));

  assert.deepEqual(
    sqsFifoAttributes({
      fifo: false,
      deduplicationId: emailJob.idempotencyKey,
      groupId: "email",
    }),
    {},
  );
});
