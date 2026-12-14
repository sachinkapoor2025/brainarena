import assert from "node:assert/strict";
import test from "node:test";
import type { RegistrationBoundaryRequest } from "@brainarena/shared-types";
import { createMemoryAdapters } from "../../adapters/memory.js";
import { createPlayerIdentityService } from "../identity/player-identity-service.js";
import { createPlayerAccountService } from "./player-account-service.js";

const fixtureGraceMs = 3_600_000;
const registration: RegistrationBoundaryRequest = {
  displayName: "Ananya",
  ageCategory: "18+",
  countryCode: "IN",
  guestSessionId: null,
  idempotencyKey: "register-key-1",
};

test("a player can read and update their own profile without changing server fields", async () => {
  const { accounts, identity, adapters } = harness();
  const created = await register(identity, "subject-1", true);
  const profile = await identity.resolve({ subject: "subject-1", emailVerified: true });
  assert.equal(profile.ok && profile.data.playerId, created.playerId);
  const updated = await accounts.updateProfile({
    identity: { subject: "subject-1", emailVerified: true },
    request: { displayName: "Ananya Rao" },
    untrusted: { displayName: "Ananya Rao" },
  });
  assert.equal(updated.ok && updated.data.displayName, "Ananya Rao");
  assert.equal(updated.ok && updated.data.playerId, created.playerId);
  assert.equal(updated.ok && updated.data.status, "active");
  assert.equal(updated.ok && updated.data.countryCode, "IN");
  const stored = await adapters.players.findByCognitoSubject("subject-1");
  assert.equal(stored?.cognito.subject, "subject-1");
  assert.equal(stored?.emailVerified, true);
  const unknown = await accounts.updateProfile({
    identity: { subject: "subject-1", emailVerified: true },
    request: { displayName: "Ananya Rao" },
    untrusted: { displayName: "Ananya Rao", nickname: "Ani" },
  });
  assert.equal(unknown.ok, false);
  if (!unknown.ok) {
    assert.equal(unknown.code, "validation_error");
  }
  const status = await accounts.updateProfile({
    identity: { subject: "subject-1", emailVerified: true },
    request: { displayName: "Ananya Rao" },
    untrusted: { displayName: "Ananya Rao", status: "deleted" },
  });
  assert.equal(status.ok, false);
  if (!status.ok) {
    assert.equal(status.code, "client_identity_rejected");
  }
  const other = await accounts.updateProfile({
    identity: { subject: "subject-1", emailVerified: true },
    request: { displayName: "Ananya Rao" },
    untrusted: { displayName: "Ananya Rao", playerId: "player-9" },
  });
  assert.equal(other.ok, false);
  if (!other.ok) {
    assert.equal(other.code, "client_identity_rejected");
  }
  const after = await adapters.players.findById(created.playerId);
  assert.equal(after?.displayName, "Ananya Rao");
  assert.equal(after?.status, "active");
  assert.equal(after?.playerId, created.playerId);
});

test("privacy updates stay on the authenticated player", async () => {
  const { accounts, identity, adapters } = harness();
  await register(identity, "subject-1", true);
  await register(identity, "subject-2", true, "Ravi");
  const initial = await accounts.privacy({ subject: "subject-1", emailVerified: true });
  assert.equal(initial.ok && initial.data.worldLeaderboardVisibility, true);
  const updated = await accounts.updatePrivacy({
    identity: { subject: "subject-1", emailVerified: true },
    request: {
      worldLeaderboardVisibility: false,
      showRegisteredCountry: false,
      spoilerFreeShareCards: true,
    },
    untrusted: {
      worldLeaderboardVisibility: false,
      showRegisteredCountry: false,
      spoilerFreeShareCards: true,
    },
  });
  assert.equal(updated.ok && updated.data.worldLeaderboardVisibility, false);
  const stored = await adapters.players.findByCognitoSubject("subject-1");
  assert.equal(stored?.aiHelper.nudges, false);
  assert.equal(stored?.notifications.dailyCase, false);
  const other = await accounts.privacy({ subject: "subject-2", emailVerified: true });
  assert.equal(other.ok && other.data.worldLeaderboardVisibility, true);
  const extra = await accounts.updatePrivacy({
    identity: { subject: "subject-1", emailVerified: true },
    request: {
      worldLeaderboardVisibility: false,
      showRegisteredCountry: false,
      spoilerFreeShareCards: true,
    },
    untrusted: {
      worldLeaderboardVisibility: false,
      showRegisteredCountry: false,
      spoilerFreeShareCards: true,
      nudges: true,
    },
  });
  assert.equal(extra.ok, false);
  if (!extra.ok) {
    assert.equal(extra.code, "validation_error");
  }
  const role = await accounts.updatePrivacy({
    identity: { subject: "subject-1", emailVerified: true },
    request: {
      worldLeaderboardVisibility: false,
      showRegisteredCountry: false,
      spoilerFreeShareCards: true,
    },
    untrusted: {
      worldLeaderboardVisibility: false,
      showRegisteredCountry: false,
      spoilerFreeShareCards: true,
      role: "super_admin",
    },
  });
  assert.equal(role.ok, false);
  if (!role.ok) {
    assert.equal(role.code, "client_identity_rejected");
  }
});

