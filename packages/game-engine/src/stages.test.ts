import assert from "node:assert/strict";
import test from "node:test";
import {
  createStageBoard,
  reduceStageBoard,
  type StageBoardState,
  type StageSpec,
} from "./stages.js";

const stages: readonly StageSpec[] = [
  { id: "one", solutionId: "alpha" },
  { id: "two", solutionId: "beta" },
  { id: "three", solutionId: "gamma" },
];

function play(commands: Parameters<typeof reduceStageBoard>[1][]): StageBoardState {
  let state = createStageBoard();
  for (const command of commands) {
    const next = reduceStageBoard(state, command, stages);
    assert.equal(next.ok, true, command.type);
    if (next.ok) {
      state = next.state;
    }
  }
  return state;
}

test("a new board waits at the briefing", () => {
  const state = createStageBoard();
  assert.equal(state.phase, "briefing");
  assert.equal(state.stageIndex, 0);
  assert.equal(state.stageMisses, 0);
  assert.equal(state.finalMisses, 0);
  assert.equal(state.hintsUsed, 0);
});

test("stages advance only on the matching choice and a miss stays put", () => {
  const started = play([{ type: "begin" }]);
  assert.equal(started.phase, "stage");
  const missed = reduceStageBoard(started, { type: "choose", choiceId: "nope" }, stages);
  assert.equal(missed.ok, true);
  if (missed.ok) {
    assert.equal(missed.state.phase, "stage");
    assert.equal(missed.state.stageIndex, 0);
    assert.equal(missed.state.stageMisses, 1);
    assert.equal(missed.state.lastCorrect, false);
  }
  const solved = play([
    { type: "begin" },
    { type: "choose", choiceId: "alpha" },
    { type: "choose", choiceId: "beta" },
    { type: "choose", choiceId: "gamma" },
  ]);
  assert.equal(solved.phase, "answer");
  assert.equal(solved.stageIndex, 3);
  assert.equal(solved.stageMisses, 0);
});

test("a choice before begin and a skip ahead are rejected", () => {
  const early = reduceStageBoard(createStageBoard(), { type: "choose", choiceId: "alpha" }, stages);
  assert.deepEqual(early, { ok: false, code: "invalid_transition" });
  const started = play([{ type: "begin" }]);
  const skipped = reduceStageBoard(started, { type: "choose", choiceId: "gamma" }, stages);
  assert.equal(skipped.ok, true);
  if (skipped.ok) {
    assert.equal(skipped.state.stageIndex, 0);
    assert.equal(skipped.state.stageMisses, 1);
  }
});

test("the server hint count is applied twice and a third hint is refused", () => {
  const started = play([{ type: "begin" }]);
  const first = reduceStageBoard(started, { type: "server_hint", hintsUsed: 1 }, stages);
  assert.equal(first.ok && first.state.hintsUsed, 1);
  const second = reduceStageBoard(
    first.ok ? first.state : started,
    { type: "server_hint", hintsUsed: 2 },
    stages,
  );
  assert.equal(second.ok && second.state.hintsUsed, 2);
  const third = reduceStageBoard(
    second.ok ? second.state : started,
    { type: "server_hint", hintsUsed: 3 },
    stages,
  );
  assert.deepEqual(third, { ok: false, code: "hint_limit" });
  assert.equal(second.ok && second.state.hintsUsed, 2);
});

test("a wrong final word stays on the answer and a right one can complete once", () => {
  const ready = play([
    { type: "begin" },
    { type: "choose", choiceId: "alpha" },
    { type: "choose", choiceId: "beta" },
    { type: "choose", choiceId: "gamma" },
  ]);
  const wrong = reduceStageBoard(ready, { type: "server_incorrect" }, stages);
  assert.equal(wrong.ok && wrong.state.phase, "answer");
  assert.equal(wrong.ok && wrong.state.finalMisses, 1);
  const solved = reduceStageBoard(
    wrong.ok ? wrong.state : ready,
    { type: "server_solved" },
    stages,
  );
  assert.equal(solved.ok && solved.state.phase, "solved");
  const earlyComplete = reduceStageBoard(ready, { type: "server_completed" }, stages);
  assert.deepEqual(earlyComplete, { ok: false, code: "invalid_transition" });
  const completed = reduceStageBoard(
    solved.ok ? solved.state : ready,
    { type: "server_completed" },
    stages,
  );
  assert.equal(completed.ok && completed.state.phase, "completed");
  const duplicate = reduceStageBoard(
    completed.ok ? completed.state : ready,
    { type: "server_completed" },
    stages,
  );
  assert.deepEqual(duplicate, { ok: false, code: "invalid_transition" });
});

test("reveal ends the attempt and replay returns to the briefing", () => {
  const started = play([{ type: "begin" }, { type: "server_hint", hintsUsed: 1 }]);
  const revealed = reduceStageBoard(started, { type: "server_revealed" }, stages);
  assert.equal(revealed.ok && revealed.state.phase, "revealed");
  const again = reduceStageBoard(
    revealed.ok ? revealed.state : started,
    { type: "replay" },
    stages,
  );
  assert.equal(again.ok, true);
  if (again.ok) {
    assert.equal(again.state.phase, "briefing");
    assert.equal(again.state.hintsUsed, 0);
    assert.equal(again.state.stageMisses, 0);
    assert.equal(again.state.finalMisses, 0);
  }
});
