import assert from "node:assert/strict";
import test from "node:test";
import {
  createChallengeSession,
  reduceChallengeSession,
  scoreSession,
  type ChallengeSessionState,
  type SessionCommand,
} from "./session.js";

function play(mode: "ranked" | "replay" | "practice", commands: readonly SessionCommand[]) {
  let state = createChallengeSession(mode);
  for (const command of commands) {
    const next = reduceChallengeSession(state, command);
    assert.equal(next.ok, true, command.type);
    if (next.ok) {
      state = next.state;
    }
  }
  return state;
}

test("a ranked solve moves created, in progress, solved, then completed", () => {
  const state = play("ranked", [
    { type: "start" },
    { type: "submit_answer", correct: true },
    { type: "complete" },
  ]);
  assert.equal(state.phase, "completed");
  assert.equal(state.rankedAwardConsumed, true);
  const scored = scoreSession(state, false);
  assert.equal(scored.ok, true);
  if (scored.ok) {
    assert.equal(scored.award.finalScore, 100);
    assert.equal(scored.writesLedger, true);
  }
});

test("the first miss locks the submission until retry and stays free", () => {
  let state = play("ranked", [{ type: "start" }, { type: "submit_answer", correct: false }]);
  assert.equal(state.phase, "incorrect");
  assert.equal(state.incorrectCount, 1);
  assert.equal(reduceChallengeSession(state, { type: "submit_answer", correct: false }).ok, false);
  state = playFrom(state, [
    { type: "retry" },
    { type: "submit_answer", correct: true },
    { type: "complete" },
  ]);
  const scored = scoreSession(state, false);
  assert.equal(scored.ok && scored.award.finalScore, 100);
  assert.equal(scored.ok && scored.award.incorrectDeduction, 0);
});

test("an extra miss deducts 5 and a third hint is refused", () => {
  let state = play("ranked", [
    { type: "start" },
    { type: "use_hint" },
    { type: "submit_answer", correct: false },
    { type: "retry" },
    { type: "submit_answer", correct: false },
    { type: "retry" },
    { type: "use_hint" },
  ]);
  assert.equal(state.hintsUsed, 2);
  assert.deepEqual(reduceChallengeSession(state, { type: "use_hint" }), {
    ok: false,
    code: "hint_limit",
  });
  state = playFrom(state, [{ type: "submit_answer", correct: true }, { type: "complete" }]);
  const scored = scoreSession(state, false);
  assert.equal(scored.ok && scored.award.incorrectDeduction, 5);
  assert.equal(scored.ok && scored.award.hintDeduction, 30);
  assert.equal(scored.ok && scored.award.finalScore, 65);
});

test("reveal awards zero and cannot be completed afterwards", () => {
  const state = play("ranked", [{ type: "start" }, { type: "use_hint" }, { type: "reveal" }]);
  assert.equal(state.phase, "revealed");
  assert.equal(reduceChallengeSession(state, { type: "complete" }).ok, false);
  assert.equal(reduceChallengeSession(state, { type: "submit_answer", correct: true }).ok, false);
  const scored = scoreSession(state, false);
  assert.equal(scored.ok && scored.award.finalScore, 0);
  assert.equal(scored.ok && scored.writesLedger, false);
});

test("replay and practice completions award zero", () => {
  for (const mode of ["replay", "practice"] as const) {
    const state = play(mode, [
      { type: "start" },
      { type: "submit_answer", correct: true },
      { type: "complete" },
    ]);
    assert.equal(state.rankedAwardConsumed, false);
    const scored = scoreSession(state, false);
    assert.equal(scored.ok && scored.award.finalScore, 0);
    assert.equal(scored.ok && scored.award.reason, mode);
  }
});

test("a second ranked award for the same challenge is rejected", () => {
  const state = play("ranked", [
    { type: "start" },
    { type: "submit_answer", correct: true },
    { type: "complete" },
  ]);
  assert.equal(reduceChallengeSession(state, { type: "complete" }).ok, false);
  const scored = scoreSession(state, true);
  assert.deepEqual(scored, { ok: false, code: "duplicate_award" });
});

test("scoring before a terminal phase is rejected", () => {
  const state = play("ranked", [{ type: "start" }]);
  assert.deepEqual(scoreSession(state, false), { ok: false, code: "invalid_transition" });
});

test("advancing a stage stays in progress and does not award points", () => {
  const started = play("ranked", [{ type: "start" }]);
  assert.equal(reduceChallengeSession(started, { type: "advance_stage" }).ok, true);
  const missed = play("ranked", [
    { type: "start" },
    { type: "advance_stage" },
    { type: "submit_answer", correct: false },
  ]);
  assert.equal(missed.phase, "incorrect");
  assert.equal(missed.stageIndex, 1);
  assert.equal(reduceChallengeSession(missed, { type: "advance_stage" }).ok, false);
  const solved = playFrom(missed, [
    { type: "retry" },
    { type: "advance_stage" },
    { type: "submit_answer", correct: true },
  ]);
  assert.equal(solved.phase, "solved");
  assert.equal(solved.stageIndex, 2);
  assert.equal(solved.incorrectCount, 1);
  assert.equal("finalScore" in solved, false);
});

function playFrom(state: ChallengeSessionState, commands: readonly SessionCommand[]) {
  let current = state;
  for (const command of commands) {
    const next = reduceChallengeSession(current, command);
    assert.equal(next.ok, true, command.type);
    if (next.ok) {
      current = next.state;
    }
  }
  return current;
}
