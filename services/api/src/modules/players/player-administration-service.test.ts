import assert from "node:assert/strict";
import test from "node:test";
import type {
  AdminRole,
  PlayerReport,
  RegisteredPlayer,
  StoredAppeal,
} from "@brainarena/shared-types";
import { createMemoryAdapters } from "../../adapters/memory.js";
import type { Clock, IdSource } from "../clock.js";
import { createContentStudioService } from "../content/content-studio-service.js";
import { createGameManagementService } from "../games/game-management-service.js";
import { createAchievementManagementService } from "../achievements/achievement-management-service.js";
import { createPlayerIdentityService } from "../identity/player-identity-service.js";
import {
  createPlayerAdministrationService,
  playerActivityReason,
  playerDirectoryReason,
  type PlayerAdminActor,
} from "./player-administration-service.js";

const clock: Clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };

function ids(): IdSource {
  let sequence = 0;
  return {
    next(prefix: string) {
      sequence += 1;
      return `${prefix}-${String(sequence)}`;
    },
  };
}

function actor(subject: string, role: AdminRole): PlayerAdminActor {
  return { subject, role };
}

function harness() {
  const adapters = createMemoryAdapters();
  const players = createPlayerAdministrationService({
    players: adapters.players,
    deletion: adapters.deletion,
    devices: adapters.devices,
    achievements: adapters.achievements,
    reports: adapters.reports,
    appeals: adapters.appeals,
    progression: adapters.progression,
    clock,
  });
  const identity = createPlayerIdentityService({
    players: adapters.players,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids: ids(),
  });
  const content = createContentStudioService({
    content: adapters.content,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids: ids(),
  });
  const games = createGameManagementService({
    content: adapters.content,
    catalogue: adapters.catalogue,
    ledger: adapters.ledger,
    clock,
  });
  const achievements = createAchievementManagementService({
    achievements: adapters.achievements,
  });
  return { adapters, players, identity, content, games, achievements };
}

