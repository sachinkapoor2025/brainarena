import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createMemoryAdapters } from "./adapters/memory.js";
import { createApplication } from "./app.js";
import { createCognitoAccessTokenVerifier } from "./auth/access-token-verifier.js";
import { createTokenFixture } from "./auth/token-fixture.js";
import { GUEST_INACTIVITY_MS } from "./modules/identity/session-policy.js";
import { startServer } from "./server.js";

const config = {
  region: "us-east-1",
  userPoolId: "us-east-1_examplepool",
  appClientId: "exampleappclientid",
};

test("registered identity, merge, and challenge ownership stay on verified tokens", async () => {
  const harness = await listen();
  try {
    const missing = await fetch(`${harness.base}/players/me`);
    assert.equal(missing.status, 401);
    const missingBody = (await missing.json()) as { error: { message: string } };
    assert.equal(missingBody.error.message, "A Cognito access token is required.");
    const malformed = await fetch(`${harness.base}/players/me`, {
      headers: { authorization: "Bearer not-a-token" },
    });
    assert.equal(malformed.status, 401);
    const malformedBody = (await malformed.json()) as { error: { message: string } };
    assert.equal(malformedBody.error.message, "The access token is not valid.");
    const idToken = await fetch(`${harness.base}/players`, {
      method: "POST",
      headers: jsonHeaders(harness.token("subject-id", { token_use: "id" }), "register-id"),
      body: JSON.stringify(registration("register-id")),
    });
    assert.equal(idToken.status, 401);
    const idBody = (await idToken.json()) as { error: { message: string } };
    assert.equal(idBody.error.message, "An access token is required.");
    const guestAuth = await fetch(`${harness.base}/players`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": "register-guest-auth",
        authorization: "Guest gst-secret",
      },
      body: JSON.stringify(registration("register-guest-auth")),
    });
    assert.equal(guestAuth.status, 401);
    assert.equal(await harness.adapters.players.findByCognitoSubject("subject-1"), null);

    const createdGuest = await post(harness.base, "/guest-sessions", "guest-create-1", {});
    assert.equal(createdGuest.status, 201);
    const guestBody = (await createdGuest.json()) as {
      data: { credential: string; session: { id: string } };
    };
    const bearerOnGuest = await fetch(`${harness.base}/guest-sessions/current`, {
      headers: { authorization: `Bearer ${harness.token("subject-1")}` },
    });
    assert.equal(bearerOnGuest.status, 401);

    const accessToken = harness.token("subject-1", {
      email_verified: true,
      "cognito:groups": ["super_admin"],
    });
    const registered = await post(
      harness.base,
      "/players?playerId=attacker",
      "register-1",
      { ...registration("register-1"), guestSessionId: guestBody.data.session.id },
      accessToken,
    );
    assert.equal(registered.status, 201);
    const profile = (await registered.json()) as {
      data: { playerId: string; emailVerified: boolean; status: string };
    };
    assert.notEqual(profile.data.playerId, "attacker");
    assert.equal(profile.data.emailVerified, true);
    assert.equal(profile.data.status, "active");
    const stored = await harness.adapters.players.findById(profile.data.playerId);
    assert.equal(JSON.stringify(stored).includes(accessToken), false);
    assert.equal(stored !== null && "password" in stored, false);
    const current = await fetch(`${harness.base}/players/me`, {
      headers: { authorization: `Bearer ${harness.token("subject-1", { email_verified: true })}` },
    });
    assert.equal(current.status, 200);
    const currentBody = (await current.json()) as { data: { playerId: string } };
    assert.equal(currentBody.data.playerId, profile.data.playerId);
    const admin = await fetch(`${harness.base}/admin`);
    assert.equal(admin.status, 404);
    const session = await harness.adapters.guests.findById(guestBody.data.session.id);
    assert.ok(session !== null);
    await harness.adapters.guests.save({
      ...session,
      progress: {
        seasonPoints: 40,
        achievementIds: ["trophy"],
        completedChallengeIds: ["mango"],
      },
    });

    const noGuest = await post(
      harness.base,
      "/guest-sessions/current/merge",
      "merge-missing-guest",
      { idempotencyKey: "merge-missing-guest" },
      harness.token("subject-1", { email_verified: true }),
    );
    assert.equal(noGuest.status, 401);
    const merged = await merge(
      harness,
      "merge-key-1",
      harness.token("subject-1", { email_verified: true }),
      guestBody.data.credential,
    );
    assert.equal(merged.status, 200);
    const mergedBody = (await merged.json()) as {
      data: { pointsApplied: number; points: number; achievementIds: string[] };
    };
    assert.equal(mergedBody.data.pointsApplied, 40);
    assert.equal(mergedBody.data.points, 40);
    assert.deepEqual(mergedBody.data.achievementIds, ["trophy"]);
    assert.equal(JSON.stringify(mergedBody).includes(guestBody.data.credential), false);
    const repeated = await merge(
      harness,
      "merge-key-2",
      harness.token("subject-1", { email_verified: true }),
      guestBody.data.credential,
    );
    assert.equal(repeated.status, 200);
    const repeatedBody = (await repeated.json()) as {
      data: { pointsApplied: number; points: number; achievementIds: string[] };
    };
    assert.equal(repeatedBody.data.pointsApplied, 0);
    assert.equal(repeatedBody.data.points, 40);
    assert.deepEqual(repeatedBody.data.achievementIds, ["trophy"]);

    const other = await post(
      harness.base,
      "/players",
      "register-2",
      registration("register-2"),
      harness.token("subject-2", { email_verified: true }),
    );
    assert.equal(other.status, 201);
    const cross = await merge(
      harness,
      "merge-cross",
      harness.token("subject-2", { email_verified: true }),
      guestBody.data.credential,
    );
    assert.equal(cross.status, 409);
    const crossBody = (await cross.json()) as { error: { code: string } };
    assert.equal(crossBody.error.code, "conflict");
    const afterCross = await harness.adapters.guests.findById(guestBody.data.session.id);
    assert.equal(afterCross?.mergedIntoPlayerId, profile.data.playerId);
    assert.equal(afterCross?.progress.seasonPoints, 40);

    const invalidBearer = await fetch(`${harness.base}/challenge-sessions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": "fallback-1",
        authorization: `Bearer ${tamper(harness.token("subject-1"))}`,
        "guest-credential": guestBody.data.credential,
      },
      body: JSON.stringify({ challengeId: "mango", mode: "ranked" }),
    });
    assert.equal(invalidBearer.status, 401);

    const started = await post(
      harness.base,
      "/challenge-sessions",
      "player-session-1",
      { challengeId: "mango", mode: "ranked" },
      harness.token("subject-1", { email_verified: true }),
    );
    assert.equal(started.status, 201);
    const startedBody = (await started.json()) as { data: { session: { id: string } } };
    const foreign = await fetch(
      `${harness.base}/challenge-sessions/${startedBody.data.session.id}/answers`,
      {
        method: "POST",
        headers: jsonHeaders(harness.token("subject-2", { email_verified: true }), "foreign-1"),
        body: JSON.stringify({ answerId: "suspect-1", idempotencyKey: "foreign-1" }),
      },
    );
    assert.equal(foreign.status, 403);
    const scored = await fetch(
      `${harness.base}/challenge-sessions/${startedBody.data.session.id}/answers`,
      {
        method: "POST",
        headers: jsonHeaders(harness.token("subject-1", { email_verified: true }), "score-key-1"),
        body: JSON.stringify({
          answerId: "suspect-1",
          idempotencyKey: "score-key-1",
          finalScore: 100,
        }),
      },
    );
    assert.equal(scored.status, 400);
    const solved = await fetch(
      `${harness.base}/challenge-sessions/${startedBody.data.session.id}/answers`,
      {
        method: "POST",
        headers: jsonHeaders(harness.token("subject-1", { email_verified: true }), "solve-key-1"),
        body: JSON.stringify({ answerId: "suspect-1", idempotencyKey: "solve-key-1" }),
      },
    );
    assert.equal(solved.status, 200);
    const completed = await fetch(
      `${harness.base}/challenge-sessions/${startedBody.data.session.id}/complete`,
      {
        method: "POST",
        headers: jsonHeaders(harness.token("subject-1", { email_verified: true }), "complete-1"),
        body: JSON.stringify({ idempotencyKey: "complete-1" }),
      },
    );
    assert.equal(completed.status, 200);
    const completedBody = (await completed.json()) as {
      data: { award: { finalScore: number; ruleVersion: string } };
    };
    assert.equal(completedBody.data.award.finalScore, 100);
    assert.equal(completedBody.data.award.ruleVersion, "scoring-v1");
    const second = await post(
      harness.base,
      "/challenge-sessions",
      "player-session-2",
      { challengeId: "mango", mode: "ranked" },
      harness.token("subject-1", { email_verified: true }),
    );
    const secondBody = (await second.json()) as { data: { session: { id: string } } };
    await fetch(`${harness.base}/challenge-sessions/${secondBody.data.session.id}/answers`, {
      method: "POST",
      headers: jsonHeaders(harness.token("subject-1", { email_verified: true }), "solve-key-2"),
      body: JSON.stringify({ answerId: "suspect-1", idempotencyKey: "solve-key-2" }),
    });
    const duplicate = await fetch(
      `${harness.base}/challenge-sessions/${secondBody.data.session.id}/complete`,
      {
        method: "POST",
        headers: jsonHeaders(harness.token("subject-1", { email_verified: true }), "complete-2"),
        body: JSON.stringify({ idempotencyKey: "complete-2" }),
      },
    );
    assert.equal(duplicate.status, 409);
    const duplicateBody = (await duplicate.json()) as { error: { code: string } };
    assert.equal(duplicateBody.error.code, "duplicate_award");

    const hinted = await post(
      harness.base,
      "/challenge-sessions",
      "player-session-3",
      { challengeId: "mango", mode: "replay" },
      harness.token("subject-1", { email_verified: true }),
    );
    const hintedBody = (await hinted.json()) as { data: { session: { id: string } } };
    const hintOne = await fetch(
      `${harness.base}/challenge-sessions/${hintedBody.data.session.id}/hints`,
      {
        method: "POST",
        headers: jsonHeaders(harness.token("subject-1", { email_verified: true }), "hint-http-1"),
        body: JSON.stringify({ idempotencyKey: "hint-http-1" }),
      },
    );
    const hintTwo = await fetch(
      `${harness.base}/challenge-sessions/${hintedBody.data.session.id}/hints`,
      {
        method: "POST",
        headers: jsonHeaders(harness.token("subject-1", { email_verified: true }), "hint-http-2"),
        body: JSON.stringify({ idempotencyKey: "hint-http-2" }),
      },
    );
    const hintThree = await fetch(
      `${harness.base}/challenge-sessions/${hintedBody.data.session.id}/hints`,
      {
        method: "POST",
        headers: jsonHeaders(harness.token("subject-1", { email_verified: true }), "hint-http-3"),
        body: JSON.stringify({ idempotencyKey: "hint-http-3" }),
      },
    );
    assert.equal(hintOne.status, 200);
    assert.equal(hintTwo.status, 200);
    assert.equal(hintThree.status, 409);

    const freshGuest = await post(harness.base, "/guest-sessions", "guest-create-2", {});
    assert.equal(freshGuest.status, 201);
    const freshBody = (await freshGuest.json()) as { data: { credential: string } };
    const guestPlay = await post(
      harness.base,
      "/challenge-sessions",
      "guest-session-1",
      { challengeId: "mango", mode: "practice" },
      undefined,
      freshBody.data.credential,
    );
    assert.equal(guestPlay.status, 201);
    const mergedPlay = await post(
      harness.base,
      "/challenge-sessions",
      "guest-session-merged",
      { challengeId: "mango", mode: "practice" },
      undefined,
      guestBody.data.credential,
    );
    assert.equal(mergedPlay.status, 409);
  } finally {
    await close(harness.server);
  }
});

test("an expired guest session cannot be merged and a bad token does not merge it", async () => {
  const harness = await listen();
  try {
    const createdGuest = await post(harness.base, "/guest-sessions", "guest-expire-1", {});
    const guestBody = (await createdGuest.json()) as { data: { credential: string } };
    await post(
      harness.base,
      "/players",
      "register-expire",
      registration("register-expire"),
      harness.token("subject-1", { email_verified: true }),
    );
    const bad = await merge(
      harness,
      "merge-bad-token",
      tamper(harness.token("subject-1", { email_verified: true })),
      guestBody.data.credential,
    );
    assert.equal(bad.status, 401);
    harness.clock.advance(GUEST_INACTIVITY_MS);
    const expired = await merge(
      harness,
      "merge-expired",
      harness.token("subject-1", { email_verified: true }),
      guestBody.data.credential,
    );
    assert.equal(expired.status, 409);
    const expiredBody = (await expired.json()) as { error: { code: string } };
    assert.equal(expiredBody.error.code, "session_expired");
  } finally {
    await close(harness.server);
  }
});

test("a bearer token is rejected when Cognito configuration is missing", async () => {
  const adapters = createMemoryAdapters();
  const verifier = createCognitoAccessTokenVerifier({
    config: null,
    jwks: {
      async keys() {
        return [];
      },
    },
    clock: { nowIso: () => "2026-06-01T00:00:00.000Z" },
  });
  const server = startServer(0, "127.0.0.1", createApplication({ adapters, verifier }));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/players/me`, {
      headers: { authorization: "Bearer a.b.c" },
    });
    assert.equal(response.status, 401);
    const body = (await response.json()) as { error: { message: string } };
    assert.equal(body.error.message, "Authentication is not configured.");
  } finally {
    await close(server);
  }
});

