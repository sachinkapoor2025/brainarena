import assert from "node:assert/strict";
import test from "node:test";
import type { RegisteredPlayer } from "@brainarena/shared-types";
import { createMemoryAdapters } from "../../adapters/memory.js";
import type { Clock, IdSource } from "../clock.js";
import { createContentStudioService } from "../content/content-studio-service.js";
import { createGuestSessionService } from "../identity/guest-session-service.js";
import { presentProgression } from "../progression/progression.js";
import { createChallengeAttemptService, type AttemptActor } from "./challenge-attempt-service.js";

const pattern = {
  mechanic: "choice" as const,
  zone: "puzzle" as const,
  title: "The Missing Pattern",
  prompt: "Which number completes the sequence? 2, 6, 12, 20, 30, ?",
  options: [
    { id: "thirty-six", label: "36" },
    { id: "forty", label: "40" },
    { id: "forty-two", label: "42" },
    { id: "forty-eight", label: "48" },
  ],
  answerId: "forty-two",
  explanation: "The differences are 4, 6, 8, 10 and then 12.",
  hints: ["The gap grows by two each time.", "The first gap is 4."],
};

function harness() {
  const adapters = createMemoryAdapters();
  const clock: Clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };
  let sequence = 0;
  const ids: IdSource = {
    next(prefix: string) {
      sequence += 1;
      return `${prefix}-${String(sequence)}`;
    },
  };
  const guests = createGuestSessionService({
    guests: adapters.guests,
    players: adapters.players,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
  });
  const attempts = createChallengeAttemptService({
    guests,
    players: adapters.players,
    catalogue: adapters.catalogue,
    content: adapters.content,
    sessions: adapters.sessions,
    ledger: adapters.ledger,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
  });
  const studio = createContentStudioService({
    content: adapters.content,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
  });
  return { adapters, guests, attempts, studio };
}

