import assert from "node:assert/strict";
import test from "node:test";
import { disconnectedCognitoRefreshSessionPort } from "../../auth/cognito-refresh-revocation.js";
import { createMemoryAdapters } from "../../adapters/memory.js";
import { createPlayerIdentityService } from "../identity/player-identity-service.js";
import { REGISTERED_ABSOLUTE_MS, REGISTERED_INACTIVITY_MS } from "../identity/session-policy.js";
import { PersistenceConflictError } from "../persistence-error.js";
import { createDeviceSessionService } from "./device-session-service.js";

const registration = {
  displayName: "Ananya",
  ageCategory: "18+" as const,
  countryCode: "IN",
  guestSessionId: null,
  idempotencyKey: "register-device-1",
};

test("device sessions follow the verified Cognito refresh session", async () => {
  const harness = createHarness();
  const player = await register(harness, "subject-1");
  const other = await register(harness, "subject-2", "register-device-2");
  const missing = await harness.devices.current({
    subject: "subject-1",
    emailVerified: true,
    originJti: null,
  });
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.code, "not_found");
  }
  const admitted = await harness.devices.admit({
    subject: "subject-1",
    emailVerified: true,
    originJti: "origin-a",
  });
  assert.equal(admitted.ok && admitted.data?.id, "origin-a");
  assert.equal(admitted.ok && admitted.data?.playerId, player.playerId);
  assert.equal(admitted.ok && admitted.data?.createdAt, "2026-06-01T00:00:00.000Z");
  assert.equal(admitted.ok && admitted.data?.revokedAt, null);
  assert.equal(
    admitted.ok && admitted.data?.absoluteExpiresAt,
    new Date(Date.parse("2026-06-01T00:00:00.000Z") + REGISTERED_ABSOLUTE_MS).toISOString(),
  );
  const current = await harness.devices.current({
    subject: "subject-1",
    emailVerified: true,
    originJti: "origin-a",
  });
  assert.equal(current.ok && current.data.id, "origin-a");
  await harness.devices.admit({
    subject: "subject-1",
    emailVerified: true,
    originJti: "origin-b",
  });
  await harness.devices.admit({
    subject: "subject-2",
    emailVerified: true,
    originJti: "origin-other",
  });
  const first = await harness.devices.list(
    { subject: "subject-1", emailVerified: true },
    { limit: 1 },
  );
  assert.equal(first.ok && first.data.items.length, 1);
  assert.equal(first.ok && first.data.nextCursor !== null, true);
  const second = await harness.devices.list(
    { subject: "subject-1", emailVerified: true },
    { limit: 1, cursor: first.ok ? first.data.nextCursor : null },
  );
  assert.equal(second.ok && second.data.items.length, 1);
  assert.equal(second.ok && second.data.nextCursor, null);
  const ids = [...(first.ok ? first.data.items : []), ...(second.ok ? second.data.items : [])].map(
    (session) => session.id,
  );
  assert.deepEqual(ids.sort(), ["origin-a", "origin-b"]);
  const foreign = await harness.devices.list({ subject: "subject-2", emailVerified: true }, {});
  assert.equal(foreign.ok && foreign.data.items.length, 1);
  assert.equal(foreign.ok && foreign.data.items[0]?.id, "origin-other");
  const empty = createHarness();
  await register(empty, "subject-3", "register-device-3");
  const none = await empty.devices.list({ subject: "subject-3", emailVerified: true }, {});
  assert.equal(none.ok && none.data.items.length, 0);
  const claimed = await harness.devices.revoke({
    identity: { subject: "subject-1", emailVerified: true, originJti: "origin-a" },
    sessionId: "origin-b",
    untrusted: { playerId: other.playerId, origin_jti: "client-session" },
  });
  assert.equal(claimed.ok, false);
  if (!claimed.ok) {
    assert.equal(claimed.code, "client_identity_rejected");
  }
  const clocked = await harness.devices.revoke({
    identity: { subject: "subject-1", emailVerified: true, originJti: "origin-a" },
    sessionId: "origin-b",
    untrusted: { createdAt: "2020-01-01T00:00:00.000Z" },
  });
  assert.equal(clocked.ok, false);
  if (!clocked.ok) {
    assert.equal(clocked.code, "client_clock_rejected");
  }
  const fingerprint = await harness.devices.revoke({
    identity: { subject: "subject-1", emailVerified: true, originJti: "origin-a" },
    sessionId: "origin-b",
    untrusted: { fingerprint: "abc", platform: "web" },
  });
  assert.equal(fingerprint.ok, false);
  const revoked = await harness.devices.revoke({
    identity: { subject: "subject-1", emailVerified: true, originJti: "origin-a" },
    sessionId: "origin-b",
    untrusted: {},
  });
  assert.equal(revoked.ok && revoked.data.revokedAt, "2026-06-01T00:00:00.000Z");
  const again = await harness.devices.revoke({
    identity: { subject: "subject-1", emailVerified: true, originJti: "origin-a" },
    sessionId: "origin-b",
    untrusted: {},
  });
  assert.equal(again.ok && again.data.revokedAt, "2026-06-01T00:00:00.000Z");
  const audit = await harness.adapters.audit.list();
  assert.equal(
    audit.filter((record) => record.action === "player_device_session_revoked").length,
    1,
  );
  const cross = await harness.devices.revoke({
    identity: { subject: "subject-2", emailVerified: true, originJti: "origin-other" },
    sessionId: "origin-a",
    untrusted: {},
  });
  assert.equal(cross.ok, false);
  if (!cross.ok) {
    assert.equal(cross.code, "not_found");
  }
  const stillActive = await harness.devices.current({
    subject: "subject-1",
    emailVerified: true,
    originJti: "origin-a",
  });
  assert.equal(stillActive.ok && stillActive.data.revokedAt, null);
  const blocked = await harness.devices.admit({
    subject: "subject-1",
    emailVerified: true,
    originJti: "origin-b",
  });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.code, "unauthenticated");
  }
  const stored = await harness.adapters.devices.findForPlayer(player.playerId, "origin-a");
  assert.deepEqual(Object.keys(stored ?? {}).sort(), [
    "absoluteExpiresAt",
    "createdAt",
    "id",
    "lastActiveAt",
    "playerId",
    "revokedAt",
  ]);
  assert.equal(JSON.stringify(stored).includes("accessToken"), false);
  assert.equal(JSON.stringify(stored).includes("refreshToken"), false);
  assert.equal(harness.devices.cognitoRefreshConnected(), false);
  const otherStored = await harness.adapters.devices.findForPlayer(other.playerId, "origin-other");
  assert.equal(otherStored?.revokedAt, null);
  await assert.rejects(
    () =>
      harness.adapters.devices.save({
        ...(stored ?? {
          id: "origin-a",
          playerId: player.playerId,
          createdAt: "2026-06-01T00:00:00.000Z",
          lastActiveAt: "2026-06-01T00:00:00.000Z",
          absoluteExpiresAt: "2026-08-30T00:00:00.000Z",
          revokedAt: null,
        }),
        id: "origin-b",
        revokedAt: null,
      }),
    (error: unknown) =>
      error instanceof PersistenceConflictError && error.persistenceCode === "conditional_failed",
  );
});

