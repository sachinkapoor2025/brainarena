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
const pushToken = "ExponentPushToken[http-device]";

test("push registration follows the verified player and hides the token", async () => {
  const harness = await listen();
  try {
    const missing = await fetch(`${harness.base}/players/me/push-devices`, { method: "POST" });
    assert.equal(missing.status, 401);
    const unauthenticated = await fetch(`${harness.base}/players/me/push-devices`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(registration(pushToken)),
    });
    assert.equal(unauthenticated.status, 401);
    const absent = await postJson(harness, "/players/me/push-devices", registration(pushToken), {
      subject: "subject-1",
    });
    assert.equal(absent.status, 404);
    await postJson(harness, "/players", registrationProfile("register-push-1"), {
      subject: "subject-1",
    });
    await postJson(harness, "/players", registrationProfile("register-push-2", "Ravi"), {
      subject: "subject-2",
    });
    const claimed = await postJson(
      harness,
      "/players/me/push-devices",
      { ...registration(pushToken), playerId: "player-2" },
      { subject: "subject-1" },
    );
    assert.equal(claimed.status, 400);
    assert.equal(
      ((await claimed.json()) as { error: { code: string } }).error.code,
      "client_identity_rejected",
    );
    const invalid = await postJson(
      harness,
      "/players/me/push-devices",
      { platform: "android", pushToken: "has space", idempotencyKey: "push-space-11" },
      { subject: "subject-1" },
    );
    assert.equal(invalid.status, 400);
    const registered = await postJson(
      harness,
      "/players/me/push-devices",
      registration(pushToken),
      {
        subject: "subject-1",
      },
    );
    assert.equal(registered.status, 200);
    const body = (await registered.json()) as {
      ok: true;
      data: { platform: string; status: string };
    };
    assert.equal(body.data.platform, "android");
    assert.equal(body.data.status, "active");
    assert.equal(JSON.stringify(body).includes(pushToken), false);
    const other = await postJson(harness, "/players/me/push-devices", registration(pushToken), {
      subject: "subject-2",
    });
    assert.equal(other.status, 409);
    const updated = await postJson(
      harness,
      "/players/me/push-devices",
      {
        ...registration("ExponentPushToken[http-next]"),
        previousPushToken: pushToken,
        idempotencyKey: "push-update-11",
      },
      { subject: "subject-1" },
    );
    assert.equal(updated.status, 200);
    const player = await harness.adapters.players.findByCognitoSubject("subject-1");
    const active = await harness.adapters.pushDevices.listActive(player?.playerId ?? "");
    assert.equal(active.length, 1);
    assert.equal(active[0]?.deliveryChannel, "ExponentPushToken[http-next]");
    const sessions = await harness.adapters.devices.listForPlayer(player?.playerId ?? "", {
      limit: 20,
      cursor: null,
    });
    assert.equal(JSON.stringify(sessions).includes(pushToken), false);
    const removed = await postJson(
      harness,
      "/players/me/push-devices/deactivate",
      { pushToken: "ExponentPushToken[http-next]", idempotencyKey: "push-remove-11" },
      { subject: "subject-1" },
    );
    assert.equal(removed.status, 200);
    const stolen = await postJson(
      harness,
      "/players/me/push-devices/deactivate",
      { pushToken: "ExponentPushToken[http-next]", idempotencyKey: "push-steal-111" },
      { subject: "subject-2" },
    );
    assert.equal(stolen.status, 404);
    assert.equal((await harness.adapters.pushDevices.listActive(player?.playerId ?? "")).length, 0);
  } finally {
    await close(harness.server);
  }
});

async function listen() {
  const adapters = createMemoryAdapters();
  const clock = { nowIso: () => "2026-06-01T12:00:00.000Z" };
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
    createApplication({ adapters, clock, ids, verifier, deletionPolicy: { gracePeriodMs: null } }),
  );
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  const issuedAt = Math.floor(Date.parse(clock.nowIso()) / 1000);
  return {
    adapters,
    server,
    base: `http://127.0.0.1:${address.port}`,
    token(input: { subject: string }) {
      return fixture.sign(
        fixture.accessClaims({
          sub: input.subject,
          email_verified: true,
          iat: issuedAt,
          exp: issuedAt + 3600,
          origin_jti: `origin-${input.subject}`,
        }),
      );
    },
  };
}

function registration(token: string) {
  return { platform: "android", pushToken: token, idempotencyKey: "push-register-1" };
}

function registrationProfile(idempotencyKey: string, displayName = "Ananya") {
  return {
    displayName,
    ageCategory: "18+",
    countryCode: "IN",
    guestSessionId: null,
    idempotencyKey,
  };
}

function postJson(
  harness: { base: string; token(input: { subject: string }): string },
  path: string,
  body: unknown,
  input: { subject: string },
) {
  const key =
    typeof body === "object" &&
    body !== null &&
    "idempotencyKey" in body &&
    typeof body.idempotencyKey === "string"
      ? body.idempotencyKey
      : "request-key-1";
  return fetch(`${harness.base}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": key,
      authorization: `Bearer ${harness.token(input)}`,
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
