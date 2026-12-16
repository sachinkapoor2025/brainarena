import assert from "node:assert/strict";
import test from "node:test";
import type { RegisteredPlayer } from "@brainarena/shared-types";
import { createMemoryAdapters } from "../../adapters/memory.js";
import { createGuestSessionService, type GuestSessionService } from "./guest-session-service.js";
import { GUEST_INACTIVITY_MS, GUEST_TOKEN_TTL_MS } from "./session-policy.js";

function harness() {
  const adapters = createMemoryAdapters();
  let current = Date.parse("2026-06-01T00:00:00.000Z");
  const clock = {
    nowIso: () => new Date(current).toISOString(),
    advance(ms: number) {
      current += ms;
    },
  };
  let sequence = 0;
  const guests = createGuestSessionService({
    guests: adapters.guests,
    players: adapters.players,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids: {
      next(prefix: string) {
        sequence += 1;
        return `${prefix}-${String(sequence)}`;
      },
    },
  });
  return { adapters, clock, guests };
}

function player(id: string): RegisteredPlayer {
  return {
    playerId: id,
    kind: "registered",
    cognito: { provider: "cognito_user_pool", subject: `sub-${id}` },
    displayName: "Ananya",
    ageCategory: "18+",
    countryCode: "IN",
    emailVerified: true,
    status: "active",
    privacy: {
      worldLeaderboardVisibility: true,
      showRegisteredCountry: true,
      spoilerFreeShareCards: true,
    },
    aiHelper: { nudges: true, postCaseExplanation: true, strictSolo: false },
    notifications: {
      dailyCase: true,
      engagement: true,
      promotionalEmail: false,
      quietHours: { enabled: false, start: "22:00", end: "08:00", timeZone: "UTC" },
    },
    mergedGuestSessionIds: [],
  };
}

test("a guest session is created and retrieved by the server credential", async () => {
  const { guests, clock } = harness();
  const created = await guests.create("create-key-1");
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  assert.equal(created.data.session.kind, "server-issued");
  assert.equal(created.data.session.id, "guest-1");
  assert.equal(created.data.credential, "gst-2");
  assert.equal(
    created.data.session.tokenExpiresAt,
    new Date(Date.parse(clock.nowIso()) + GUEST_TOKEN_TTL_MS).toISOString(),
  );
  const current = await guests.getByCredential(created.data.credential);
  assert.equal(current.ok && current.data.id, created.data.session.id);
  const again = await guests.create("create-key-1");
  assert.equal(again.ok && again.data.credential, created.data.credential);
  assert.equal(again.ok && again.data.session.id, created.data.session.id);
});

test("two guest sessions receive different server identities", async () => {
  const { guests } = harness();
  const first = await mustCreate(guests);
  const second = await mustCreate(guests);
  assert.notEqual(first.session.id, second.session.id);
  assert.notEqual(first.credential, second.credential);
  const replay = await guests.create("create-key-1");
  assert.equal(replay.ok && replay.data.session.id, first.session.id);
  assert.equal(replay.ok && replay.data.credential, first.credential);
});

test("a valid guest request records activity and an expired credential stays rejected", async () => {
  const { guests, clock } = harness();
  const created = await mustCreate(guests);
  clock.advance(60 * 60 * 1000);
  const active = await guests.getByCredential(created.credential);
  assert.equal(active.ok, true);
  if (!active.ok) {
    return;
  }
  assert.equal(active.data.lastActivityAt, clock.nowIso());
  assert.equal(active.data.tokenExpiresAt, created.session.tokenExpiresAt);
  clock.advance(GUEST_INACTIVITY_MS - 1000);
  const still = await guests.getByCredential(created.credential);
  assert.equal(still.ok, true);
  clock.advance(GUEST_INACTIVITY_MS);
  const expired = await guests.getByCredential(created.credential);
  assert.equal(expired.ok, false);
  if (!expired.ok) {
    assert.equal(expired.code, "session_expired");
  }
});

test("guest progress stays with the credential that earned it", async () => {
  const { guests } = harness();
  const first = await mustCreate(guests);
  const second = await mustCreate(guests);
  const recorded = await guests.recordProgress({
    sessionId: first.session.id,
    completedChallengeId: "mango",
    points: 85,
    achievementIds: [],
  });
  assert.equal(recorded.ok && recorded.data.progress.seasonPoints, 85);
  const own = await guests.progress(first.credential);
  const other = await guests.progress(second.credential);
  assert.equal(own.ok && own.data.profile.kind, "guest");
  assert.equal(own.ok && own.data.progress.seasonPoints, 85);
  assert.deepEqual(own.ok ? own.data.progress.completedChallengeIds : [], ["mango"]);
  assert.equal(JSON.stringify(own.ok ? own.data : null).includes(first.session.id), false);
  assert.equal(other.ok && other.data.progress.seasonPoints, 0);
  const missing = await guests.progress("not-a-real-credential");
  assert.equal(missing.ok, false);
});

test("an unknown guest session and an unknown credential are rejected", async () => {
  const { guests } = harness();
  const unknown = await guests.getById("guest-missing");
  assert.equal(unknown.ok, false);
  if (!unknown.ok) {
    assert.equal(unknown.code, "not_found");
  }
  const credential = await guests.getByCredential("not-a-real-credential");
  assert.equal(credential.ok, false);
  if (!credential.ok) {
    assert.equal(credential.code, "unauthenticated");
  }
});

