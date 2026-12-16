import assert from "node:assert/strict";
import test from "node:test";
import { applyAward, presentProgression, transferProgression } from "./progression.js";

test("an award counts in one zone and the overall total stays unconfigured", () => {
  const stored = applyAward(null, "player-1", "mystery", 85);
  const view = presentProgression("player-1", stored);
  assert.equal(view.mastery, "unconfigured");
  assert.equal(view.recorded, true);
  assert.equal(view.zones.find((zone) => zone.zone === "mystery")?.completedCount, 1);
  assert.equal(view.zones.find((zone) => zone.zone === "mystery")?.points, 85);
  assert.equal(view.zones.find((zone) => zone.zone === "funny")?.completedCount, 0);
  assert.equal(view.overall.completedCount, 1);
  assert.equal(view.overall.points, 85);
  assert.equal(view.overall.mastery, "unconfigured");
  assert.equal(
    view.zones.every((zone) => zone.thresholds === null),
    true,
  );
});

test("a missing progression record is not reported as zero", () => {
  const view = presentProgression("player-1", null);
  assert.equal(view.recorded, false);
  assert.equal(view.mastery, "unconfigured");
  assert.equal(view.overall.completedCount, null);
  assert.equal(view.overall.points, null);
  assert.equal(
    view.zones.every((zone) => zone.completedCount === null && zone.points === null),
    true,
  );
});

test("a ranked award records the challenge id once", () => {
  const first = applyAward(null, "player-1", "puzzle", 100, "content_lantern");
  const second = applyAward(first, "player-1", "puzzle", 85, "content_lantern");
  assert.deepEqual(second.completedChallengeIds, ["content_lantern"]);
  assert.equal(second.zones.find((zone) => zone.zone === "puzzle")?.completedCount, 2);
  const stored = {
    ownerId: "player-1",
    transferredTo: null,
    zones: first.zones,
  };
  assert.equal(presentProgression("player-1", stored).recorded, true);
});

test("guest progression transfers once", () => {
  const guest = applyAward(null, "guest:session-1", "puzzle", 60);
  const first = transferProgression(null, guest, "player-1");
  assert.ok(first);
  assert.equal(presentProgression("player-1", first.player).overall.completedCount, 1);
  assert.equal(first.guest.transferredTo, "player-1");
  const second = transferProgression(first.player, first.guest, "player-1");
  assert.equal(second, null);
});
