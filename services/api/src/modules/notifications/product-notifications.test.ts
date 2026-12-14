import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryAdapters } from "../../adapters/memory.js";
import { createDynamoAdapters } from "../../adapters/dynamodb/repositories.js";
import { createMemoryDynamoPort } from "../../adapters/dynamodb/memory-port.js";
import { disconnectedCognitoRefreshSessionPort } from "../../auth/cognito-refresh-revocation.js";
import { createPlayerIdentityService } from "../identity/player-identity-service.js";
import { createDeviceSessionService } from "../players/device-session-service.js";
import { createMemoryPushQueue, type PushQueue } from "./push-queue.js";
import {
  mapProductEvent,
  newDeviceSummary,
  securityJobId,
  securityPublicationKey,
  type ProductEvent,
} from "./product-notifications.js";

const nowIso = "2026-06-01T23:30:00.000Z";
const origin = "origin-session-ada";
const address = "ada@example.com";

test("only a stored profile and a new device session become notification jobs", () => {
  const welcome = mapProductEvent({
    kind: "profile_created",
    created: true,
    recover: false,
    recipient: address,
    displayName: "Ada",
    idempotencyKey: "profile-event-1",
    jobId: "email_1",
    createdAt: nowIso,
  });
  assert.equal(welcome.channel, "email");
  if (welcome.channel === "email") {
    assert.equal(welcome.job.templateId, "welcome");
    assert.deepEqual(welcome.job.templateData, { displayName: "Ada" });
    assert.equal(welcome.job.idempotencyKey, "profile-event-1");
  }
  const skipped = mapProductEvent({
    kind: "profile_created",
    created: false,
    recover: false,
    recipient: address,
    displayName: "Ada",
    idempotencyKey: "profile-event-2",
    jobId: "email_2",
    createdAt: nowIso,
  });
  assert.deepEqual(skipped, { channel: "none", code: "profile_not_created" });
  const key = securityPublicationKey("player-1", origin);
  assert.equal(securityPublicationKey("player-1", origin), key);
  assert.equal(key.includes(origin), false);
  const security = mapProductEvent({
    kind: "device_session_created",
    playerId: "player-1",
    publicationKey: key,
    createdAt: nowIso,
    jobId: securityJobId(key),
  });
  assert.equal(security.channel, "push");
  if (security.channel === "push") {
    assert.equal(security.job.category, "security");
    assert.equal(security.job.templateId, "security_alert");
    assert.deepEqual(security.job.templateData, { summary: newDeviceSummary });
    assert.equal(security.job.idempotencyKey, key);
    assert.equal(JSON.stringify(security.job).includes(origin), false);
    assert.equal(JSON.stringify(security.job).includes(address), false);
  }
  assert.equal(refusal({ kind: "achievement_award" }), "achievement_unconfigured");
  assert.equal(refusal({ kind: "daily_assignment" }), "daily_unassigned");
  assert.equal(refusal({ kind: "password_change" }), "preview_only");
  assert.equal(refusal({ kind: "promotional" }), "promotional_unconfigured");
  assert.equal(refusal({ kind: "guest" }), "guest_not_permitted");
  assert.equal(refusal({ kind: "unpublished_challenge" }), "unpublished");
  assert.equal(refusal({ kind: "engagement" }), "engagement_unconfigured");
});

test("a failed session write does not enqueue a security push", async () => {
  const adapters = createMemoryAdapters();
  const clock = { nowIso: () => nowIso };
  const identity = createPlayerIdentityService({
    players: adapters.players,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids: { next: (prefix) => `${prefix}_1` },
  });
  const registered = await identity.register({
    identity: { subject: "subject-ada", emailVerified: true, email: address },
    request: {
      displayName: "Ada",
      ageCategory: "18+",
      countryCode: "IN",
      guestSessionId: null,
      idempotencyKey: "profile-event-1",
    },
    idempotencyKey: "profile-event-1",
    untrusted: {},
  });
  assert.equal(registered.ok, true);
  const push = createMemoryPushQueue();
  const devices = createDeviceSessionService({
    players: adapters.players,
    devices: {
      ...adapters.devices,
      async commitCreated() {
        throw new Error("unavailable");
      },
    },
    audit: adapters.audit,
    clock,
    cognito: disconnectedCognitoRefreshSessionPort(),
    pushQueue: push,
  });
  await assert.rejects(
    () => devices.admit({ subject: "subject-ada", emailVerified: true, originJti: origin }),
    /unavailable/,
  );
  assert.equal(push.jobs.length, 0);
});

