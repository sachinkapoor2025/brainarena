import assert from "node:assert/strict";
import test from "node:test";
import type { AdminRole, StoredAward } from "@brainarena/shared-types";
import { createMemoryAdapters } from "../../adapters/memory.js";
import type { Clock, IdSource } from "../clock.js";
import {
  createContentStudioService,
  type ContentActor,
} from "../content/content-studio-service.js";
import {
  createGameManagementService,
  dailyScheduleReason,
  seasonManagementReason,
  type GameActor,
} from "./game-management-service.js";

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

function actor(subject: string, role: AdminRole): ContentActor & GameActor {
  return { subject, role };
}

function harness() {
  const adapters = createMemoryAdapters();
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
  return { adapters, content, games };
}

test("game management lists the five zones and published challenges without a second authoring path", async () => {
  const { adapters, content, games } = harness();
  const manager = actor("author-1", "content_manager");
  const reviewer = actor("review-1", "reviewer");
  const operations = actor("ops-1", "operations_manager");
  const chief = actor("super-1", "super_admin");

  const zones = games.zones(operations);
  assert.equal(zones.ok, true);
  if (!zones.ok) {
    return;
  }
  assert.deepEqual(
    zones.data.map((zone) => zone.slug),
    ["mystery", "funny", "idea-lab", "puzzle", "what-if"],
  );
  assert.equal(
    zones.data.every((zone) => zone.thresholds === null),
    true,
  );
  assert.equal(zones.data.find((zone) => zone.slug === "what-if")?.name, "What If?");
  assert.equal((await games.zone(operations, "ocean", {})).ok, false);

  const created = await content.create(manager, {
    zone: "mystery",
    title: "The Missing Mango Cake",
    answerId: "mei-lin",
    idempotencyKey: "game-create-1",
  });
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  const listed = await games.challenges(operations, { zone: "mystery", q: "mango" }, {});
  assert.equal(listed.ok && listed.data.items.length, 1);
  assert.equal(listed.ok && listed.data.items[0]?.publishedVersion, null);
  assert.equal(listed.ok && listed.data.items[0]?.status, "draft");
  assert.equal(listed.ok && JSON.stringify(listed.data.items[0]).includes("mei-lin"), false);
  assert.equal(listed.ok && listed.data.viewer.role, "operations_manager");
  const otherZone = await games.challenges(manager, { zone: "funny" }, {});
  assert.equal(otherZone.ok && otherZone.data.items.length, 0);
  const invalidZone = await games.challenges(manager, { zone: "ocean" }, {});
  assert.equal(invalidZone.ok, false);

  assert.equal((await content.submit(manager, created.data.version.id, { revision: 1 })).ok, true);
  assert.equal(
    (
      await content.approve(reviewer, created.data.version.id, {
        revision: 2,
        reason: "Ready.",
      })
    ).ok,
    true,
  );
  const published = await content.publish(chief, created.data.version.id, {
    revision: 3,
    idempotencyKey: "game-publish-1",
  });
  assert.equal(published.ok, true);
  const detail = await games.challenge(operations, created.data.version.id);
  assert.equal(detail.ok && detail.data.challenge.publishedVersion, 1);
  assert.equal(detail.ok && detail.data.published?.title, "The Missing Mango Cake");
  assert.equal(detail.ok && JSON.stringify(detail.data).includes("mei-lin"), false);
  const zone = await games.zone(chief, "mystery", {});
  assert.equal(zone.ok && zone.data.challenges.length, 1);
  assert.equal(zone.ok && zone.data.zone.name, "Mystery");

  const daily = games.daily(chief);
  assert.equal(daily.ok && daily.data.available, false);
  assert.equal(daily.ok && daily.data.reset, "00:00:00Z");
  assert.equal(daily.ok && daily.data.utcDay, "2026-06-01");
  assert.equal(daily.ok && daily.data.nextResetAt, "2026-06-02T00:00:00.000Z");
  assert.equal(daily.ok && daily.data.challengeId, null);
  assert.equal(daily.ok && daily.data.assignmentId, null);
  assert.equal(daily.ok && daily.data.difficulty, null);
  const dated = games.assignDaily(chief, { date: "2026-06-02" });
  assert.equal(dated.ok, false);
  if (!dated.ok) {
    assert.equal(dated.code, "client_clock_rejected");
  }
  const difficulty = games.assignDaily(chief, { difficulty: "Beginner" });
  assert.equal(difficulty.ok, false);
  if (!difficulty.ok) {
    assert.equal(difficulty.code, "policy_unconfigured");
  }
  const assigned = games.assignDaily(chief, { challengeId: created.data.version.id });
  assert.equal(assigned.ok, false);
  if (!assigned.ok) {
    assert.equal(assigned.code, "policy_unconfigured");
    assert.equal(assigned.message, dailyScheduleReason);
  }
  const timed = games.assignDaily(chief, { startsAt: clock.nowIso() });
  assert.equal(timed.ok, false);
  if (!timed.ok) {
    assert.equal(timed.code, "client_clock_rejected");
  }
  const scored = games.assignDaily(chief, { points: 100 });
  assert.equal(scored.ok, false);
  if (!scored.ok) {
    assert.equal(scored.code, "client_score_rejected");
  }
  const impersonated = games.assignDaily(chief, { role: "super_admin" });
  assert.equal(impersonated.ok, false);
  if (!impersonated.ok) {
    assert.equal(impersonated.code, "client_identity_rejected");
  }

  const seasons = games.seasons(operations);
  assert.equal(seasons.ok && seasons.data.scope, "global");
  assert.equal(seasons.ok && seasons.data.seasons.length, 0);
  assert.equal(seasons.ok && seasons.data.active, null);
  assert.equal(seasons.ok && seasons.data.seasonPoints, null);
  const createdSeason = games.createSeason(chief, { seasonId: "season-12" });
  assert.equal(createdSeason.ok, false);
  if (!createdSeason.ok) {
    assert.equal(createdSeason.code, "policy_unconfigured");
    assert.equal(createdSeason.message, seasonManagementReason);
  }
  assert.equal(
    (await adapters.audit.list()).some((record) => record.action.includes("game")),
    false,
  );

  const missing = await games.ledger(operations, {
    playerId: "player-1",
    challengeId: "case-1",
    version: "1",
  });
  assert.equal(missing.ok, false);
  const award: StoredAward = {
    playerId: "player-1",
    challengeId: "case-1",
    challengeVersion: 1,
    award: {
      ruleVersion: "scoring-v1",
      basePoints: 60,
      bonusPoints: 40,
      hintDeduction: 0,
      incorrectDeduction: 0,
      finalScore: 100,
      eligible: true,
      reason: "ranked_solve",
    },
  };
  await adapters.ledger.saveAward(award);
  const found = await games.ledger(operations, {
    playerId: "player-1",
    challengeId: "case-1",
    version: "1",
  });
  assert.equal(found.ok && found.data.award.finalScore, 100);
  assert.equal(found.ok && found.data.award.ruleVersion, "scoring-v1");
  const edited = await games.ledger(chief, {
    playerId: "player-1",
    challengeId: "case-1",
    version: "1",
    finalScore: "1",
  });
  assert.equal(edited.ok, false);
  if (!edited.ok) {
    assert.equal(edited.code, "client_score_rejected");
  }
  const still = await adapters.ledger.findAward("player-1", "case-1", 1);
  assert.equal(still?.award.finalScore, 100);
  const roleQuery = await games.ledger(operations, {
    playerId: "player-1",
    challengeId: "case-1",
    version: "1",
    role: "super_admin",
  });
  assert.equal(roleQuery.ok, false);
  if (!roleQuery.ok) {
    assert.equal(roleQuery.code, "client_identity_rejected");
  }
});