test("player administration reads one stored player and refuses directory scans", async () => {
  const { adapters, players, identity, content, games, achievements } = harness();
  const reviewer = actor("review-1", "reviewer");
  const manager = actor("manager-1", "content_manager");
  const operations = actor("ops-1", "operations_manager");
  const chief = actor("super-1", "super_admin");
  const empty = await players.directory(reviewer, {});
  assert.equal(empty.ok, true);
  if (!empty.ok) {
    return;
  }
  assert.equal(empty.data.available, false);
  assert.equal(empty.data.items.length, 0);
  assert.equal(empty.data.nextCursor, null);
  assert.equal(empty.data.reason, playerDirectoryReason);

  const filtered = await players.directory(chief, { country: "IN", status: "active" });
  assert.equal(filtered.ok, false);
  if (!filtered.ok) {
    assert.equal(filtered.code, "policy_unconfigured");
    assert.equal(filtered.message, playerDirectoryReason);
  }
  const named = await players.directory(operations, { q: "Ananya" });
  assert.equal(named.ok, false);
  if (!named.ok) {
    assert.equal(named.code, "policy_unconfigured");
  }

  const teen = await identity.register({
    identity: { subject: "teen-subject", emailVerified: true },
    request: {
      displayName: "Ananya",
      ageCategory: "15-17",
      countryCode: "IN",
      guestSessionId: null,
      idempotencyKey: "register-teen",
    },
    idempotencyKey: "register-teen",
    untrusted: {
      displayName: "Ananya",
      ageCategory: "15-17",
      countryCode: "IN",
      guestSessionId: null,
      idempotencyKey: "register-teen",
    },
  });
  assert.equal(teen.ok, true);
  if (!teen.ok) {
    return;
  }
  const playerId = teen.data.playerId;
  await adapters.deletion.save(playerId, {
    status: "deletion_grace",
    graceEndsAt: "2026-07-01T00:00:00.000Z",
    publicProfileVisible: false,
    sessionsRevoked: true,
  });
  await adapters.devices.save({
    id: "session-a",
    playerId,
    createdAt: clock.nowIso(),
    lastActiveAt: clock.nowIso(),
    absoluteExpiresAt: "2026-08-30T00:00:00.000Z",
    revokedAt: null,
  });
  await adapters.devices.save({
    id: "session-b",
    playerId,
    createdAt: "2025-01-01T00:00:00.000Z",
    lastActiveAt: "2025-01-01T00:00:00.000Z",
    absoluteExpiresAt: "2025-04-01T00:00:00.000Z",
    revokedAt: null,
  });
  await adapters.devices.revoke(playerId, "session-b", "2026-05-01T00:00:00.000Z");
  await adapters.achievements.saveAward({
    definitionId: "ach-1",
    playerId,
    awardedAt: clock.nowIso(),
    source: "server",
  });
  const report: PlayerReport = {
    id: "report-1",
    playerId,
    target: "profile",
    reason: "spam",
    explanation: "Repeated profile noise.",
    attachments: [],
    status: "submitted",
    submittedAt: clock.nowIso(),
    moderatedBy: null,
  };
  await adapters.reports.save(report);
  const appeal: StoredAppeal = {
    id: "appeal-1",
    playerId,
    decisionId: "decision-1",
    explanation: "The decision used the wrong report.",
    status: "submitted",
    submittedAt: clock.nowIso(),
    slaDueAt: "2026-06-04T00:00:00.000Z",
    resolvedAt: null,
    withinSla: null,
    outcome: null,
  };
  await adapters.appeals.save(appeal);

  const found = await players.directory(manager, { playerId });
  assert.equal(found.ok, true);
  if (!found.ok) {
    return;
  }
  assert.equal(found.data.available, true);
  assert.equal(found.data.items.length, 1);
  assert.equal(found.data.nextCursor, null);
  const listed = found.data.items[0];
  assert.ok(listed !== undefined);
  assert.equal(listed.ageCategory, "15-17");
  assert.equal(listed.displayName, "Ananya");
  assert.equal(listed.countryCode, "IN");
  assert.equal(listed.status, "active");
  const listedText = JSON.stringify(found.data);
  assert.equal(listedText.includes("dateOfBirth"), false);
  assert.equal(listedText.includes("cognito"), false);
  assert.equal(listedText.includes("teen-subject"), false);
  assert.equal(listedText.includes("privacy"), false);
  assert.equal(listedText.includes("emailVerified"), false);
  assert.equal(listedText.includes("notifications"), false);

  const missing = await players.directory(reviewer, { playerId: "missing-player" });
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.code, "not_found");
  }
  const identityRejected = await players.directory(chief, { role: "super_admin" });
  assert.equal(identityRejected.ok, false);
  if (!identityRejected.ok) {
    assert.equal(identityRejected.code, "client_identity_rejected");
  }
  const scored = await players.directory(chief, { finalScore: "100" });
  assert.equal(scored.ok, false);
  if (!scored.ok) {
    assert.equal(scored.code, "client_score_rejected");
  }
  const clocked = await players.directory(chief, { dateOfBirth: "2010-01-01" });
  assert.equal(clocked.ok, false);
  if (!clocked.ok) {
    assert.equal(clocked.code, "client_clock_rejected");
  }

  const detail = await players.player(operations, playerId, {});
  assert.equal(detail.ok, true);
  if (!detail.ok) {
    return;
  }
  assert.equal(detail.data.player.status, "active");
  assert.equal(detail.data.player.countryCode, "IN");
  assert.equal(detail.data.player.displayName, "Ananya");
  assert.equal(detail.data.player.ageCategory, "15-17");
  assert.equal(detail.data.player.privacy.worldLeaderboardVisibility, false);
  assert.equal(detail.data.player.privacy.showRegisteredCountry, false);
  assert.equal(detail.data.deletion?.status, "deletion_grace");
  assert.equal(detail.data.deletion?.graceEndsAt, "2026-07-01T00:00:00.000Z");
  assert.equal(detail.data.devices.items.length, 2);
  const active = detail.data.devices.items.find((session) => session.id === "session-a");
  const revoked = detail.data.devices.items.find((session) => session.id === "session-b");
  assert.equal(active?.status, "active");
  assert.equal(revoked?.status, "revoked");
  assert.equal(JSON.stringify(detail.data.devices).includes("token"), false);
  assert.equal(detail.data.awards.items.length, 1);
  assert.equal(detail.data.awards.items[0]?.source, "server");
  assert.equal(detail.data.reports.items[0]?.status, "submitted");
  assert.equal(detail.data.appeals.items[0]?.outcome, null);
  assert.equal(detail.data.activity.challengesAvailable, false);
  assert.equal(detail.data.activity.masteryAvailable, false);
  assert.equal(detail.data.activity.mastery, "unconfigured");
  assert.equal(detail.data.activity.progressionAvailable, false);
  assert.equal(detail.data.activity.overall.completedCount, null);
  assert.equal(detail.data.activity.leaderboardAvailable, false);
  assert.equal(detail.data.activity.zones.length, 5);
  assert.equal(
    detail.data.activity.zones.every(
      (zone) => zone.thresholds === null && zone.completedCount === null,
    ),
    true,
  );
  assert.equal(detail.data.activity.reason, playerActivityReason);
  assert.equal(JSON.stringify(detail.data).includes("dateOfBirth"), false);

  const statusOverride = await players.player(chief, playerId, { status: "deleted" });
  assert.equal(statusOverride.ok, false);
  if (!statusOverride.ok) {
    assert.equal(statusOverride.code, "validation_error");
  }
  const stored = await adapters.players.findById(playerId);
  assert.equal(stored?.status, "active");
  const graceOverride = await players.player(chief, playerId, { graceEndsAt: clock.nowIso() });
  assert.equal(graceOverride.ok, false);
  if (!graceOverride.ok) {
    assert.equal(graceOverride.code, "client_clock_rejected");
  }
  assert.equal(
    (await adapters.deletion.findByPlayer(playerId))?.graceEndsAt,
    "2026-07-01T00:00:00.000Z",
  );

  const page = await players.devices(reviewer, playerId, { limit: "1" });
  assert.equal(page.ok, true);
  if (!page.ok) {
    return;
  }
  assert.equal(page.data.items.length, 1);
  assert.ok(page.data.nextCursor !== null);
  const next = await players.devices(reviewer, playerId, {
    limit: "1",
    cursor: page.data.nextCursor ?? "",
  });
  assert.equal(next.ok, true);
  if (!next.ok) {
    return;
  }
  assert.equal(next.data.items.length, 1);
  assert.equal(next.data.nextCursor, null);
  assert.notEqual(page.data.items[0]?.id, next.data.items[0]?.id);

  const switched = await players.devices(reviewer, playerId, { playerId: "other-player" });
  assert.equal(switched.ok, false);
  if (!switched.ok) {
    assert.equal(switched.code, "client_identity_rejected");
  }
  const scoredSection = await players.awards(chief, playerId, { points: "10" });
  assert.equal(scoredSection.ok, false);
  if (!scoredSection.ok) {
    assert.equal(scoredSection.code, "client_score_rejected");
  }

  const created = await content.create(manager, {
    zone: "mystery",
    title: "The Missing Mango Cake",
    answerId: "mei-lin",
    idempotencyKey: "player-regression-1",
  });
  assert.equal(created.ok, true);
  const zones = games.zones(operations);
  assert.equal(zones.ok && zones.data.length, 5);
  const definitions = achievements.definitions(chief, {});
  assert.equal(definitions.ok && definitions.data.available, false);
  const stillTeen = await adapters.players.findById(playerId);
  assert.equal(stillTeen?.ageCategory, "15-17");
  assert.equal((stillTeen as RegisteredPlayer | null)?.privacy.worldLeaderboardVisibility, false);
});
