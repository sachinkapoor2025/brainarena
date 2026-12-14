import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createMemoryAdapters } from "./adapters/memory.js";
import { createApplication } from "./app.js";
import { createCognitoAccessTokenVerifier } from "./auth/access-token-verifier.js";
import { createTokenFixture } from "./auth/token-fixture.js";
import { startServer } from "./server.js";

const config = {
  region: "us-east-1",
  userPoolId: "us-east-1_examplepool",
  appClientId: "exampleappclientid",
};

test("account routes require a verified player and keep server-managed fields", async () => {
  const harness = await listen({ gracePeriodMs: 3_600_000 });
  try {
    const missing = await fetch(`${harness.base}/players/me`, { method: "PATCH" });
    assert.equal(missing.status, 401);
    const invalid = await fetch(`${harness.base}/players/me/privacy`, {
      headers: { authorization: "Bearer not-a-token" },
    });
    assert.equal(invalid.status, 401);
    await postJson(
      harness,
      "/players",
      "register-http-1",
      registration("register-http-1"),
      "subject-1",
    );
    await postJson(
      harness,
      "/players",
      "register-http-2",
      registration("register-http-2", "Ravi"),
      "subject-2",
    );
    const renamed = await patchJson(
      harness,
      "/players/me",
      { displayName: "Ananya Rao" },
      "subject-1",
    );
    assert.equal(renamed.status, 200);
    const renamedBody = (await renamed.json()) as { data: { displayName: string; status: string } };
    assert.equal(renamedBody.data.displayName, "Ananya Rao");
    assert.equal(renamedBody.data.status, "active");
    const other = await fetch(`${harness.base}/players/me`, {
      headers: { authorization: `Bearer ${harness.token("subject-2")}` },
    });
    const otherBody = (await other.json()) as { data: { displayName: string } };
    assert.equal(otherBody.data.displayName, "Ravi");
    const status = await patchJson(
      harness,
      "/players/me",
      { displayName: "Ananya Rao", status: "deleted" },
      "subject-1",
    );
    assert.equal(status.status, 400);
    const statusBody = (await status.json()) as { error: { code: string } };
    assert.equal(statusBody.error.code, "client_identity_rejected");
    const unknown = await patchJson(
      harness,
      "/players/me",
      { displayName: "Ananya Rao", nickname: "Ani" },
      "subject-1",
    );
    assert.equal(unknown.status, 400);
    const privacy = await patchJson(
      harness,
      "/players/me/privacy",
      {
        worldLeaderboardVisibility: false,
        showRegisteredCountry: true,
        spoilerFreeShareCards: true,
      },
      "subject-1",
    );
    assert.equal(privacy.status, 200);
    const invalidPrivacy = await patchJson(
      harness,
      "/players/me/privacy",
      { worldLeaderboardVisibility: "yes" },
      "subject-1",
    );
    assert.equal(invalidPrivacy.status, 400);
    const otherPrivacy = await fetch(`${harness.base}/players/me/privacy`, {
      headers: { authorization: `Bearer ${harness.token("subject-2")}` },
    });
    const otherPrivacyBody = (await otherPrivacy.json()) as {
      data: { worldLeaderboardVisibility: boolean };
    };
    assert.equal(otherPrivacyBody.data.worldLeaderboardVisibility, true);
    const deadline = await postJson(
      harness,
      "/players/me/deletion-requests",
      "delete-http-1",
      {
        confirmation: "DELETE",
        idempotencyKey: "delete-http-1",
        graceEndsAt: "2030-01-01T00:00:00.000Z",
      },
      "subject-1",
    );
    assert.equal(deadline.status, 400);
    const deadlineBody = (await deadline.json()) as { error: { code: string } };
    assert.equal(deadlineBody.error.code, "client_clock_rejected");
    const requested = await postJson(
      harness,
      "/players/me/deletion-requests",
      "delete-http-1",
      { confirmation: "DELETE", idempotencyKey: "delete-http-1" },
      "subject-1",
    );
    assert.equal(requested.status, 200);
    const current = await fetch(`${harness.base}/players/me/deletion-requests/current`, {
      headers: { authorization: `Bearer ${harness.token("subject-1")}` },
    });
    assert.equal(current.status, 200);
    const duplicate = await postJson(
      harness,
      "/players/me/deletion-requests",
      "delete-http-2",
      { confirmation: "DELETE", idempotencyKey: "delete-http-2" },
      "subject-1",
    );
    assert.equal(duplicate.status, 409);
    const notifications = await fetch(`${harness.base}/players/me/notifications`);
    assert.equal(notifications.status, 404);
    const oldPath = await fetch(`${harness.base}/players/me/deletion`, { method: "POST" });
    assert.equal(oldPath.status, 404);
  } finally {
    await close(harness.server);
  }
});

