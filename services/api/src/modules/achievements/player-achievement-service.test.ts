import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryAdapters } from "../../adapters/memory.js";
import {
  achievementGrantReason,
  createPlayerAchievementService,
  playerAchievementReason,
} from "./player-achievement-service.js";

test("a player reads stored awards and a second award does not replace the first", async () => {
  const adapters = createMemoryAdapters();
  const shelf = createPlayerAchievementService({ achievements: adapters.achievements });
  const empty = await shelf.list("player-1", {});
  assert.equal(empty.ok && empty.data.items.length, 0);
  assert.equal(empty.ok && empty.data.definitionsAvailable, false);
  assert.equal(empty.ok && empty.data.criteriaAvailable, false);
  assert.equal(empty.ok && empty.data.reason, playerAchievementReason);
  assert.equal(JSON.stringify(empty).includes("First-Try"), false);
  await adapters.achievements.saveAward({
    definitionId: "ach-1",
    playerId: "player-1",
    awardedAt: "2026-06-01T00:00:00.000Z",
    source: "server",
  });
  await adapters.achievements.saveAward({
    definitionId: "ach-1",
    playerId: "player-1",
    awardedAt: "2026-07-01T00:00:00.000Z",
    source: "server",
  });
  const listed = await shelf.list("player-1", {});
  assert.equal(listed.ok && listed.data.items.length, 1);
  assert.equal(listed.ok && listed.data.items[0]?.awardedAt, "2026-06-01T00:00:00.000Z");
  assert.equal(listed.ok && listed.data.items[0]?.source, "server");
  const other = await shelf.list("player-2", {});
  assert.equal(other.ok && other.data.items.length, 0);
  const impersonated = await shelf.list("player-1", { playerId: "player-2" });
  assert.equal(impersonated.ok, false);
  if (!impersonated.ok) {
    assert.equal(impersonated.code, "client_identity_rejected");
  }
  const grant = shelf.rejectGrant({
    playerId: "player-1",
    definitionId: "ach-2",
    source: "server",
    awardedAt: "2026-06-01T00:00:00.000Z",
  });
  assert.equal(grant.ok, false);
  if (!grant.ok) {
    assert.equal(grant.code, "client_identity_rejected");
  }
  const unconfigured = shelf.rejectGrant({});
  assert.equal(unconfigured.ok, false);
  if (!unconfigured.ok) {
    assert.equal(unconfigured.code, "not_found");
    assert.equal(unconfigured.message, achievementGrantReason);
  }
  const stored = await adapters.achievements.findAwards("player-1");
  assert.equal(stored.items.length, 1);
  assert.equal(await adapters.progression.find("player-1"), null);
  assert.equal(await adapters.ledger.findAward("player-1", "mango", 1), null);
});