test("deletion follows the server clock and does not erase the player", async () => {
  const configured = harness(fixtureGraceMs);
  const player = await register(configured.identity, "subject-1", true);
  const unconfigured = harness(null);
  await register(unconfigured.identity, "subject-1", true);
  const blocked = await unconfigured.accounts.requestDeletion({
    identity: { subject: "subject-1", emailVerified: true },
    idempotencyKey: "delete-key-1",
    untrusted: { confirmation: "DELETE", idempotencyKey: "delete-key-1" },
  });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.code, "policy_unconfigured");
  }
  assert.equal(
    (await unconfigured.adapters.players.findByCognitoSubject("subject-1"))?.status,
    "active",
  );
  const deadline = await configured.accounts.requestDeletion({
    identity: { subject: "subject-1", emailVerified: true },
    idempotencyKey: "delete-key-1",
    untrusted: {
      confirmation: "DELETE",
      idempotencyKey: "delete-key-1",
      graceEndsAt: "2030-01-01T00:00:00.000Z",
    },
  });
  assert.equal(deadline.ok, false);
  if (!deadline.ok) {
    assert.equal(deadline.code, "client_clock_rejected");
  }
  const requested = await configured.accounts.requestDeletion({
    identity: { subject: "subject-1", emailVerified: true },
    idempotencyKey: "delete-key-1",
    untrusted: { confirmation: "DELETE", idempotencyKey: "delete-key-1" },
  });
  assert.equal(requested.ok && requested.data.status, "deletion_grace");
  if (!requested.ok) {
    return;
  }
  assert.equal(
    requested.data.graceEndsAt,
    new Date(Date.parse(configured.clock.nowIso()) + fixtureGraceMs).toISOString(),
  );
  assert.equal(requested.data.sessionsRevoked, false);
  const current = await configured.accounts.currentDeletion({
    subject: "subject-1",
    emailVerified: true,
  });
  assert.equal(current.ok && current.data.graceEndsAt, requested.data.graceEndsAt);
  const replay = await configured.accounts.requestDeletion({
    identity: { subject: "subject-1", emailVerified: true },
    idempotencyKey: "delete-key-1",
    untrusted: { confirmation: "DELETE", idempotencyKey: "delete-key-1" },
  });
  assert.equal(replay.ok && replay.data.graceEndsAt, requested.data.graceEndsAt);
  const duplicate = await configured.accounts.requestDeletion({
    identity: { subject: "subject-1", emailVerified: true },
    idempotencyKey: "delete-key-2",
    untrusted: { confirmation: "DELETE", idempotencyKey: "delete-key-2" },
  });
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) {
    assert.equal(duplicate.code, "conflict");
  }
  configured.clock.advance(60_000);
  const cancelled = await configured.accounts.cancelDeletion({
    identity: { subject: "subject-1", emailVerified: true },
    untrusted: {},
  });
  assert.equal(cancelled.ok && cancelled.data.status, "active");
  assert.equal(cancelled.ok && cancelled.data.graceEndsAt, null);
  const again = await configured.accounts.cancelDeletion({
    identity: { subject: "subject-1", emailVerified: true },
    untrusted: {},
  });
  assert.equal(again.ok && again.data.status, "active");
  const gone = await configured.accounts.currentDeletion({
    subject: "subject-1",
    emailVerified: true,
  });
  assert.equal(gone.ok, false);
  if (!gone.ok) {
    assert.equal(gone.code, "not_found");
  }
  const stored = await configured.adapters.players.findById(player.playerId);
  assert.equal(stored?.status, "active");
  assert.notEqual(stored?.status, "deleted");
  const audit = await configured.adapters.audit.list();
  assert.equal(audit.filter((record) => record.action === "account_deletion_requested").length, 1);
  assert.equal(audit.filter((record) => record.action === "account_deletion_cancelled").length, 1);
  assert.equal(
    audit.some((record) => record.action === "account_deletion_finalized"),
    false,
  );
  assert.equal(player.playerId.length > 0, true);
  assert.equal(configured.clock.nowIso(), "2026-06-01T00:01:00.000Z");
});

