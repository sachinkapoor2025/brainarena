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

test("device session routes use the verified refresh session", async () => {
  const harness = await listen();
  try {
    const missing = await fetch(`${harness.base}/players/me/sessions`);
    assert.equal(missing.status, 401);
    const invalid = await fetch(`${harness.base}/players/me/sessions/current`, {
      headers: { authorization: "Bearer not-a-token" },
    });
    assert.equal(invalid.status, 401);
    await postJson(harness, "/players", "register-session-1", registration("register-session-1"), {
      subject: "subject-1",
    });
    await postJson(
      harness,
      "/players",
      "register-session-2",
      registration("register-session-2", "Ravi"),
      {
        subject: "subject-2",
      },
    );
    const devices = await fetch(`${harness.base}/players/me/devices`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
      },
    });
    assert.equal(devices.status, 404);
    const profile = await fetch(`${harness.base}/players/me`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
      },
    });
    assert.equal(profile.status, 200);
    const current = await fetch(`${harness.base}/players/me/sessions/current`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
      },
    });
    assert.equal(current.status, 200);
    const currentBody = (await current.json()) as {
      data: { id: string; revokedAt: string | null };
    };
    assert.equal(currentBody.data.id, "origin-a");
    assert.equal(currentBody.data.revokedAt, null);
    await fetch(`${harness.base}/players/me`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-b" })}`,
      },
    });
    const listed = await fetch(`${harness.base}/players/me/sessions?limit=1`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
      },
    });
    assert.equal(listed.status, 200);
    const listedBody = (await listed.json()) as {
      data: { items: { id: string }[]; nextCursor: string | null };
    };
    assert.equal(listedBody.data.items.length, 1);
    assert.ok(listedBody.data.nextCursor !== null);
    const claimed = await fetch(`${harness.base}/players/me/sessions/origin-b/revoke`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ playerId: "player-other", createdAt: "2020-01-01T00:00:00.000Z" }),
    });
    assert.equal(claimed.status, 400);
    const claimedBody = (await claimed.json()) as { error: { code: string } };
    assert.equal(claimedBody.error.code, "client_identity_rejected");
    const revoked = await fetch(`${harness.base}/players/me/sessions/origin-b/revoke`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });
    assert.equal(revoked.status, 200);
    const repeated = await fetch(`${harness.base}/players/me/sessions/origin-b/revoke`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });
    assert.equal(repeated.status, 200);
    const other = await fetch(`${harness.base}/players/me/sessions/origin-a/revoke`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-2", origin: "origin-c" })}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });
    assert.equal(other.status, 404);
    const still = await fetch(`${harness.base}/players/me`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
      },
    });
    assert.equal(still.status, 200);
    const self = await fetch(`${harness.base}/players/me/sessions/origin-a/revoke`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });
    assert.equal(self.status, 200);
    const blocked = await fetch(`${harness.base}/players/me`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
      },
    });
    assert.equal(blocked.status, 401);
    const replay = await fetch(`${harness.base}/players/me/sessions/origin-a/revoke`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });
    assert.equal(replay.status, 200);
    const tokenOnly = await fetch(`${harness.base}/players/me/sessions/current`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", jti: "access-jti" })}`,
      },
    });
    assert.equal(tokenOnly.status, 404);
    const stored = await harness.adapters.devices.listForPlayer(
      (await harness.adapters.players.findByCognitoSubject("subject-1"))?.playerId ?? "",
    );
    assert.equal(
      stored.items.some((session) => session.id === "access-jti"),
      false,
    );
    assert.equal(JSON.stringify(stored).includes("refreshToken"), false);
  } finally {
    await close(harness.server);
  }
});

async function listen() {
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
    token(input: { subject: string; origin?: string; jti?: string }) {
      return fixture.sign(
        fixture.accessClaims({
          sub: input.subject,
          email_verified: true,
          iat: issuedAt,
          exp: issuedAt + 3600,
          ...(input.origin === undefined ? {} : { origin_jti: input.origin }),
          ...(input.jti === undefined ? {} : { jti: input.jti }),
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
  harness: { base: string; token(input: { subject: string }): string },
  path: string,
  key: string,
  body: unknown,
  input: { subject: string },
) {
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
