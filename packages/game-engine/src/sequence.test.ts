import assert from "node:assert/strict";
import test from "node:test";
import { createSequenceBoard, reduceSequenceBoard, type SequenceBoardState } from "./sequence.js";

const items = ["planted", "water", "root", "shoot"];

function apply(
  state: SequenceBoardState,
  command: Parameters<typeof reduceSequenceBoard>[1],
): SequenceBoardState {
  const next = reduceSequenceBoard(state, command);
  assert.equal(next.ok, true, command.type);
  if (!next.ok) {
    return state;
  }
  assert.equal(next.submission, null);
  assert.equal("points" in next, false);
  assert.equal("correct" in next, false);
  return next.state;
}

test("a new board starts in the given order and does not share that array", () => {
  const source = ["one", "two"];
  const state = createSequenceBoard(source);
  source.push("three");
  assert.deepEqual(state.order, ["one", "two"]);
  assert.deepEqual(state.initialOrder, ["one", "two"]);
  assert.equal(state.selectedIndex, null);
});

test("items move up, down, and to another position", () => {
  const start = createSequenceBoard(items);
  const up = apply(start, { type: "move_up", index: 2 });
  assert.deepEqual(up.order, ["planted", "root", "water", "shoot"]);
  const down = apply(up, { type: "move_down", index: 0 });
  assert.deepEqual(down.order, ["root", "planted", "water", "shoot"]);
  const placed = apply(down, { type: "move", from: 3, to: 0 });
  assert.deepEqual(placed.order, ["shoot", "root", "planted", "water"]);
});

test("the first item cannot move up and the last item cannot move down", () => {
  const start = createSequenceBoard(items);
  assert.equal(reduceSequenceBoard(start, { type: "move_up", index: 0 }).ok, false);
  assert.equal(reduceSequenceBoard(start, { type: "move_down", index: 3 }).ok, false);
  assert.equal(reduceSequenceBoard(start, { type: "move", from: -1, to: 1 }).ok, false);
  assert.equal(reduceSequenceBoard(start, { type: "move", from: 1.5, to: 0 }).ok, false);
  assert.deepEqual(start.order, items);
});

test("a selected item moves to the chosen position and the selection follows it", () => {
  const start = createSequenceBoard(items);
  const selected = apply(start, { type: "select", index: 3 });
  assert.equal(selected.selectedIndex, 3);
  const moved = apply(selected, { type: "move_selected_to", index: 1 });
  assert.deepEqual(moved.order, ["planted", "shoot", "water", "root"]);
  assert.equal(moved.selectedIndex, 1);
  const cleared = apply(moved, { type: "select", index: 1 });
  assert.equal(cleared.selectedIndex, null);
  assert.equal(reduceSequenceBoard(cleared, { type: "move_selected_to", index: 0 }).ok, false);
  assert.equal(reduceSequenceBoard(start, { type: "select", index: 9 }).ok, false);
});

test("submit returns the current order and does not decide correctness", () => {
  const start = createSequenceBoard(items);
  const arranged = apply(start, { type: "move_up", index: 1 });
  const submitted = reduceSequenceBoard(arranged, { type: "submit" });
  assert.equal(submitted.ok, true);
  if (!submitted.ok) {
    return;
  }
  assert.deepEqual(submitted.submission, ["water", "planted", "root", "shoot"]);
  assert.deepEqual(submitted.state.order, arranged.order);
  assert.equal("correct" in submitted, false);
  assert.equal("points" in submitted.state, false);
});

test("reset restores the opening order", () => {
  const start = createSequenceBoard(items);
  const arranged = apply(apply(start, { type: "select", index: 0 }), {
    type: "move_selected_to",
    index: 3,
  });
  const reset = apply(arranged, { type: "reset" });
  assert.deepEqual(reset.order, items);
  assert.equal(reset.selectedIndex, null);
  assert.deepEqual(arranged.order, ["water", "root", "shoot", "planted"]);
});