test("preference routes belong to the verified player", async () => {
  const harness = await listen({ gracePeriodMs: null });
  try {
    const missing = await fetch(`${harness.base}/players/me/ai-preferences`);
    assert.equal(missing.status, 401);
    const invalid = await fetch(`${harness.base}/players/me/notification-preferences`, {
      method: "PATCH",
      headers: { authorization: "Bearer not-a-token", "content-type": "application/json" },
      body: JSON.stringify({ dailyCase: true }),
    });
    assert.equal(invalid.status, 401);
    await postJson(
      harness,
      "/players",
      "register-pref-1",
      registration("register-pref-1"),
      "subject-1",
    );
    await postJson(
      harness,
      "/players",
      "register-pref-2",
      registration("register-pref-2", "Ravi"),
      "subject-2",
    );
    const ai = await fetch(`${harness.base}/players/me/ai-preferences`, {
      headers: { authorization: `Bearer ${harness.token("subject-1")}` },
    });
    assert.equal(ai.status, 200);
    const updated = await patchJson(
      harness,
      "/players/me/ai-preferences",
      { strictSolo: true },
      "subject-1",
    );
    assert.equal(updated.status, 200);
    const updatedBody = (await updated.json()) as {
      data: { strictSolo: boolean; nudges: boolean };
    };
    assert.equal(updatedBody.data.strictSolo, true);
    assert.equal(updatedBody.data.nudges, false);
    const other = await fetch(`${harness.base}/players/me/ai-preferences`, {
      headers: { authorization: `Bearer ${harness.token("subject-2")}` },
    });
    const otherBody = (await other.json()) as { data: { strictSolo: boolean } };
    assert.equal(otherBody.data.strictSolo, false);
    const claimed = await patchJson(
      harness,
      "/players/me/notification-preferences",
      { dailyCase: true, playerId: "player-other" },
      "subject-1",
    );
    assert.equal(claimed.status, 400);
    const claimedBody = (await claimed.json()) as { error: { code: string } };
    assert.equal(claimedBody.error.code, "client_identity_rejected");
    const quiet = await patchJson(
      harness,
      "/players/me/notification-preferences",
      { quietHours: { enabled: true, start: "22:00", end: "07:00", timeZone: "Asia/Kolkata" } },
      "subject-1",
    );
    assert.equal(quiet.status, 200);
    const quietBody = (await quiet.json()) as {
      data: { dailyCase: boolean; quietHours: { timeZone: string; start: string } };
    };
    assert.equal(quietBody.data.dailyCase, false);
    assert.equal(quietBody.data.quietHours.timeZone, "Asia/Kolkata");
    assert.equal(quietBody.data.quietHours.start, "22:00");
    const badTime = await patchJson(
      harness,
      "/players/me/notification-preferences",
      { quietHours: { start: "25:00" } },
      "subject-1",
    );
    assert.equal(badTime.status, 400);
    const inbox = await fetch(`${harness.base}/players/me/notifications`);
    assert.equal(inbox.status, 404);
  } finally {
    await close(harness.server);
  }
});

test("deletion stays unavailable until a grace period is configured", async () => {
  const harness = await listen({ gracePeriodMs: null });
  try {
    await postJson(
      harness,
      "/players",
      "register-policy-1",
      registration("register-policy-1"),
      "subject-1",
    );
    const response = await postJson(
      harness,
      "/players/me/deletion-requests",
      "delete-policy-1",
      { confirmation: "DELETE", idempotencyKey: "delete-policy-1" },
      "subject-1",
    );
    assert.equal(response.status, 503);
    const body = (await response.json()) as { error: { code: string } };
    assert.equal(body.error.code, "policy_unconfigured");
    const stored = await harness.adapters.players.findByCognitoSubject("subject-1");
    assert.equal(stored?.status, "active");
  } finally {
    await close(harness.server);
  }
});

async function listen(policy: { gracePeriodMs: number | null }) {
  const adapters = createMemoryAdapters();
  const clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };
  let sequence = 0;
  const ids = {
    next(prefix: string) {
      sequence += 1;
      return `${prefix}-${String(sequence)}`;
    },
  };
  const fixture = createTokenFixture(config);
  const verifier = createCognitoAccessTokenVerifier({ config, jwks: fixture.jwks, clock });
  const server = startServer(
    0,
    "127.0.0.1",
    createApplication({ adapters, clock, ids, verifier, deletionPolicy: policy }),
  );
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  const issuedAt = Math.floor(Date.parse(clock.nowIso()) / 1000);
  return {
    adapters,
    server,
    base: `http://127.0.0.1:${address.port}`,
    token(subject: string) {
      return fixture.sign(
        fixture.accessClaims({
          sub: subject,
          email_verified: true,
          iat: issuedAt,
          exp: issuedAt + 3600,
        }),
      );
    },
  };
}

function registration(idempotencyKey: string, displayName = "Ananya") {
  return {
    displayName,
    ageCategory: "18+",
    countryCode: "IN",
    guestSessionId: null,
    idempotencyKey,
  };
}

function postJson(
  harness: { base: string; token(subject: string): string },
  path: string,
  key: string,
  body: unknown,
  subject: string,
) {
  return fetch(`${harness.base}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": key,
      authorization: `Bearer ${harness.token(subject)}`,
    },
    body: JSON.stringify(body),
  });
}

function patchJson(
  harness: { base: string; token(subject: string): string },
  path: string,
  body: unknown,
  subject: string,
) {
  return fetch(`${harness.base}${path}`, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${harness.token(subject)}`,
    },
    body: JSON.stringify(body),
  });
}

function close(server: { close: (callback: (error?: Error) => void) => void }): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error !== undefined) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}
