import assert from "node:assert/strict";
import test from "node:test";
import type { AdminRole } from "@brainarena/shared-types";
import { createMemoryAdapters } from "../../adapters/memory.js";
import type { Clock, IdSource } from "../clock.js";
import { createContentStudioService } from "../content/content-studio-service.js";
import { createGameManagementService } from "../games/game-management-service.js";
import {
  createAchievementManagementService,
  definitionCatalogueReason,
  masteryRecalculationReason,
  type AchievementActor,
} from "./achievement-management-service.js";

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

function actor(subject: string, role: AdminRole): AchievementActor {
  return { subject, role };
}

function harness() {
  const adapters = createMemoryAdapters();
  const achievements = createAchievementManagementService({
    achievements: adapters.achievements,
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
  return { adapters, achievements, content, games };
}

test("achievement management reads stored awards and does not invent a catalogue or mastery job", async () => {
  const { adapters, achievements, content, games } = harness();
  const manager = actor("author-1", "content_manager");
  const reviewer = actor("review-1", "reviewer");
  const operations = actor("ops-1", "operations_manager");
  const chief = actor("super-1", "super_admin");

  const catalogue = achievements.definitions(operations, { q: "ace" });
  assert.equal(catalogue.ok, true);
  if (!catalogue.ok) {
    return;
  }
  assert.equal(catalogue.data.items.length, 0);
  assert.equal(catalogue.data.available, false);
  assert.equal(catalogue.data.reason, definitionCatalogueReason);
  assert.equal(JSON.stringify(catalogue.data).includes("First-Try Ace"), false);
  const missing = achievements.definition(chief, "ace");
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.code, "not_found");
  }
  const impersonated = achievements.definitions(manager, { role: "super_admin" });
  assert.equal(impersonated.ok, false);
  if (!impersonated.ok) {
    assert.equal(impersonated.code, "client_identity_rejected");
  }
  const cursor = achievements.definitions(manager, { cursor: "page-1" });
  assert.equal(cursor.ok, false);
  if (!cursor.ok) {
    assert.equal(cursor.code, "validation_error");
  }

  const empty = await achievements.awards(operations, { playerId: "player-1" });
  assert.equal(empty.ok && empty.data.items.length, 0);
  await adapters.achievements.saveAward({
    definitionId: "ach-b",
    playerId: "player-1",
    awardedAt: "2026-06-01T00:00:00.000Z",
    source: "server",
  });
  await adapters.achievements.saveAward({
    definitionId: "ach-a",
    playerId: "player-1",
    awardedAt: "2026-06-02T00:00:00.000Z",
    source: "server",
  });
  await adapters.achievements.saveAward({
    definitionId: "ach-a",
    playerId: "player-1",
    awardedAt: "2026-07-01T00:00:00.000Z",
    source: "server",
  });
  await adapters.achievements.saveAward({
    definitionId: "ach-c",
    playerId: "player-1",
    awardedAt: "2026-06-03T00:00:00.000Z",
    source: "server",
  });
  const first = await achievements.awards(reviewer, { playerId: "player-1", limit: "2" });
  assert.equal(first.ok, true);
  if (!first.ok) {
    return;
  }
  assert.deepEqual(
    first.data.items.map((item) => item.definitionId),
    ["ach-a", "ach-b"],
  );
  assert.equal(first.data.items[0]?.awardedAt, "2026-06-02T00:00:00.000Z");
  assert.equal(
    first.data.items.every((item) => item.source === "server"),
    true,
  );
  assert.equal(JSON.stringify(first.data).includes("points"), false);
  const second = await achievements.awards(reviewer, {
    playerId: "player-1",
    limit: "2",
    cursor: first.data.nextCursor ?? undefined,
  });
  assert.equal(second.ok && second.data.items[0]?.definitionId, "ach-c");
  const scored = await achievements.awards(chief, { playerId: "player-1", points: "10" });
  assert.equal(scored.ok, false);
  if (!scored.ok) {
    assert.equal(scored.code, "client_score_rejected");
  }
  const timed = await achievements.awards(chief, {
    playerId: "player-1",
    awardedAt: clock.nowIso(),
  });
  assert.equal(timed.ok, false);
  if (!timed.ok) {
    assert.equal(timed.code, "client_clock_rejected");
  }
  const kept = await achievements.awards(operations, { playerId: "player-1", limit: "1" });
  assert.equal(kept.ok && kept.data.items[0]?.awardedAt, "2026-06-02T00:00:00.000Z");

  const mastery = achievements.mastery(operations, {});
  assert.equal(mastery.ok, true);
  if (!mastery.ok) {
    return;
  }
  assert.equal(mastery.data.available, false);
  assert.equal(mastery.data.jobs.length, 0);
  assert.equal(mastery.data.zones.length, 5);
  assert.equal(
    mastery.data.zones.every((zone) => zone.thresholds === null),
    true,
  );
  assert.equal(mastery.data.reason, masteryRecalculationReason);
  const denied = achievements.recalculate(manager, { zone: "mystery" });
  assert.equal(denied.ok, false);
  if (!denied.ok) {
    assert.equal(denied.code, "forbidden");
  }
  const reviewerDenied = achievements.recalculate(reviewer, {});
  assert.equal(reviewerDenied.ok, false);
  if (!reviewerDenied.ok) {
    assert.equal(reviewerDenied.code, "forbidden");
  }
  const closed = achievements.recalculate(operations, {
    zone: "mystery",
    idempotencyKey: "job-1",
  });
  assert.equal(closed.ok, false);
  if (!closed.ok) {
    assert.equal(closed.code, "policy_unconfigured");
    assert.equal(closed.message, masteryRecalculationReason);
  }
  assert.equal(await adapters.idempotency.find("job-1"), null);
  assert.equal((await adapters.audit.list()).length, 0);
  const valued = achievements.recalculate(chief, { thresholds: 300 });
  assert.equal(valued.ok, false);
  if (!valued.ok) {
    assert.equal(valued.code, "client_score_rejected");
  }
  const pointed = achievements.recalculate(chief, { points: 10 });
  assert.equal(pointed.ok, false);
  if (!pointed.ok) {
    assert.equal(pointed.code, "client_score_rejected");
  }
  const clocked = achievements.recalculate(chief, { awardedAt: clock.nowIso() });
  assert.equal(clocked.ok, false);
  if (!clocked.ok) {
    assert.equal(clocked.code, "client_clock_rejected");
  }
  const actorRejected = achievements.recalculate(chief, { actorId: "someone" });
  assert.equal(actorRejected.ok, false);
  if (!actorRejected.ok) {
    assert.equal(actorRejected.code, "client_identity_rejected");
  }
  const status = achievements.recalculate(chief, { source: "server" });
  assert.equal(status.ok, false);
  if (!status.ok) {
    assert.equal(status.code, "validation_error");
  }
  assert.equal((await adapters.audit.list()).length, 0);

  const created = await content.create(manager, {
    zone: "mystery",
    title: "The Missing Mango Cake",
    answerId: "mei-lin",
    idempotencyKey: "achievement-regression-1",
  });
  assert.equal(created.ok, true);
  const zones = games.zones(operations);
  assert.equal(zones.ok && zones.data.length, 5);
  assert.equal(zones.ok && zones.data.every((zone) => zone.thresholds === null), true);
  const stillEmpty = achievements.definitions(chief, { q: "mango" });
  assert.equal(stillEmpty.ok && stillEmpty.data.items.length, 0);
  assert.equal(
    stillEmpty.ok && JSON.stringify(stillEmpty.data).includes("The Missing Mango Cake"),
    false,
  );
});
