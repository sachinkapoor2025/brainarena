import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createMemoryAdapters } from "./adapters/memory.js";
import { createApplication } from "./app.js";
import { createCognitoAccessTokenVerifier } from "./auth/access-token-verifier.js";
import { createMemoryPlayerDirectory } from "./auth/player-directory.js";
import { createTokenFixture } from "./auth/token-fixture.js";
import { startServer } from "./server.js";

const config = {
  region: "us-east-1",
  userPoolId: "us-east-1_examplepool",
  appClientId: "exampleappclientid",
};
const password = "horse-battery-staple";
const issuedAt = Math.floor(Date.parse("2026-06-01T00:00:00.000Z") / 1000);

test("sign-in creates one profile and a retry does not create another", async () => {
  const harness = await listen();
  try {
    await registerConfirmed(harness, "ada@example.com", "confirm-ada");
    const signed = await signIn(harness, "ada@example.com", password);
    const missing = await fetch(`${harness.base}/players/me`, {
      headers: { authorization: `Bearer ${signed.accessToken}` },
    });
    assert.equal(missing.status, 404);
    const created = await createProfile(harness, signed.accessToken, "profile-ada", "Ada");
    assert.equal(created.status, 201);
    const profile = (await created.json()) as { data: { playerId: string; countryCode: string } };
    assert.equal(profile.data.countryCode, "IN");
    assert.notEqual(profile.data.playerId, "attacker");
    const replay = await createProfile(harness, signed.accessToken, "profile-ada", "Ada");
    assert.equal(replay.status, 201);
    const replayBody = (await replay.json()) as { data: { playerId: string } };
    assert.equal(replayBody.data.playerId, profile.data.playerId);
    const changed = await createProfile(harness, signed.accessToken, "profile-ada", "Ada Renamed");
    assert.equal(changed.status, 409);
    const current = await fetch(`${harness.base}/players/me`, {
      headers: { authorization: `Bearer ${signed.accessToken}` },
    });
    const currentBody = (await current.json()) as {
      data: { displayName: string; playerId: string };
    };
    assert.equal(currentBody.data.displayName, "Ada");
    assert.equal(currentBody.data.playerId, profile.data.playerId);
    const stored = await harness.adapters.players.findById(profile.data.playerId);
    assert.equal(JSON.stringify(stored).includes(password), false);
    assert.equal(JSON.stringify(created).includes(password), false);
  } finally {
    await close(harness.server);
  }
});

test("guest progress is retrieved by credential and a submitted score is not stored", async () => {
  const harness = await listen();
  try {
    const first = await createGuest(harness, "guest-progress-1");
    const second = await createGuest(harness, "guest-progress-2");
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    const firstBody = (await first.json()) as {
      data: { credential: string; session: { id: string } };
    };
    const secondBody = (await second.json()) as { data: { credential: string } };
    assert.notEqual(firstBody.data.credential, secondBody.data.credential);
    const stored = await harness.adapters.guests.findById(firstBody.data.session.id);
    assert.ok(stored !== null);
    await harness.adapters.guests.save({
      ...stored,
      progress: { seasonPoints: 40, achievementIds: [], completedChallengeIds: ["mango"] },
    });
    const own = await fetch(`${harness.base}/guest-sessions/current/progress`, {
      headers: { authorization: `Guest ${firstBody.data.credential}` },
    });
    assert.equal(own.status, 200);
    const ownBody = (await own.json()) as {
      data: { profile: { kind: string }; progress: { seasonPoints: number } };
    };
    assert.equal(ownBody.data.profile.kind, "guest");
    assert.equal(ownBody.data.progress.seasonPoints, 40);
    assert.equal(JSON.stringify(ownBody).includes(firstBody.data.session.id), false);
    assert.equal(JSON.stringify(ownBody).includes(firstBody.data.credential), false);
    const other = await fetch(`${harness.base}/guest-sessions/current/progress`, {
      headers: { authorization: `Guest ${secondBody.data.credential}` },
    });
    const otherBody = (await other.json()) as { data: { progress: { seasonPoints: number } } };
    assert.equal(other.status, 200);
    assert.equal(otherBody.data.progress.seasonPoints, 0);
    const forged = await fetch(`${harness.base}/guest-sessions/current/progress`, {
      method: "POST",
      headers: {
        authorization: `Guest ${firstBody.data.credential}`,
        "content-type": "application/json",
        "idempotency-key": "forge-score",
      },
      body: JSON.stringify({ seasonPoints: 999, score: 999 }),
    });
    assert.equal(forged.status, 404);
    const after = await harness.adapters.guests.findById(firstBody.data.session.id);
    assert.equal(after?.progress.seasonPoints, 40);
  } finally {
    await close(harness.server);
  }
});

