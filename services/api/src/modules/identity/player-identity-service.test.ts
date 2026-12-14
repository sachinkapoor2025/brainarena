import assert from "node:assert/strict";
import test from "node:test";
import type { RegistrationBoundaryRequest } from "@brainarena/shared-types";
import { createMemoryAdapters } from "../../adapters/memory.js";
import { createGuestSessionService } from "./guest-session-service.js";
import { createPlayerIdentityService } from "./player-identity-service.js";

const registration: RegistrationBoundaryRequest = {
  displayName: "Ananya",
  ageCategory: "18+",
  countryCode: "IN",
  guestSessionId: null,
  idempotencyKey: "register-key-1",
};

test("the first verified subject creates one player and a later lookup returns it", async () => {
  const { players, adapters } = harness();
  const created = await players.register({
    identity: { subject: "subject-1", emailVerified: true },
    request: registration,
    idempotencyKey: registration.idempotencyKey,
    untrusted: { ...registration },
  });
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  assert.equal(created.created, true);
  assert.equal(created.data.kind, "registered");
  assert.equal(created.data.emailVerified, true);
  assert.equal(created.data.status, "active");
  assert.equal("cognito" in created.data, false);
  const stored = await adapters.players.findByCognitoSubject("subject-1");
  assert.equal(stored?.playerId, created.data.playerId);
  assert.equal(stored?.cognito.provider, "cognito_user_pool");
  assert.equal("password" in (stored ?? {}), false);
  assert.equal(JSON.stringify(stored).includes("access-token"), false);
  const pending = await players.register({
    identity: { subject: "subject-2", emailVerified: false },
    request: { ...registration, displayName: "Ravi" },
    idempotencyKey: "register-key-2",
    untrusted: { ...registration, displayName: "Ravi" },
  });
  assert.equal(pending.ok && pending.data.status, "pending_verification");
  assert.equal(pending.ok && pending.data.emailVerified, false);
  const again = await players.register({
    identity: { subject: "subject-1", emailVerified: true },
    request: registration,
    idempotencyKey: "register-key-3",
    untrusted: { ...registration },
  });
  assert.equal(again.ok && again.data.playerId, created.data.playerId);
  assert.equal(again.ok && again.created, false);
  assert.equal(await adapters.players.findById("player-3"), null);
  const lookedUp = await players.resolve({ subject: "subject-1", emailVerified: true });
  assert.equal(lookedUp.ok && lookedUp.data.playerId, created.data.playerId);
  const unknown = await players.resolve({ subject: "missing-subject", emailVerified: true });
  assert.equal(unknown.ok, false);
  if (!unknown.ok) {
    assert.equal(unknown.code, "not_found");
  }
  const conflict = await players.register({
    identity: { subject: "subject-1", emailVerified: true },
    request: { ...registration, displayName: "Other" },
    idempotencyKey: "register-key-4",
    untrusted: { ...registration, displayName: "Other" },
  });
  assert.equal(conflict.ok, false);
  if (!conflict.ok) {
    assert.equal(conflict.code, "conflict");
  }
  const supplied = await players.register({
    identity: { subject: "subject-9", emailVerified: true },
    request: registration,
    idempotencyKey: "register-key-5",
    untrusted: { ...registration, playerId: "attacker" },
  });
  assert.equal(supplied.ok, false);
  if (!supplied.ok) {
    assert.equal(supplied.code, "client_identity_rejected");
  }
  assert.equal(await adapters.players.findByCognitoSubject("subject-9"), null);
});

test("registration does not merge a client-selected guest session", async () => {
  const { players, guests, adapters } = harness();
  const created = await guests.create("guest-key-01");
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  await guests.recordProgress({
    sessionId: created.data.session.id,
    completedChallengeId: "mango",
    points: 40,
    achievementIds: ["trophy"],
  });
  const registered = await players.register({
    identity: { subject: "subject-1", emailVerified: true },
    request: { ...registration, guestSessionId: created.data.session.id },
    idempotencyKey: registration.idempotencyKey,
    untrusted: { ...registration, guestSessionId: created.data.session.id },
  });
  assert.equal(registered.ok, true);
  const session = await adapters.guests.findById(created.data.session.id);
  assert.equal(session?.mergedIntoPlayerId, null);
  assert.equal(session?.progress.seasonPoints, 40);
  assert.equal(session?.merge.status, "pending");
});

test("one Cognito subject cannot be saved as two players", async () => {
  const { adapters } = harness();
  const first = await adapters.players.findById("missing");
  assert.equal(first, null);
  const player = {
    playerId: "player-1",
    kind: "registered" as const,
    cognito: { provider: "cognito_user_pool" as const, subject: "subject-1" },
    displayName: "Ananya",
    ageCategory: "18+" as const,
    countryCode: "IN",
    emailVerified: true,
    status: "active" as const,
    privacy: {
      worldLeaderboardVisibility: true,
      showRegisteredCountry: true,
      spoilerFreeShareCards: true,
    },
    aiHelper: { nudges: false, postCaseExplanation: false, strictSolo: false },
    notifications: {
      dailyCase: false,
      engagement: false,
      promotionalEmail: false,
      quietHours: { enabled: false, start: "22:00", end: "07:00", timeZone: "UTC" },
    },
    mergedGuestSessionIds: [],
  };
  await adapters.players.save(player);
  await assert.rejects(
    () => adapters.players.save({ ...player, playerId: "player-2" }),
    /cognito_subject_taken/,
  );
});

function harness() {
  const adapters = createMemoryAdapters();
  const clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };
  let sequence = 0;
  const ids = {
    next(prefix: string) {
      sequence += 1;
      return `${prefix}-${String(sequence)}`;
    },
  };
  const players = createPlayerIdentityService({
    players: adapters.players,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
  });
  const guests = createGuestSessionService({
    guests: adapters.guests,
    players: adapters.players,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
  });
  return { adapters, players, guests };
}
