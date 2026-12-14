import assert from "node:assert/strict";
import test from "node:test";
import {
  applyRankingUpdate,
  clientSubmittedScore,
  scoreChallenge,
  SCORING_RULE_VERSION,
} from "./scoring.js";

const solved = {
  outcome: "solved",
  mode: "ranked",
  alreadyAwarded: false,
} as const;

test("a clean ranked solve scores 100 on scoring-v1", () => {
  const result = scoreChallenge({ ...solved, hintsUsed: 0, incorrectCount: 0 });
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }
  assert.equal(result.award.ruleVersion, SCORING_RULE_VERSION);
  assert.equal(result.award.finalScore, 100);
  assert.equal(result.award.basePoints, 60);
  assert.equal(result.award.bonusPoints, 40);
  assert.equal(result.writesLedger, true);
  assert.equal(result.award.eligible, true);
});

test("the first incorrect attempt is free", () => {
  const result = scoreChallenge({ ...solved, hintsUsed: 0, incorrectCount: 1 });
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }
  assert.equal(result.award.incorrectDeduction, 0);
  assert.equal(result.award.finalScore, 100);
});

test("one hint and the free first miss score 85", () => {
  const result = scoreChallenge({ ...solved, hintsUsed: 1, incorrectCount: 1 });
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }
  assert.equal(result.award.hintDeduction, 15);
  assert.equal(result.award.finalScore, 85);
});

test("two hints and no misses score 70", () => {
  const result = scoreChallenge({ ...solved, hintsUsed: 2, incorrectCount: 0 });
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }
  assert.equal(result.award.finalScore, 70);
});

test("two hints and two extra misses land on the bonus floor", () => {
  const result = scoreChallenge({ ...solved, hintsUsed: 2, incorrectCount: 3 });
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }
  assert.equal(result.award.hintDeduction, 30);
  assert.equal(result.award.incorrectDeduction, 10);
  assert.equal(result.award.bonusPoints, 0);
  assert.equal(result.award.finalScore, 60);
});

test("further misses cannot push a valid solve below 60", () => {
  const result = scoreChallenge({ ...solved, hintsUsed: 2, incorrectCount: 9 });
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }
  assert.equal(result.award.bonusPoints, 0);
  assert.equal(result.award.finalScore, 60);
});

test("a third hint is rejected", () => {
  const result = scoreChallenge({ ...solved, hintsUsed: 3, incorrectCount: 0 });
  assert.deepEqual(result, { ok: false, code: "invalid_hint_count" });
});

test("reveal, replay, and practice award zero and do not write the ledger", () => {
  const reveal = scoreChallenge({
    hintsUsed: 1,
    incorrectCount: 2,
    outcome: "revealed",
    mode: "ranked",
    alreadyAwarded: false,
  });
  const replay = scoreChallenge({
    hintsUsed: 0,
    incorrectCount: 0,
    outcome: "solved",
    mode: "replay",
    alreadyAwarded: false,
  });
  const practice = scoreChallenge({
    hintsUsed: 0,
    incorrectCount: 0,
    outcome: "solved",
    mode: "practice",
    alreadyAwarded: true,
  });
  for (const result of [reveal, replay, practice]) {
    assert.equal(result.ok, true);
    if (!result.ok) {
      continue;
    }
    assert.equal(result.award.finalScore, 0);
    assert.equal(result.award.eligible, false);
    assert.equal(result.writesLedger, false);
  }
  assert.equal(reveal.ok && reveal.award.reason, "reveal");
  assert.equal(replay.ok && replay.award.reason, "replay");
  assert.equal(practice.ok && practice.award.reason, "practice");
});

test("an unsolved ranked attempt awards nothing", () => {
  const result = scoreChallenge({
    hintsUsed: 0,
    incorrectCount: 1,
    outcome: "unsolved",
    mode: "ranked",
    alreadyAwarded: false,
  });
  assert.equal(result.ok, true);
  if (!result.ok) {
    return;
  }
  assert.equal(result.award.reason, "unsolved");
  assert.equal(result.writesLedger, false);
});

test("a second ranked award is rejected and adds no ranking points", () => {
  const result = scoreChallenge({
    ...solved,
    hintsUsed: 0,
    incorrectCount: 0,
    alreadyAwarded: true,
  });
  assert.deepEqual(result, { ok: false, code: "duplicate_award" });
  const ranking = applyRankingUpdate({ award: null, duplicate: true });
  assert.deepEqual(ranking, { status: "rejected_duplicate", pointsAdded: 0 });
});

test("a client-submitted final score is rejected", () => {
  assert.equal(clientSubmittedScore({ answerId: "a", finalScore: 100 }), true);
  assert.equal(clientSubmittedScore({ score: 85 }), true);
  assert.equal(clientSubmittedScore({ rankedAward: 70 }), true);
  assert.equal(clientSubmittedScore({ answerId: "a" }), false);
});
