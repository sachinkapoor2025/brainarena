import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createMemoryAdapters } from "../../adapters/memory.js";
import { createApplication } from "../../app.js";
import { createCognitoAccessTokenVerifier } from "../../auth/access-token-verifier.js";
import { createTokenFixture } from "../../auth/token-fixture.js";
import { logInfo } from "../../logging/log.js";
import { startServer } from "../../server.js";
import { createOperationsService } from "../operations/operations-service.js";
import { createMemoryEmailQueue, type EmailQueue } from "./email-queue.js";
import { decidePushDelivery } from "./push-policy.js";
import { createMemoryPushQueue, type PushQueue } from "./push-queue.js";
import { securityJobId, securityPublicationKey } from "./product-notifications.js";

const config = {
  region: "us-east-1",
  userPoolId: "us-east-1_examplepool",
  appClientId: "exampleappclientid",
};
const nowIso = "2026-06-01T23:30:00.000Z";
const origin = "origin-session-ada";
const address = "ada@example.com";

test("profile creation and a later sign-in session use separate queues", async () => {
  const email = createMemoryEmailQueue();
  const push = createMemoryPushQueue();
  const lines = captureLogs();
  const harness = await listen(email, push);
  try {
    const rejected = await createProfile(harness, harness.token(false), "profile-event-1", "A");
    assert.notEqual(rejected.status, 201);
    assert.equal(email.jobs.length, 0);
    assert.equal(push.jobs.length, 0);
    const created = await createProfile(harness, harness.token(false), "profile-event-1", "Ada");
    assert.equal(created.status, 201);
    const profile = (await created.json()) as { data: { playerId: string; displayName: string } };
    assert.equal(profile.data.displayName, "Ada");
    assert.equal(email.jobs.length, 1);
    assert.equal(email.jobs[0]?.templateId, "welcome");
    assert.equal(email.jobs[0]?.idempotencyKey, "profile-event-1");
    assert.equal(email.jobs[0]?.recipient, address);
    assert.deepEqual(email.jobs[0]?.templateData, { displayName: "Ada" });
    assert.equal(push.jobs.length, 0);
    const replay = await createProfile(harness, harness.token(false), "profile-event-1", "Ada");
    assert.equal(replay.status, 201);
    assert.equal(email.jobs.length, 1);
    assert.equal(email.jobs[0]?.idempotencyKey, "profile-event-1");
    const otherKey = await createProfile(harness, harness.token(false), "profile-event-2", "Ada");
    assert.equal(otherKey.status, 201);
    assert.equal(email.jobs.length, 1);
    const preferences = await fetch(`${harness.base}/players/me/notification-preferences`, {
      method: "PATCH",
      headers: {
        authorization: `Bearer ${harness.token(false)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        engagement: false,
        dailyCase: false,
        promotionalEmail: true,
        quietHours: { enabled: true, start: "22:00", end: "07:00", timeZone: "UTC" },
      }),
    });
    assert.equal(preferences.status, 200);
    const preferenceBody = (await preferences.json()) as {
      data: {
        engagement: boolean;
        promotionalEmail: boolean;
        quietHours: { enabled: boolean; timeZone: string };
      };
    };
    assert.equal(
      decidePushDelivery({
        category: "security",
        preferences: {
          engagement: preferenceBody.data.engagement,
          dailyCase: false,
          promotionalEmail: preferenceBody.data.promotionalEmail,
          quietHours: {
            enabled: true,
            start: "22:00",
            end: "07:00",
            timeZone: preferenceBody.data.quietHours.timeZone,
          },
        },
        utcMinuteOfDay: 23 * 60 + 30,
      }),
      "deliver",
    );
    const daily = await fetch(`${harness.base}/daily`);
    assert.equal(daily.status, 200);
    const guest = await fetch(`${harness.base}/guest-sessions`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "guest-event-1" },
      body: "{}",
    });
    assert.equal(guest.status, 201);
    const award = await fetch(`${harness.base}/players/me/achievements`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(false)}`,
        "content-type": "application/json",
      },
      body: "{}",
    });
    assert.notEqual(award.status, 201);
    assert.equal(email.jobs.length, 1);
    assert.equal(push.jobs.length, 0);
    const signedIn = await fetch(`${harness.base}/players/me`, {
      headers: { authorization: `Bearer ${harness.token(true)}` },
    });
    assert.equal(signedIn.status, 200);
    assert.equal(push.jobs.length, 1);
    const publicationKey = securityPublicationKey(profile.data.playerId, origin);
    assert.equal(push.jobs[0]?.category, "security");
    assert.equal(push.jobs[0]?.templateId, "security_alert");
    assert.equal(push.jobs[0]?.idempotencyKey, publicationKey);
    assert.equal(push.jobs[0]?.jobId, securityJobId(publicationKey));
    assert.equal(JSON.stringify(push.jobs).includes(origin), false);
    assert.equal(JSON.stringify(push.jobs).includes(address), false);
    assert.equal(JSON.stringify(email.jobs).includes("password"), false);
    const repeated = await fetch(`${harness.base}/players/me`, {
      headers: { authorization: `Bearer ${harness.token(true)}` },
    });
    assert.equal(repeated.status, 200);
    assert.equal(push.jobs.length, 1);
    assert.equal(push.jobs[0]?.idempotencyKey, publicationKey);
    assert.equal(email.jobs.length, 1);
  } finally {
    lines.restore();
    await close(harness.server);
  }
  assert.equal(lines.text.includes(address), false);
  assert.equal(lines.text.includes(origin), false);
  assert.equal(lines.text.includes("horse-battery-staple"), false);
});