test("an inactive guest session expires and cannot be refreshed by a client clock", async () => {
  const { guests, clock } = harness();
  const created = await guests.create("create-key-2");
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  clock.advance(GUEST_INACTIVITY_MS);
  const expired = await guests.getByCredential(created.data.credential);
  assert.equal(expired.ok, false);
  if (!expired.ok) {
    assert.equal(expired.code, "session_expired");
  }
  const stored = await guests.getById(created.data.session.id);
  assert.equal(stored.ok, false);
});

test("guest progress and achievements merge once and do not duplicate", async () => {
  const { adapters, guests } = harness();
  await adapters.players.save(player("player-a"));
  await adapters.players.save(player("player-b"));
  const created = await mustCreate(guests);
  const first = await guests.recordProgress({
    sessionId: created.session.id,
    completedChallengeId: "mango",
    points: 85,
    achievementIds: ["first-clear"],
  });
  const repeat = await guests.recordProgress({
    sessionId: created.session.id,
    completedChallengeId: "mango",
    points: 85,
    achievementIds: ["first-clear"],
  });
  const second = await guests.recordProgress({
    sessionId: created.session.id,
    completedChallengeId: "second-case",
    points: 15,
    achievementIds: ["first-clear", "second-clear"],
  });
  assert.equal(first.ok && first.data.progress.seasonPoints, 85);
  assert.equal(repeat.ok && repeat.data.progress.seasonPoints, 85);
  assert.equal(second.ok && second.data.progress.seasonPoints, 100);
  assert.deepEqual(second.ok ? second.data.progress.achievementIds : [], [
    "first-clear",
    "second-clear",
  ]);
  const merged = await guests.merge({
    guestSessionId: created.session.id,
    playerId: "player-a",
    idempotencyKey: "merge-key-1",
  });
  assert.equal(merged.ok, true);
  if (!merged.ok) {
    return;
  }
  assert.equal(merged.data.pointsApplied, 100);
  assert.equal(merged.data.session.mergedIntoPlayerId, "player-a");
  const retry = await guests.merge({
    guestSessionId: created.session.id,
    playerId: "player-a",
    idempotencyKey: "merge-key-1",
  });
  const otherKey = await guests.merge({
    guestSessionId: created.session.id,
    playerId: "player-a",
    idempotencyKey: "merge-key-2",
  });
  assert.equal(retry.ok && retry.data.pointsApplied, 0);
  assert.equal(retry.ok && retry.data.points, 100);
  assert.deepEqual(retry.ok ? retry.data.achievementIds : [], ["first-clear", "second-clear"]);
  assert.equal((await adapters.achievements.findAwards("player-a")).items.length, 0);
  assert.deepEqual(await guests.mergedAchievementIds("player-a"), ["first-clear", "second-clear"]);
  assert.deepEqual(await guests.mergedAchievementIds("player-b"), []);
  assert.equal(otherKey.ok && otherKey.data.pointsApplied, 0);
  const audits = await adapters.audit.list();
  assert.equal(audits.filter((record) => record.action === "guest_progress_merged").length, 1);
});

test("a guest session cannot be merged into a second account", async () => {
  const { adapters, guests } = harness();
  await adapters.players.save(player("player-a"));
  await adapters.players.save(player("player-b"));
  const created = await mustCreate(guests);
  await guests.recordProgress({
    sessionId: created.session.id,
    completedChallengeId: "mango",
    points: 85,
    achievementIds: ["first-clear"],
  });
  const merged = await guests.merge({
    guestSessionId: created.session.id,
    playerId: "player-a",
    idempotencyKey: "merge-key-3",
  });
  assert.equal(merged.ok, true);
  const other = await guests.merge({
    guestSessionId: created.session.id,
    playerId: "player-b",
    idempotencyKey: "merge-key-4",
  });
  assert.equal(other.ok, false);
  if (!other.ok) {
    assert.equal(other.code, "conflict");
  }
  const stored = await adapters.guests.findById(created.session.id);
  assert.equal(stored?.mergedIntoPlayerId, "player-a");
  assert.equal(stored?.merge.points, 85);
});

test("an unknown or expired guest session cannot be merged", async () => {
  const { adapters, guests, clock } = harness();
  await adapters.players.save(player("player-a"));
  const unknown = await guests.merge({
    guestSessionId: "client-made-guest",
    playerId: "player-a",
    idempotencyKey: "merge-key-5",
  });
  assert.equal(unknown.ok, false);
  if (!unknown.ok) {
    assert.equal(unknown.code, "not_found");
  }
  const created = await mustCreate(guests);
  clock.advance(GUEST_INACTIVITY_MS);
  const expired = await guests.merge({
    guestSessionId: created.session.id,
    playerId: "player-a",
    idempotencyKey: "merge-key-6",
  });
  assert.equal(expired.ok, false);
  if (!expired.ok) {
    assert.equal(expired.code, "session_expired");
  }
  const stored = await adapters.guests.findById(created.session.id);
  assert.equal(stored?.merge.points, 0);
  assert.equal(stored?.mergedIntoPlayerId, null);
});

let guestKey = 0;

async function mustCreate(guests: GuestSessionService) {
  guestKey += 1;
  const created = await guests.create(`create-key-${String(guestKey)}`);
  assert.equal(created.ok, true);
  if (!created.ok) {
    throw new Error("guest session was not created");
  }
  return created.data;
}