async function listen() {
  const adapters = createMemoryAdapters();
  adapters.catalogue.seed(
    {
      id: "mango",
      zone: "mystery",
      version: 1,
      publication: "published",
      title: "The Missing Mango Cake",
    },
    "suspect-1",
  );
  let current = Date.parse("2026-06-01T00:00:00.000Z");
  const clock = {
    nowIso: () => new Date(current).toISOString(),
    advance(ms: number) {
      current += ms;
    },
  };
  let sequence = 0;
  const ids = {
    next(prefix: string) {
      sequence += 1;
      return `${prefix}-${String(sequence)}`;
    },
  };
  const fixture = createTokenFixture(config);
  const verifier = createCognitoAccessTokenVerifier({ config, jwks: fixture.jwks, clock });
  const server = startServer(0, "127.0.0.1", createApplication({ adapters, clock, ids, verifier }));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  const issuedAt = Math.floor(Date.parse("2026-06-01T00:00:00.000Z") / 1000);
  return {
    adapters,
    clock,
    server,
    base: `http://127.0.0.1:${address.port}`,
    token(subject: string, overrides: Readonly<Record<string, unknown>> = {}) {
      return fixture.sign(
        fixture.accessClaims({
          sub: subject,
          iat: issuedAt,
          exp: issuedAt + 400 * 24 * 60 * 60,
          ...overrides,
        }),
      );
    },
  };
}