test("a new device session and its intent commit together", async () => {
  const port = createMemoryDynamoPort();
  const adapters = createDynamoAdapters({ port, tableName: "brainarena-test-app" });
  const session = {
    id: origin,
    playerId: "player-1",
    createdAt: nowIso,
    lastActiveAt: nowIso,
    absoluteExpiresAt: "2026-07-01T23:30:00.000Z",
    revokedAt: null,
  };
  const key = securityPublicationKey(session.playerId, session.id);
  assert.equal(await adapters.devices.commitCreated(session, key), "created");
  assert.equal(await adapters.devices.commitCreated(session, key), "present");
  assert.equal(await adapters.devices.publication(session.playerId, key), "pending");
  const notice = port.inspect().find((item) => item.entity === "notification_intent");
  assert.ok(notice);
  assert.equal(JSON.stringify(notice).includes(origin), false);
  assert.equal(notice.channel, "push");
  const listed = await adapters.devices.listForPlayer(session.playerId);
  assert.equal(listed.items.length, 1);
  assert.equal(listed.items[0]?.id, origin);
});

test("a pending security intent is retried when a queue is available and is not sent twice", async () => {
  const adapters = createMemoryAdapters();
  const clock = { nowIso: () => nowIso };
  const identity = createPlayerIdentityService({
    players: adapters.players,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids: { next: (prefix) => `${prefix}_1` },
  });
  const registered = await identity.register({
    identity: { subject: "subject-ada", emailVerified: true, email: address },
    request: {
      displayName: "Ada",
      ageCategory: "18+",
      countryCode: "IN",
      guestSessionId: null,
      idempotencyKey: "profile-event-1",
    },
    idempotencyKey: "profile-event-1",
    untrusted: {},
  });
  assert.equal(registered.ok, true);
  if (!registered.ok) {
    return;
  }
  const playerId = registered.data.playerId;
  const key = securityPublicationKey(playerId, origin);
  const identityToken = { subject: "subject-ada", emailVerified: true, originJti: origin };
  const unavailable = sessions(adapters, null);
  const created = await unavailable.admit(identityToken);
  assert.equal(created.ok, true);
  assert.equal(await adapters.devices.publication(playerId, key), "pending");

  const stored = createMemoryPushQueue({ failures: 1 });
  let calls = 0;
  const queue: PushQueue = {
    async enqueue(job) {
      calls += 1;
      return stored.enqueue(job);
    },
  };
  const retry = sessions(adapters, queue);
  const failedRetry = await retry.admit(identityToken);
  assert.equal(failedRetry.ok, true);
  assert.equal(stored.jobs.length, 0);
  assert.equal(calls, 1);
  assert.equal(await adapters.devices.publication(playerId, key), "pending");

  const recovered = await retry.admit(identityToken);
  assert.equal(recovered.ok, true);
  assert.equal(stored.jobs.length, 1);
  assert.equal(stored.jobs[0]?.idempotencyKey, key);
  assert.equal(stored.jobs[0]?.jobId, securityJobId(key));
  assert.equal(stored.jobs[0]?.category, "security");
  assert.equal(stored.jobs[0]?.templateId, "security_alert");
  assert.deepEqual(stored.jobs[0]?.templateData, { summary: newDeviceSummary });
  assert.equal(JSON.stringify(stored.jobs).includes(origin), false);
  assert.equal(await adapters.devices.publication(playerId, key), "queued");
  const acceptedCalls = calls;

  const repeated = await retry.admit(identityToken);
  assert.equal(repeated.ok, true);
  const restarted = sessions(adapters, queue);
  const afterRestart = await restarted.admit(identityToken);
  assert.equal(afterRestart.ok, true);
  assert.equal(stored.jobs.length, 1);
  assert.equal(stored.jobs[0]?.idempotencyKey, key);
  assert.equal(calls, acceptedCalls);
});

function sessions(adapters: ReturnType<typeof createMemoryAdapters>, pushQueue: PushQueue | null) {
  return createDeviceSessionService({
    players: adapters.players,
    devices: adapters.devices,
    audit: adapters.audit,
    clock: { nowIso: () => nowIso },
    cognito: disconnectedCognitoRefreshSessionPort(),
    pushQueue,
  });
}

function refusal(event: ProductEvent): string {
  const mapped = mapProductEvent(event);
  assert.equal(mapped.channel, "none");
  return mapped.channel === "none" ? mapped.code : "";
}