test("an expired application session does not stay active", async () => {
  let current = Date.parse("2026-06-01T00:00:00.000Z");
  const harness = createHarness(() => new Date(current).toISOString());
  await register(harness, "subject-1");
  await harness.devices.admit({ subject: "subject-1", emailVerified: true, originJti: "origin-a" });
  await harness.devices.admit({ subject: "subject-1", emailVerified: true, originJti: "origin-b" });
  current += REGISTERED_INACTIVITY_MS;
  const expired = await harness.devices.admit({
    subject: "subject-1",
    emailVerified: true,
    originJti: "origin-a",
  });
  assert.equal(expired.ok, false);
  if (!expired.ok) {
    assert.equal(expired.code, "session_expired");
  }
  const kept = await harness.adapters.devices.findForPlayer(
    (await harness.adapters.players.findByCognitoSubject("subject-1"))?.playerId ?? "",
    "origin-b",
  );
  assert.equal(kept?.revokedAt, null);
});

function createHarness(nowIso: () => string = () => "2026-06-01T00:00:00.000Z") {
  const adapters = createMemoryAdapters();
  const clock = { nowIso };
  let sequence = 0;
  const ids = {
    next(prefix: string) {
      sequence += 1;
      return `${prefix}-${String(sequence)}`;
    },
  };
  const identity = createPlayerIdentityService({
    players: adapters.players,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
  });
  const devices = createDeviceSessionService({
    players: adapters.players,
    devices: adapters.devices,
    audit: adapters.audit,
    clock,
    cognito: disconnectedCognitoRefreshSessionPort(),
  });
  return { adapters, identity, devices };
}

async function register(
  harness: ReturnType<typeof createHarness>,
  subject: string,
  idempotencyKey = "register-device-1",
) {
  const created = await harness.identity.register({
    identity: { subject, emailVerified: true },
    request: { ...registration, idempotencyKey },
    idempotencyKey,
    untrusted: { ...registration, idempotencyKey },
  });
  assert.equal(created.ok, true);
  if (!created.ok) {
    throw new Error("player was not registered");
  }
  return created.data;
}