test("guest transfer follows profile creation and a failed merge leaves both records", async () => {
  const harness = await listen();
  try {
    const guest = await createGuest(harness, "guest-ada");
    assert.equal(guest.status, 201);
    const guestBody = (await guest.json()) as {
      data: { credential: string; session: { id: string } };
    };
    const storedGuest = await harness.adapters.guests.findById(guestBody.data.session.id);
    assert.ok(storedGuest !== null);
    await harness.adapters.guests.save({
      ...storedGuest,
      progress: { seasonPoints: 25, achievementIds: ["badge"], completedChallengeIds: [] },
    });
    await registerConfirmed(harness, "ada@example.com", "confirm-ada");
    const signed = await signIn(harness, "ada@example.com", password);
    const early = await merge(
      harness,
      "merge-early",
      signed.accessToken,
      guestBody.data.credential,
    );
    assert.equal(early.status, 404);
    const afterEarly = await harness.adapters.guests.findById(guestBody.data.session.id);
    assert.equal(afterEarly?.status, "active");
    assert.equal(afterEarly?.mergedIntoPlayerId, null);
    const created = await createProfile(
      harness,
      signed.accessToken,
      "profile-ada",
      "Ada",
      guestBody.data.session.id,
    );
    assert.equal(created.status, 201);
    const profile = (await created.json()) as { data: { playerId: string } };
    assert.equal(JSON.stringify(profile).includes(guestBody.data.credential), false);
    const merged = await merge(harness, "merge-ada", signed.accessToken, guestBody.data.credential);
    assert.equal(merged.status, 200);
    const mergedBody = (await merged.json()) as { data: { pointsApplied: number; points: number } };
    assert.equal(mergedBody.data.pointsApplied, 25);
    assert.equal(mergedBody.data.points, 25);
    const again = await merge(
      harness,
      "merge-ada-2",
      signed.accessToken,
      guestBody.data.credential,
    );
    assert.equal(again.status, 200);
    const againBody = (await again.json()) as { data: { pointsApplied: number } };
    assert.equal(againBody.data.pointsApplied, 0);
    const owned = await harness.adapters.guests.findById(guestBody.data.session.id);
    assert.equal(owned?.mergedIntoPlayerId, profile.data.playerId);
    assert.equal(owned?.progress.seasonPoints, 25);

    await registerConfirmed(harness, "bea@example.com", "confirm-bea");
    const other = await signIn(harness, "bea@example.com", password);
    const beaCreated = await createProfile(harness, other.accessToken, "profile-bea", "Bea");
    const beaProfile = (await beaCreated.json()) as { data: { playerId: string } };
    const mismatch = await merge(
      harness,
      "merge-bea",
      other.accessToken,
      guestBody.data.credential,
    );
    assert.equal(mismatch.status, 409);
    const mismatchBody = (await mismatch.json()) as { error: { message: string } };
    assert.equal(mismatchBody.error.message.includes(guestBody.data.credential), false);
    const stillOwned = await harness.adapters.guests.findById(guestBody.data.session.id);
    assert.equal(stillOwned?.mergedIntoPlayerId, profile.data.playerId);
    const bea = await harness.adapters.players.findById(beaProfile.data.playerId);
    assert.equal(bea?.mergedGuestSessionIds.includes(guestBody.data.session.id), false);
  } finally {
    await close(harness.server);
  }
});

