import assert from "node:assert/strict";
import test from "node:test";
import { gameEnginePackage, gameEngineReady, scoreChallenge } from "./index.js";

test("game-engine foundation loads with the scoring authority", () => {
  assert.equal(gameEnginePackage, "@brainarena/game-engine");
  assert.equal(gameEngineReady(), true);
  const scored = scoreChallenge({
    hintsUsed: 0,
    incorrectCount: 0,
    outcome: "solved",
    mode: "ranked",
    alreadyAwarded: false,
  });
  assert.equal(scored.ok, true);
  if (scored.ok) {
    assert.equal(scored.award.ruleVersion, "scoring-v1");
  }
});
