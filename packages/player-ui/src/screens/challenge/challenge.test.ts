import { equal } from "node:assert/strict";
import { test } from "node:test";
import { createGameplay, reduceGameplay } from "./gameplay-state.ts";
import { findPreviewChallenge, previewChallengeLibrary } from "./preview-challenge.ts";
import { completionNavigation, previewScore } from "./scoring-preview.ts";

const challenge = findPreviewChallenge("the-missing-mango-cake");
if (challenge === null) {
  throw new Error("Missing preview challenge");
}

test("the preview library is labelled and has one deterministic case", () => {
  equal(previewChallengeLibrary.kind, "development-preview");
  equal(previewChallengeLibrary.notice.includes("Not the live challenge library"), true);
  equal(findPreviewChallenge("missing"), null);
  equal(challenge.suspects.filter((suspect) => suspect.correct).length, 1);
  equal("publication" in challenge, false);
  equal(Object.hasOwn(challenge, "answerId"), false);
});

test("a clean ranked solve previews 100 and the mango path previews 85", () => {
  const clean = previewScore({
    hintsUsed: 0,
    incorrectCount: 0,
    outcome: "solved",
    mode: "ranked",
  });
  equal(clean.base, 60);
  equal(clean.bonus, 40);
  equal(clean.total, 100);
  equal(clean.authoritative, false);
  const mango = previewScore({
    hintsUsed: 1,
    incorrectCount: 1,
    outcome: "solved",
    mode: "ranked",
  });
  equal(mango.hintPenalty, 15);
  equal(mango.missPenalty, 0);
  equal(mango.bonus, 25);
  equal(mango.total, 85);
});

test("hint and extra-miss penalties stop at the bonus floor", () => {
  const twoHints = previewScore({
    hintsUsed: 2,
    incorrectCount: 0,
    outcome: "solved",
    mode: "ranked",
  });
  equal(twoHints.total, 70);
  const secondMiss = previewScore({
    hintsUsed: 0,
    incorrectCount: 2,
    outcome: "solved",
    mode: "ranked",
  });
  equal(secondMiss.extraMisses, 1);
  equal(secondMiss.missPenalty, 5);
  equal(secondMiss.bonus, 35);
  const flooded = previewScore({
    hintsUsed: 9,
    incorrectCount: 20,
    outcome: "solved",
    mode: "ranked",
  });
  equal(flooded.hintsUsed, 2);
  equal(flooded.bonus, 0);
  equal(flooded.total, 60);
  const unsolved = previewScore({
    hintsUsed: 0,
    incorrectCount: 0,
    outcome: "unsolved",
    mode: "ranked",
  });
  equal(unsolved.total, 0);
});

test("reveal, replay, and practice award zero", () => {
  equal(
    previewScore({ hintsUsed: 0, incorrectCount: 0, outcome: "revealed", mode: "ranked" }).total,
    0,
  );
  equal(
    previewScore({ hintsUsed: 0, incorrectCount: 0, outcome: "solved", mode: "replay" }).total,
    0,
  );
  equal(
    previewScore({ hintsUsed: 0, incorrectCount: 0, outcome: "solved", mode: "practice" }).total,
    0,
  );
});

test("gameplay blocks duplicate answers, a third hint, and scoring after reveal", () => {
  const selected = reduceGameplay(
    createGameplay(),
    { type: "select", suspectId: "tina" },
    challenge,
  );
  const missed = reduceGameplay(selected, { type: "accuse" }, challenge);
  equal(missed.phase, "incorrect");
  equal(missed.incorrectCount, 1);
  const duplicate = reduceGameplay(missed, { type: "accuse" }, challenge);
  equal(duplicate.incorrectCount, 1);
  const playing = reduceGameplay(missed, { type: "retry" }, challenge);
  const hinted = reduceGameplay(
    reduceGameplay(playing, { type: "use-hint" }, challenge),
    { type: "use-hint" },
    challenge,
  );
  equal(hinted.hintsUsed, 2);
  equal(reduceGameplay(hinted, { type: "use-hint" }, challenge).hintsUsed, 2);
  const revealed = reduceGameplay(hinted, { type: "reveal" }, challenge);
  equal(revealed.phase, "revealed");
  const afterReveal = reduceGameplay(
    reduceGameplay(revealed, { type: "select", suspectId: "mei-lin" }, challenge),
    { type: "accuse" },
    challenge,
  );
  equal(afterReveal.phase, "revealed");
});

test("a correct accusation completes once and navigation does not award points", () => {
  const solved = reduceGameplay(
    reduceGameplay(createGameplay(), { type: "select", suspectId: "mei-lin" }, challenge),
    { type: "accuse" },
    challenge,
  );
  equal(solved.phase, "completed");
  equal(reduceGameplay(solved, { type: "accuse" }, challenge).phase, "completed");
  const replay = reduceGameplay(solved, { type: "replay" }, challenge);
  equal(replay.mode, "replay");
  equal(replay.phase, "playing");
  equal(replay.incorrectCount, 0);
  const practice = reduceGameplay(solved, { type: "practice" }, challenge);
  equal(practice.mode, "practice");
  equal(completionNavigation("next").path, "/zones/mystery");
  equal(completionNavigation("zones").awardsPoints, false);
  equal(completionNavigation("home").awardsPoints, false);
});
