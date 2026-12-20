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

test("player authentication, verified access, sign-out, and one guest transfer", async () => {
  const harness = await listen();
  try {
    const rejected = await post(harness, "/auth/sign-up", {
      email: "ada@example.com",
      password,
      playerId: "attacker",
    });
    assert.equal(rejected.status, 400);
    const rejectedBody = (await rejected.json()) as { error: { code: string; message: string } };
    assert.equal(rejectedBody.error.code, "client_identity_rejected");
    assert.equal(JSON.stringify(rejectedBody).includes(password), false);

    const invalid = await post(harness, "/auth/sign-up", {
      email: "ada@example.com",
      password: "short",
    });
    assert.equal(invalid.status, 400);
    const created = await post(harness, "/auth/sign-up", { email: "Ada@Example.com", password });
    assert.equal(created.status, 200);
    assert.deepEqual(await created.json(), { ok: true, data: { verificationRequired: true } });
    const named = await post(harness, "/auth/sign-up", {
      email: "nitin@example.com",
      password,
      name: "Nitin Bhatt",
    });
    assert.equal(named.status, 200);
    const roleAttempt = await post(harness, "/auth/sign-up", {
      email: "role@example.com",
      password,
      role: "super_admin",
    });
    assert.equal(roleAttempt.status, 400);
    const groupsAttempt = await post(harness, "/auth/sign-up", {
      email: "groups@example.com",
      password,
      groups: ["super_admin"],
    });
    assert.equal(groupsAttempt.status, 400);
    const duplicate = await post(harness, "/auth/sign-up", {
      email: "ada@example.com",
      password: "another-horse-battery",
    });
    assert.deepEqual(await duplicate.json(), { ok: true, data: { verificationRequired: true } });

    const unconfirmed = await post(harness, "/auth/sign-in", {
      email: "ada@example.com",
      password,
    });
    assert.equal(unconfirmed.status, 403);
    const unconfirmedBody = (await unconfirmed.json()) as {
      error: { code: string; message: string };
    };
    assert.equal(unconfirmedBody.error.code, "verification_required");
    assert.equal(JSON.stringify(unconfirmedBody).includes("accessToken"), false);
    assert.equal(JSON.stringify(unconfirmedBody).includes(password), false);

    const badCode = await post(harness, "/auth/confirm", {
      email: "ada@example.com",
      code: "000000",
    });
    assert.equal(badCode.status, 400);
    const badCodeBody = (await badCode.json()) as { error: { message: string } };
    assert.equal(badCodeBody.error.message, "The code is not valid.");
    const code = harness.directory.testing.confirmationCode("ada@example.com");
    assert.ok(code !== null);
    const confirmed = await post(harness, "/auth/confirm", { email: "ada@example.com", code });
    assert.equal(confirmed.status, 200);

    const unknown = await post(harness, "/auth/sign-in", {
      email: "missing@example.com",
      password,
    });
    const mismatch = await post(harness, "/auth/sign-in", {
      email: "ada@example.com",
      password: "another-horse-battery",
    });
    const unknownBody = (await unknown.json()) as { error: { message: string } };
    const mismatchBody = (await mismatch.json()) as { error: { message: string } };
    assert.equal(unknown.status, 401);
    assert.equal(mismatch.status, 401);
    assert.equal(unknownBody.error.message, mismatchBody.error.message);
    assert.equal(unknownBody.error.message, "The email or password is not valid.");

    const signed = await post(harness, "/auth/sign-in", { email: "ada@example.com", password });
    assert.equal(signed.status, 200);
    const session = (await signed.json()) as {
      data: { accessToken: string; expiresIn: number; tokenType: string };
    };
    assert.equal(session.data.tokenType, "Bearer");
    assert.equal(session.data.expiresIn, 3600);
    assert.equal(JSON.stringify(session).includes(password), false);
    const registered = await fetch(`${harness.base}/players`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": "register-ada",
        authorization: `Bearer ${session.data.accessToken}`,
      },
      body: JSON.stringify({
        displayName: "Ada",
        ageCategory: "18+",
        countryCode: "IN",
        guestSessionId: null,
        idempotencyKey: "register-ada",
      }),
    });
    assert.equal(registered.status, 201);
    const profile = (await registered.json()) as {
      data: { playerId: string; emailVerified: boolean };
    };
    assert.equal(profile.data.emailVerified, true);
    assert.notEqual(profile.data.playerId, "attacker");

    const current = await fetch(`${harness.base}/players/me`, {
      headers: { authorization: `Bearer ${session.data.accessToken}` },
    });
    assert.equal(current.status, 200);
    const expired = await fetch(`${harness.base}/players/me`, {
      headers: { authorization: `Bearer ${harness.expired()}` },
    });
    const idToken = await fetch(`${harness.base}/players/me`, {
      headers: { authorization: `Bearer ${harness.idToken()}` },
    });
    const wrongClient = await fetch(`${harness.base}/players/me`, {
      headers: { authorization: `Bearer ${harness.wrongClient()}` },
    });
    const tampered = await fetch(`${harness.base}/players/me`, {
      headers: { authorization: `Bearer ${tamper(session.data.accessToken)}` },
    });
    assert.equal(expired.status, 401);
    assert.equal(idToken.status, 401);
    assert.equal(wrongClient.status, 401);
    assert.equal(tampered.status, 401);
    const expiredBody = (await expired.json()) as { error: { message: string } };
    const idBody = (await idToken.json()) as { error: { message: string } };
    assert.equal(expiredBody.error.message, "The access token is expired.");
    assert.equal(idBody.error.message, "An access token is required.");

    const guest = await fetch(`${harness.base}/guest-sessions`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "guest-ada" },
      body: "{}",
    });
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
    const merged = await merge(
      harness,
      "merge-ada",
      session.data.accessToken,
      guestBody.data.credential,
    );
    assert.equal(merged.status, 200);
    const mergedBody = (await merged.json()) as { data: { pointsApplied: number; points: number } };
    assert.equal(mergedBody.data.pointsApplied, 25);
    assert.equal(mergedBody.data.points, 25);
    const again = await merge(
      harness,
      "merge-ada-2",
      session.data.accessToken,
      guestBody.data.credential,
    );
    assert.equal(again.status, 200);
    const againBody = (await again.json()) as { data: { pointsApplied: number } };
    assert.equal(againBody.data.pointsApplied, 0);
    assert.equal(JSON.stringify(mergedBody).includes(guestBody.data.credential), false);

    const signedOut = await fetch(`${harness.base}/auth/sign-out`, {
      method: "POST",
      headers: { authorization: `Bearer ${session.data.accessToken}` },
    });
    assert.equal(signedOut.status, 200);
    const signedOutBody = (await signedOut.json()) as {
      data: { signedOut: boolean; refreshRevocation: string };
    };
    assert.deepEqual(signedOutBody.data, { signedOut: true, refreshRevocation: "not_connected" });
    const after = await fetch(`${harness.base}/players/me`, {
      headers: { authorization: `Bearer ${session.data.accessToken}` },
    });
    assert.equal(after.status, 401);
    const afterBody = (await after.json()) as { error: { message: string } };
    assert.equal(afterBody.error.message, "This application session was revoked.");
    assert.equal(JSON.stringify(afterBody).includes(session.data.accessToken), false);

    const forgotMissing = await post(harness, "/auth/forgot-password", {
      email: "nobody@example.com",
    });
    const forgotKnown = await post(harness, "/auth/forgot-password", { email: "ada@example.com" });
    assert.deepEqual(await forgotMissing.json(), { ok: true, data: { accepted: true } });
    assert.deepEqual(await forgotKnown.json(), { ok: true, data: { accepted: true } });
    const badReset = await post(harness, "/auth/confirm-forgot-password", {
      email: "ada@example.com",
      code: "000000",
      password: "fresh-horse-battery",
    });
    assert.equal(badReset.status, 400);
    const recovery = harness.directory.testing.recoveryCode("ada@example.com");
    assert.ok(recovery !== null);
    const reset = await post(harness, "/auth/confirm-forgot-password", {
      email: "ada@example.com",
      code: recovery,
      password: "fresh-horse-battery",
    });
    assert.equal(reset.status, 200);
    const refreshed = await post(harness, "/auth/sign-in", {
      email: "ada@example.com",
      password: "fresh-horse-battery",
    });
    assert.equal(refreshed.status, 200);
    const refreshedBody = await refreshed.json();
    assert.equal(JSON.stringify(refreshedBody).includes("fresh-horse-battery"), false);
    assert.equal(JSON.stringify(refreshedBody).includes(recovery), false);
  } finally {
    await close(harness.server);
  }
});