test("an expired guest session does not merge and does not remove the player", async () => {
  const harness = await listen();
  try {
    const guest = await createGuest(harness, "guest-old");
    const guestBody = (await guest.json()) as {
      data: { credential: string; session: { id: string } };
    };
    const storedGuest = await harness.adapters.guests.findById(guestBody.data.session.id);
    assert.ok(storedGuest !== null);
    await harness.adapters.guests.save({
      ...storedGuest,
      issuedAt: "2026-04-01T00:00:00.000Z",
      lastActivityAt: "2026-04-01T00:00:00.000Z",
      tokenExpiresAt: "2026-04-02T00:00:00.000Z",
      progress: { seasonPoints: 10, achievementIds: [], completedChallengeIds: [] },
    });
    await registerConfirmed(harness, "ada@example.com", "confirm-old");
    const signed = await signIn(harness, "ada@example.com", password);
    const created = await createProfile(harness, signed.accessToken, "profile-old", "Ada");
    const profile = (await created.json()) as { data: { playerId: string } };
    const merged = await merge(harness, "merge-old", signed.accessToken, guestBody.data.credential);
    assert.equal(merged.status, 409);
    const body = (await merged.json()) as { error: { code: string; message: string } };
    assert.equal(body.error.code, "session_expired");
    assert.equal(body.error.message.includes(password), false);
    const guestAfter = await harness.adapters.guests.findById(guestBody.data.session.id);
    assert.equal(guestAfter?.mergedIntoPlayerId, null);
    assert.notEqual(guestAfter?.status, "merged");
    const player = await harness.adapters.players.findById(profile.data.playerId);
    assert.equal(player?.mergedGuestSessionIds.length, 0);
    assert.equal(player?.displayName, "Ada");
  } finally {
    await close(harness.server);
  }
});

async function listen() {
  const adapters = createMemoryAdapters();
  const clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };
  const fixture = createTokenFixture(config);
  let issued = 0;
  const directory = createMemoryPlayerDirectory({
    issue(input) {
      issued += 1;
      return {
        accessToken: fixture.sign(
          fixture.accessClaims({
            sub: input.subject,
            email_verified: input.emailVerified,
            origin_jti: `origin-${String(issued)}`,
            iat: issuedAt,
            exp: issuedAt + 3600,
          }),
        ),
        expiresIn: 3600,
      };
    },
  });
  const verifier = createCognitoAccessTokenVerifier({ config, jwks: fixture.jwks, clock });
  const server = startServer(
    0,
    "127.0.0.1",
    createApplication({ adapters, clock, verifier, playerDirectory: directory }),
  );
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  return { adapters, directory, server, base: `http://127.0.0.1:${address.port}` };
}

async function registerConfirmed(
  harness: { base: string; directory: ReturnType<typeof createMemoryPlayerDirectory> },
  email: string,
  label: string,
) {
  const created = await post(harness, "/auth/sign-up", { email, password });
  assert.equal(created.status, 200);
  const code = harness.directory.testing.confirmationCode(email);
  assert.ok(code !== null);
  const confirmed = await post(harness, "/auth/confirm", { email, code });
  assert.equal(confirmed.status, 200);
  assert.equal(label.length > 0, true);
}

async function signIn(harness: { base: string }, email: string, secret: string) {
  const response = await post(harness, "/auth/sign-in", { email, password: secret });
  assert.equal(response.status, 200);
  const body = (await response.json()) as { data: { accessToken: string } };
  assert.equal(JSON.stringify(body).includes(secret), false);
  return body.data;
}

function createGuest(harness: { base: string }, key: string) {
  return fetch(`${harness.base}/guest-sessions`, {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": key },
    body: "{}",
  });
}

function createProfile(
  harness: { base: string },
  token: string,
  key: string,
  displayName: string,
  guestSessionId: string | null = null,
) {
  return fetch(`${harness.base}/players`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": key,
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      displayName,
      ageCategory: "18+",
      countryCode: "IN",
      guestSessionId,
      idempotencyKey: key,
    }),
  });
}

function merge(harness: { base: string }, key: string, token: string, credential: string) {
  return fetch(`${harness.base}/guest-sessions/current/merge`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": key,
      authorization: `Bearer ${token}`,
      "guest-credential": credential,
    },
    body: JSON.stringify({ idempotencyKey: key }),
  });
}

function post(harness: { base: string }, path: string, body: unknown) {
  return fetch(`${harness.base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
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