test("a queue failure after commit can be retried with the same key", async () => {
  const email = createMemoryEmailQueue({ failures: 1 });
  const push = createMemoryPushQueue({ failures: 1 });
  const harness = await listen(email, push);
  try {
    const created = await createProfile(harness, harness.token(false), "profile-event-1", "Ada");
    assert.equal(created.status, 201);
    assert.equal(email.jobs.length, 0);
    const replay = await createProfile(harness, harness.token(false), "profile-event-1", "Ada");
    assert.equal(replay.status, 201);
    assert.equal(email.jobs.length, 1);
    assert.equal(email.jobs[0]?.idempotencyKey, "profile-event-1");
    const profile = (await created.json()) as { data: { playerId: string } };
    const firstSession = await fetch(`${harness.base}/players/me`, {
      headers: { authorization: `Bearer ${harness.token(true)}` },
    });
    assert.equal(firstSession.status, 200);
    assert.equal(push.jobs.length, 0);
    const recovered = await fetch(`${harness.base}/players/me`, {
      headers: { authorization: `Bearer ${harness.token(true)}` },
    });
    assert.equal(recovered.status, 200);
    assert.equal(push.jobs.length, 1);
    assert.equal(
      push.jobs[0]?.idempotencyKey,
      securityPublicationKey(profile.data.playerId, origin),
    );
  } finally {
    await close(harness.server);
  }
});

test("a later process recovers the same welcome and the pending security intent once", async () => {
  const adapters = createMemoryAdapters();
  const absent = await listen(null, null, adapters);
  const stored = { playerId: "", publicationKey: "" };
  try {
    const created = await createProfile(absent, absent.token(false), "profile-event-1", "Ada");
    assert.equal(created.status, 201);
    const profile = (await created.json()) as { data: { playerId: string } };
    stored.playerId = profile.data.playerId;
    const session = await fetch(`${absent.base}/players/me`, {
      headers: { authorization: `Bearer ${absent.token(true)}` },
    });
    assert.equal(session.status, 200);
    stored.publicationKey = securityPublicationKey(stored.playerId, origin);
    assert.equal(
      await adapters.devices.publication(stored.playerId, stored.publicationKey),
      "pending",
    );
  } finally {
    await close(absent.server);
  }
  const email = createMemoryEmailQueue();
  const push = createMemoryPushQueue();
  const present = await listen(email, push, adapters);
  try {
    const replay = await createProfile(present, present.token(false), "profile-event-1", "Ada");
    assert.equal(replay.status, 201);
    assert.equal(email.jobs.length, 1);
    assert.equal(email.jobs[0]?.idempotencyKey, "profile-event-1");
    assert.equal(email.jobs[0]?.templateId, "welcome");
    const otherKey = await createProfile(present, present.token(false), "profile-event-2", "Ada");
    assert.equal(otherKey.status, 201);
    assert.equal(email.jobs.length, 1);
    const admitted = await fetch(`${present.base}/players/me`, {
      headers: { authorization: `Bearer ${present.token(true)}` },
    });
    assert.equal(admitted.status, 200);
    assert.equal(push.jobs.length, 1);
    assert.equal(push.jobs[0]?.idempotencyKey, stored.publicationKey);
    assert.equal(push.jobs[0]?.jobId, securityJobId(stored.publicationKey));
    assert.equal(
      await adapters.devices.publication(stored.playerId, stored.publicationKey),
      "queued",
    );
    const repeated = await fetch(`${present.base}/players/me`, {
      headers: { authorization: `Bearer ${present.token(true)}` },
    });
    assert.equal(repeated.status, 200);
    assert.equal(push.jobs.length, 1);
    assert.equal(email.jobs.length, 1);
    const operations = createOperationsService().snapshot(
      { subject: "ops-1", role: "operations_manager" },
      {},
    );
    assert.equal(operations.ok, true);
    if (!operations.ok) {
      return;
    }
    assert.equal(operations.data.email.available, false);
    assert.equal(operations.data.notifications.available, false);
    assert.equal(
      operations.data.queues.every((queue) => queue.available === false && queue.depth === null),
      true,
    );
    const viewed = JSON.stringify(operations.data);
    assert.equal(viewed.includes(address), false);
    assert.equal(viewed.includes("profile-event-1"), false);
    assert.equal(viewed.includes(stored.publicationKey), false);
    assert.equal(viewed.includes("welcome"), false);
  } finally {
    await close(present.server);
  }
});

function captureLogs(): { readonly text: string; restore(): void } {
  const chunks: string[] = [];
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  logInfo("product_notification_probe", { password: "horse-battery-staple" });
  return {
    get text() {
      return chunks.join("");
    },
    restore() {
      process.stdout.write = original;
    },
  };
}

async function listen(
  email: EmailQueue | null,
  push: PushQueue | null,
  adapters = createMemoryAdapters(),
) {
  const clock = { nowIso: () => nowIso };
  const fixture = createTokenFixture(config);
  const verifier = createCognitoAccessTokenVerifier({ config, jwks: fixture.jwks, clock });
  const server = startServer(
    0,
    "127.0.0.1",
    createApplication({ adapters, clock, verifier, emailQueue: email, pushQueue: push }),
  );
  await once(server, "listening");
  const addressInfo = server.address();
  assert.ok(addressInfo !== null && typeof addressInfo !== "string");
  const issued = Math.floor(Date.parse(nowIso) / 1000);
  return {
    server,
    adapters,
    base: `http://127.0.0.1:${addressInfo.port}`,
    token(withOrigin: boolean) {
      return fixture.sign(
        fixture.accessClaims({
          sub: "subject-ada",
          email: address,
          email_verified: true,
          iat: issued,
          exp: issued + 3600,
          ...(withOrigin ? { origin_jti: origin } : {}),
        }),
      );
    },
  };
}

function createProfile(
  harness: { readonly base: string },
  token: string,
  key: string,
  displayName: string,
) {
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