test("auth routes fail closed when Cognito configuration is missing", async () => {
  const adapters = createMemoryAdapters();
  const clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };
  const server = startServer(
    0,
    "127.0.0.1",
    createApplication({ adapters, clock, playerDirectory: null }),
  );
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/auth/sign-in`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "ada@example.com", password }),
    });
    assert.equal(response.status, 503);
    const body = (await response.json()) as { error: { code: string; message: string } };
    assert.equal(body.error.code, "policy_unconfigured");
    assert.equal(body.error.message, "Authentication is not configured.");
    assert.equal(JSON.stringify(body).includes(password), false);
    assert.equal(JSON.stringify(body).includes("UserNotFound"), false);
  } finally {
    await close(server);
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
  return {
    adapters,
    directory,
    server,
    base: `http://127.0.0.1:${address.port}`,
    expired: () =>
      fixture.sign(
        fixture.accessClaims({ sub: "subject-1", iat: issuedAt - 7200, exp: issuedAt - 3600 }),
      ),
    idToken: () => fixture.sign(fixture.accessClaims({ token_use: "id", email_verified: true })),
    wrongClient: () => fixture.sign(fixture.accessClaims({ client_id: "differentclientid" })),
  };
}

function post(harness: { base: string }, path: string, body: unknown): Promise<Response> {
  return fetch(`${harness.base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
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

function tamper(token: string): string {
  const parts = token.split(".");
  const signature = parts[2];
  if (signature === undefined) {
    return `${token}x`;
  }
  const replacement = signature[0] === "A" ? "B" : "A";
  return `${parts[0]}.${parts[1]}.${replacement}${signature.slice(1)}`;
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