test("cancellation is rejected when no deletion request exists", async () => {
  const { accounts, identity } = harness(fixtureGraceMs);
  await register(identity, "subject-1", false);
  const pending = await accounts.cancelDeletion({
    identity: { subject: "subject-1", emailVerified: false },
    untrusted: {},
  });
  assert.equal(pending.ok, false);
  if (!pending.ok) {
    assert.equal(pending.code, "invalid_transition");
  }
  const active = harness(fixtureGraceMs);
  await register(active.identity, "subject-2", true);
  const rejected = await active.accounts.cancelDeletion({
    identity: { subject: "subject-2", emailVerified: true },
    untrusted: { status: "deleted" },
  });
  assert.equal(rejected.ok, false);
  if (!rejected.ok) {
    assert.equal(rejected.code, "client_identity_rejected");
  }
});

test("ai helper and notification preferences update only submitted fields", async () => {
  const { accounts, identity, adapters } = harness();
  const player = await register(identity, "subject-1", true);
  const other = await register(identity, "subject-2", true, "Other");
  const ai = await accounts.aiPreferences({ subject: "subject-1", emailVerified: true });
  assert.equal(ai.ok && ai.data.strictSolo, false);
  const partial = await accounts.updateAiPreferences({
    identity: { subject: "subject-1", emailVerified: true },
    request: { strictSolo: true },
    untrusted: { strictSolo: true },
  });
  assert.equal(partial.ok && partial.data.strictSolo, true);
  assert.equal(partial.ok && partial.data.nudges, false);
  assert.equal(partial.ok && partial.data.postCaseExplanation, false);
  const unknown = await accounts.updateAiPreferences({
    identity: { subject: "subject-1", emailVerified: true },
    request: { nudges: true },
    untrusted: { nudges: true, model: "external" },
  });
  assert.equal(unknown.ok, false);
  if (!unknown.ok) {
    assert.equal(unknown.code, "validation_error");
  }
  const protectedField = await accounts.updateAiPreferences({
    identity: { subject: "subject-1", emailVerified: true },
    request: { nudges: true },
    untrusted: { nudges: true, playerId: other.playerId, role: "admin" },
  });
  assert.equal(protectedField.ok, false);
  if (!protectedField.ok) {
    assert.equal(protectedField.code, "client_identity_rejected");
  }
  const notifications = await accounts.notificationPreferences({
    subject: "subject-1",
    emailVerified: true,
  });
  assert.equal(notifications.ok && notifications.data.dailyCase, false);
  assert.equal(notifications.ok && notifications.data.quietHours.timeZone, "UTC");
  const quiet = await accounts.updateNotificationPreferences({
    identity: { subject: "subject-1", emailVerified: true },
    request: { dailyCase: true, quietHours: { enabled: true, start: "22:00", end: "07:00" } },
    untrusted: { dailyCase: true, quietHours: { enabled: true, start: "22:00", end: "07:00" } },
  });
  assert.equal(quiet.ok && quiet.data.dailyCase, true);
  assert.equal(quiet.ok && quiet.data.engagement, false);
  assert.equal(quiet.ok && quiet.data.quietHours.enabled, true);
  assert.equal(quiet.ok && quiet.data.quietHours.timeZone, "UTC");
  const storedZone = await adapters.players.findById(player.playerId);
  if (storedZone === null) {
    throw new Error("player was not stored");
  }
  await adapters.players.save({
    ...storedZone,
    notifications: {
      ...storedZone.notifications,
      quietHours: { ...storedZone.notifications.quietHours, timeZone: "Asia/Kolkata" },
    },
  });
  const keptZone = await accounts.updateNotificationPreferences({
    identity: { subject: "subject-1", emailVerified: true },
    request: { quietHours: { start: "21:30" } },
    untrusted: { quietHours: { start: "21:30" } },
  });
  assert.equal(keptZone.ok && keptZone.data.quietHours.timeZone, "Asia/Kolkata");
  assert.equal(keptZone.ok && keptZone.data.quietHours.end, "07:00");
  assert.equal(keptZone.ok && keptZone.data.dailyCase, true);
  const invalidTime = await accounts.updateNotificationPreferences({
    identity: { subject: "subject-1", emailVerified: true },
    request: { quietHours: { start: "25:00" } },
    untrusted: { quietHours: { start: "25:00" } },
  });
  assert.equal(invalidTime.ok, false);
  if (!invalidTime.ok) {
    assert.equal(invalidTime.code, "validation_error");
  }
  const shortTime = await accounts.updateNotificationPreferences({
    identity: { subject: "subject-1", emailVerified: true },
    request: { quietHours: { end: "9:00" } },
    untrusted: { quietHours: { end: "9:00" } },
  });
  assert.equal(shortTime.ok, false);
  const badChannel = await accounts.updateNotificationPreferences({
    identity: { subject: "subject-1", emailVerified: true },
    request: { dailyCase: true },
    untrusted: { dailyCase: "yes" },
  });
  assert.equal(badChannel.ok, false);
  const scheduled = await accounts.updateNotificationPreferences({
    identity: { subject: "subject-1", emailVerified: true },
    request: { engagement: true },
    untrusted: { engagement: true, scheduledAt: "2026-06-02T00:00:00.000Z" },
  });
  assert.equal(scheduled.ok, false);
  if (!scheduled.ok) {
    assert.equal(scheduled.code, "client_clock_rejected");
  }
  const empty = await accounts.updateAiPreferences({
    identity: { subject: "subject-1", emailVerified: true },
    request: {},
    untrusted: {},
  });
  assert.equal(empty.ok, false);
  const cross = await accounts.aiPreferences({ subject: "subject-2", emailVerified: true });
  assert.equal(cross.ok && cross.data.strictSolo, false);
  const stored = await adapters.players.findById(player.playerId);
  assert.equal(stored?.displayName, "Ananya");
  assert.equal(stored?.status, "active");
  assert.equal(stored?.privacy.showRegisteredCountry, true);
  assert.equal(stored?.aiHelper.strictSolo, true);
  assert.equal(stored?.notifications.quietHours.timeZone, "Asia/Kolkata");
  assert.equal((await adapters.players.findById(other.playerId))?.aiHelper.strictSolo, false);
});

async function register(
  identity: ReturnType<typeof createPlayerIdentityService>,
  subject: string,
  emailVerified: boolean,
  displayName = registration.displayName,
) {
  const created = await identity.register({
    identity: { subject, emailVerified },
    request: { ...registration, displayName, idempotencyKey: `register-${subject}` },
    idempotencyKey: `register-${subject}`,
    untrusted: { ...registration, displayName },
  });
  assert.equal(created.ok, true);
  if (!created.ok) {
    throw new Error("player was not registered");
  }
  return created.data;
}

function harness(gracePeriodMs: number | null = null) {
  const adapters = createMemoryAdapters();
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
  const identity = createPlayerIdentityService({
    players: adapters.players,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
  });
  const accounts = createPlayerAccountService({
    players: adapters.players,
    deletion: adapters.deletion,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    policy: { gracePeriodMs },
  });
  return { adapters, clock, identity, accounts };
}