function registration(idempotencyKey: string) {
  return {
    displayName: "Ananya",
    ageCategory: "18+",
    countryCode: "IN",
    guestSessionId: null,
    idempotencyKey,
  };
}

function jsonHeaders(token: string, key: string): Record<string, string> {
  return {
    "content-type": "application/json",
    "idempotency-key": key,
    authorization: `Bearer ${token}`,
  };
}

function post(
  base: string,
  path: string,
  key: string,
  body: unknown,
  token?: string,
  guest?: string,
) {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": key,
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      ...(guest === undefined ? {} : { authorization: `Guest ${guest}` }),
    },
    body: JSON.stringify(body),
  });
}

function merge(harness: { base: string }, key: string, token: string, credential: string) {
  return fetch(`${harness.base}/guest-sessions/current/merge`, {
    method: "POST",
    headers: {
      ...jsonHeaders(token, key),
      "guest-credential": credential,
    },
    body: JSON.stringify({ idempotencyKey: key }),
  });
}

function tamper(token: string): string {
  const [header, payload, signature] = token.split(".");
  if (header === undefined || payload === undefined || signature === undefined) {
    return `${token}x`;
  }
  const index = Math.min(10, signature.length - 1);
  const current = signature[index] ?? "A";
  const replacement = current === "A" ? "B" : "A";
  return `${header}.${payload}.${signature.slice(0, index)}${replacement}${signature.slice(index + 1)}`;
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