test("a published choice keeps the answer private and scores guests and players with scoring-v1", async () => {
  const { adapters, guests, attempts, studio } = harness();
  const created = await studio.create(
    { subject: "author-1", role: "content_manager" },
    { ...pattern, idempotencyKey: "pattern-create" },
  );
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  const id = created.data.version.id;
  assert.equal(
    (await studio.submit({ subject: "author-1", role: "content_manager" }, id, { revision: 1 })).ok,
    true,
  );
  assert.equal(
    (
      await studio.approve({ subject: "review-1", role: "reviewer" }, id, {
        revision: 2,
        reason: "The gaps are clear.",
      })
    ).ok,
    true,
  );
  assert.equal(
    (
      await studio.publish({ subject: "super-1", role: "super_admin" }, id, {
        revision: 3,
        idempotencyKey: "pattern-publish",
      })
    ).ok,
    true,
  );

  const guest = await openGuest(guests);
  const actor: AttemptActor = { kind: "guest", credential: guest.credential };
  const started = await attempts.start({
    actor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "pattern-start",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(started.ok, true);
  if (!started.ok) {
    return;
  }
  const sessionId = started.data.session.id;
  const invalid = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "pattern-invalid",
    answerId: "not-an-option",
    untrusted: { answerId: "not-an-option", idempotencyKey: "pattern-invalid" },
  });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert.equal(invalid.code, "validation_error");
  }
  const scored = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "pattern-score",
    answerId: "forty-two",
    untrusted: { answerId: "forty-two", idempotencyKey: "pattern-score", finalScore: 100 },
  });
  assert.equal(scored.ok, false);
  if (!scored.ok) {
    assert.equal(scored.code, "client_score_rejected");
  }
  const wrong = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "pattern-wrong",
    answerId: "thirty-six",
    untrusted: { answerId: "thirty-six", idempotencyKey: "pattern-wrong" },
  });
  assert.equal(wrong.ok && wrong.data.session.phase, "in_progress");
  assert.equal(wrong.ok && wrong.data.session.incorrectCount, 1);
  const hinted = await attempts.hint({
    actor,
    sessionId,
    idempotencyKey: "pattern-hint",
    untrusted: { idempotencyKey: "pattern-hint" },
  });
  assert.equal(hinted.ok && hinted.data.hintText, pattern.hints[0]);
  assert.equal(hinted.ok && hinted.data.session.hintsUsed, 1);
  assert.equal(JSON.stringify(hinted).includes("forty-two"), false);
  const solved = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "pattern-solve",
    answerId: "forty-two",
    untrusted: { answerId: "forty-two", idempotencyKey: "pattern-solve" },
  });
  assert.equal(solved.ok && solved.data.session.phase, "solved");
  const completed = await attempts.complete({
    actor,
    sessionId,
    idempotencyKey: "pattern-complete",
    untrusted: { idempotencyKey: "pattern-complete" },
  });
  assert.equal(completed.ok && completed.data.award?.finalScore, 85);
  assert.equal(completed.ok && completed.data.award?.ruleVersion, "scoring-v1");
  assert.equal(completed.ok && completed.data.explanation, pattern.explanation);
  assert.equal(JSON.stringify(completed).includes("forty-two"), false);
  const again = await attempts.complete({
    actor,
    sessionId,
    idempotencyKey: "pattern-complete-again",
    untrusted: { idempotencyKey: "pattern-complete-again" },
  });
  assert.equal(again.ok, false);
  const second = await attempts.start({
    actor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "pattern-start-2",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(second.ok, true);
  if (!second.ok) {
    return;
  }
  const secondSolve = await attempts.answer({
    actor,
    sessionId: second.data.session.id,
    idempotencyKey: "pattern-solve-2",
    answerId: "forty-two",
    untrusted: { answerId: "forty-two", idempotencyKey: "pattern-solve-2" },
  });
  assert.equal(secondSolve.ok, true);
  const duplicate = await attempts.complete({
    actor,
    sessionId: second.data.session.id,
    idempotencyKey: "pattern-complete-2",
    untrusted: { idempotencyKey: "pattern-complete-2" },
  });
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) {
    assert.equal(duplicate.code, "duplicate_award");
  }
  const replay = await attempts.start({
    actor,
    challengeId: id,
    mode: "replay",
    idempotencyKey: "pattern-replay",
    untrusted: { challengeId: id, mode: "replay" },
  });
  assert.equal(replay.ok, true);
  if (!replay.ok) {
    return;
  }
  assert.equal(
    (
      await attempts.answer({
        actor,
        sessionId: replay.data.session.id,
        idempotencyKey: "pattern-replay-answer",
        answerId: "forty-two",
        untrusted: { answerId: "forty-two", idempotencyKey: "pattern-replay-answer" },
      })
    ).ok,
    true,
  );
  const replayed = await attempts.complete({
    actor,
    sessionId: replay.data.session.id,
    idempotencyKey: "pattern-replay-complete",
    untrusted: { idempotencyKey: "pattern-replay-complete" },
  });
  assert.equal(replayed.ok && replayed.data.award?.finalScore, 0);
  assert.equal(replayed.ok && replayed.data.award?.reason, "replay");
  const progress = await guests.progress(guest.credential);
  assert.equal(progress.ok && progress.data.progress.seasonPoints, 85);
  assert.equal(progress.ok && progress.data.progress.completedChallengeIds.includes(id), true);

  const revealGuest = await openGuest(guests);
  const revealStart = await attempts.start({
    actor: { kind: "guest", credential: revealGuest.credential },
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "pattern-reveal-start",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(revealStart.ok, true);
  if (!revealStart.ok) {
    return;
  }
  const revealed = await attempts.reveal({
    actor: { kind: "guest", credential: revealGuest.credential },
    sessionId: revealStart.data.session.id,
    idempotencyKey: "pattern-reveal",
    untrusted: { idempotencyKey: "pattern-reveal" },
  });
  assert.equal(revealed.ok && revealed.data.award?.finalScore, 0);
  assert.equal(revealed.ok && revealed.data.explanation, pattern.explanation);
  const revealProgress = await guests.progress(revealGuest.credential);
  assert.equal(revealProgress.ok && revealProgress.data.progress.seasonPoints, 0);

  await adapters.players.save(player("player-1"));
  await adapters.players.save(player("player-2"));
  const playerActor: AttemptActor = { kind: "player", playerId: "player-1" };
  const playerStart = await attempts.start({
    actor: playerActor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "pattern-player-start",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(playerStart.ok, true);
  if (!playerStart.ok) {
    return;
  }
  const foreign = await attempts.get(
    { kind: "player", playerId: "player-2" },
    playerStart.data.session.id,
  );
  assert.equal(foreign.ok, false);
  if (!foreign.ok) {
    assert.equal(foreign.code, "forbidden");
  }
  assert.equal(
    (
      await attempts.answer({
        actor: playerActor,
        sessionId: playerStart.data.session.id,
        idempotencyKey: "pattern-player-answer",
        answerId: "forty-two",
        untrusted: { answerId: "forty-two", idempotencyKey: "pattern-player-answer" },
      })
    ).ok,
    true,
  );
  const playerDone = await attempts.complete({
    actor: playerActor,
    sessionId: playerStart.data.session.id,
    idempotencyKey: "pattern-player-complete",
    untrusted: { idempotencyKey: "pattern-player-complete" },
  });
  assert.equal(playerDone.ok && playerDone.data.award?.finalScore, 100);
  const stored = await adapters.progression.find("player-1");
  assert.equal(presentProgression("player-1", stored).overall.points, 100);
  assert.equal(stored?.completedChallengeIds?.includes(id), true);
  const playerAgain = await attempts.start({
    actor: playerActor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "pattern-player-start-2",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(playerAgain.ok, true);
  if (!playerAgain.ok) {
    return;
  }
  assert.equal(
    (
      await attempts.answer({
        actor: playerActor,
        sessionId: playerAgain.data.session.id,
        idempotencyKey: "pattern-player-answer-2",
        answerId: "forty-two",
        untrusted: { answerId: "forty-two", idempotencyKey: "pattern-player-answer-2" },
      })
    ).ok,
    true,
  );
  const playerDuplicate = await attempts.complete({
    actor: playerActor,
    sessionId: playerAgain.data.session.id,
    idempotencyKey: "pattern-player-complete-2",
    untrusted: { idempotencyKey: "pattern-player-complete-2" },
  });
  assert.equal(playerDuplicate.ok, false);
  if (!playerDuplicate.ok) {
    assert.equal(playerDuplicate.code, "duplicate_award");
  }
  assert.equal(
    presentProgression("player-1", await adapters.progression.find("player-1")).overall.points,
    100,
  );
});

let guestKey = 0;

async function openGuest(guests: ReturnType<typeof createGuestSessionService>) {
  guestKey += 1;
  const created = await guests.create(`pattern-guest-${String(guestKey)}`);
  assert.equal(created.ok, true);
  if (!created.ok) {
    throw new Error("guest session was not created");
  }
  return created.data;
}

function player(playerId: string): RegisteredPlayer {
  return {
    playerId,
    kind: "registered",
    cognito: { provider: "cognito_user_pool", subject: playerId },
    displayName: "Meera",
    ageCategory: "18+",
    countryCode: "IN",
    emailVerified: true,
    status: "active",
    privacy: {
      worldLeaderboardVisibility: true,
      showRegisteredCountry: true,
      spoilerFreeShareCards: true,
    },
    aiHelper: { nudges: false, postCaseExplanation: false, strictSolo: false },
    notifications: {
      dailyCase: false,
      engagement: false,
      promotionalEmail: false,
      quietHours: { enabled: false, start: "22:00", end: "07:00", timeZone: "UTC" },
    },
    mergedGuestSessionIds: [],
  };
}
