import assert from "node:assert/strict";
import test from "node:test";
import type { RegisteredPlayer } from "@brainarena/shared-types";
import { createMemoryAdapters } from "../../adapters/memory.js";
import type { Clock, IdSource } from "../clock.js";
import { createContentStudioService } from "../content/content-studio-service.js";
import { createGuestSessionService } from "../identity/guest-session-service.js";
import { presentProgression } from "../progression/progression.js";
import { createChallengeAttemptService, type AttemptActor } from "./challenge-attempt-service.js";

const growth = {
  mechanic: "sequence" as const,
  zone: "puzzle" as const,
  title: "The Right Order",
  prompt: "Arrange these events in the correct order to show how a seed grows into a plant.",
  instructions: "Move each event until the story reads from first to last.",
  items: [
    { id: "produces", label: "A plant produces seeds." },
    { id: "planted", label: "A seed is planted in soil." },
    { id: "water", label: "The seed absorbs water." },
    { id: "root", label: "A root begins to grow." },
    { id: "shoot", label: "A shoot emerges." },
    { id: "leaves", label: "Leaves develop." },
  ],
  order: ["planted", "water", "root", "shoot", "leaves", "produces"],
  explanation:
    "A planted seed takes up water, sends down a root, then lifts a shoot. Leaves open after the shoot, and the grown plant makes the next seeds.",
  hints: ["Water enters before a root can push into the soil."],
};

const wrongOrder = ["water", "planted", "root", "shoot", "leaves", "produces"];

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

test("a published sequence keeps its order private and scores guests and players with scoring-v1", async () => {
  const { adapters, guests, attempts, studio } = harness();
  const created = await studio.create(
    { subject: "author-1", role: "content_manager" },
    { ...growth, idempotencyKey: "growth-create" },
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
        reason: "The growth order is ready.",
      })
    ).ok,
    true,
  );
  assert.equal(
    (
      await studio.publish({ subject: "super-1", role: "super_admin" }, id, {
        revision: 3,
        idempotencyKey: "growth-publish",
      })
    ).ok,
    true,
  );
  const live = await adapters.catalogue.findPublished(id);
  assert.notDeepEqual(
    live?.sequence?.items.map((item) => item.id),
    growth.order,
  );
  assert.equal(JSON.stringify(live).includes('"order"'), false);

  const guest = await openGuest(guests);
  const actor: AttemptActor = { kind: "guest", credential: guest.credential };
  const started = await attempts.start({
    actor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "growth-start",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(started.ok, true);
  if (!started.ok) {
    return;
  }
  const sessionId = started.data.session.id;
  const malformed = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "growth-malformed",
    order: ["planted", "planted", "root", "shoot", "leaves", "produces"],
    untrusted: {
      order: ["planted", "planted", "root", "shoot", "leaves", "produces"],
      idempotencyKey: "growth-malformed",
    },
  });
  assert.equal(malformed.ok, false);
  if (!malformed.ok) {
    assert.equal(malformed.code, "validation_error");
  }
  const token = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "growth-token",
    answerId: "planted",
    untrusted: { answerId: "planted", idempotencyKey: "growth-token" },
  });
  assert.equal(token.ok, false);
  if (!token.ok) {
    assert.equal(token.code, "validation_error");
  }
  assert.equal((await adapters.sessions.findById(sessionId))?.incorrectCount, 0);
  const scored = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "growth-score",
    order: growth.order,
    untrusted: { order: growth.order, idempotencyKey: "growth-score", finalScore: 100 },
  });
  assert.equal(scored.ok, false);
  if (!scored.ok) {
    assert.equal(scored.code, "client_score_rejected");
  }
  const flagged = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "growth-flag",
    order: growth.order,
    untrusted: { order: growth.order, idempotencyKey: "growth-flag", correct: true },
  });
  assert.equal(flagged.ok, false);
  if (!flagged.ok) {
    assert.equal(flagged.code, "client_score_rejected");
  }
  const wrong = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "growth-wrong",
    order: wrongOrder,
    untrusted: { order: wrongOrder, idempotencyKey: "growth-wrong" },
  });
  assert.equal(wrong.ok && wrong.data.session.phase, "in_progress");
  assert.equal(wrong.ok && wrong.data.session.incorrectCount, 1);
  const hinted = await attempts.hint({
    actor,
    sessionId,
    idempotencyKey: "growth-hint",
    untrusted: { idempotencyKey: "growth-hint" },
  });
  assert.equal(hinted.ok && hinted.data.hintText, growth.hints[0]);
  assert.equal(hinted.ok && hinted.data.session.hintsUsed, 1);
  assert.equal(JSON.stringify(hinted).includes('"order"'), false);
  const solved = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "growth-solve",
    order: growth.order,
    untrusted: { order: growth.order, idempotencyKey: "growth-solve" },
  });
  assert.equal(solved.ok && solved.data.session.phase, "solved");
  assert.equal(JSON.stringify(solved).includes('"order"'), false);
  const completed = await attempts.complete({
    actor,
    sessionId,
    idempotencyKey: "growth-complete",
    untrusted: { idempotencyKey: "growth-complete" },
  });
  assert.equal(completed.ok && completed.data.award?.finalScore, 85);
  assert.equal(completed.ok && completed.data.award?.ruleVersion, "scoring-v1");
  assert.equal(completed.ok && completed.data.explanation, growth.explanation);
  assert.equal(JSON.stringify(completed).includes('"order"'), false);
  const again = await attempts.complete({
    actor,
    sessionId,
    idempotencyKey: "growth-complete-again",
    untrusted: { idempotencyKey: "growth-complete-again" },
  });
  assert.equal(again.ok, false);
  const second = await attempts.start({
    actor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "growth-start-2",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(second.ok, true);
  if (!second.ok) {
    return;
  }
  assert.equal(
    (
      await attempts.answer({
        actor,
        sessionId: second.data.session.id,
        idempotencyKey: "growth-solve-2",
        order: growth.order,
        untrusted: { order: growth.order, idempotencyKey: "growth-solve-2" },
      })
    ).ok,
    true,
  );
  const duplicate = await attempts.complete({
    actor,
    sessionId: second.data.session.id,
    idempotencyKey: "growth-complete-2",
    untrusted: { idempotencyKey: "growth-complete-2" },
  });
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) {
    assert.equal(duplicate.code, "duplicate_award");
  }
  const replay = await attempts.start({
    actor,
    challengeId: id,
    mode: "replay",
    idempotencyKey: "growth-replay",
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
        idempotencyKey: "growth-replay-answer",
        order: wrongOrder,
        untrusted: { order: wrongOrder, idempotencyKey: "growth-replay-answer" },
      })
    ).ok,
    true,
  );
  assert.equal(
    (
      await attempts.answer({
        actor,
        sessionId: replay.data.session.id,
        idempotencyKey: "growth-replay-solve",
        order: growth.order,
        untrusted: { order: growth.order, idempotencyKey: "growth-replay-solve" },
      })
    ).ok,
    true,
  );
  const replayed = await attempts.complete({
    actor,
    sessionId: replay.data.session.id,
    idempotencyKey: "growth-replay-complete",
    untrusted: { idempotencyKey: "growth-replay-complete" },
  });
  assert.equal(replayed.ok && replayed.data.award?.finalScore, 0);
  assert.equal(replayed.ok && replayed.data.award?.reason, "replay");
  const practice = await attempts.start({
    actor,
    challengeId: id,
    mode: "practice",
    idempotencyKey: "growth-practice",
    untrusted: { challengeId: id, mode: "practice" },
  });
  assert.equal(practice.ok, true);
  if (!practice.ok) {
    return;
  }
  assert.equal(
    (
      await attempts.answer({
        actor,
        sessionId: practice.data.session.id,
        idempotencyKey: "growth-practice-answer",
        order: growth.order,
        untrusted: { order: growth.order, idempotencyKey: "growth-practice-answer" },
      })
    ).ok,
    true,
  );
  const practiced = await attempts.complete({
    actor,
    sessionId: practice.data.session.id,
    idempotencyKey: "growth-practice-complete",
    untrusted: { idempotencyKey: "growth-practice-complete" },
  });
  assert.equal(practiced.ok && practiced.data.award?.finalScore, 0);
  assert.equal(practiced.ok && practiced.data.award?.reason, "practice");
  const progress = await guests.progress(guest.credential);
  assert.equal(progress.ok && progress.data.progress.seasonPoints, 85);
  assert.equal(progress.ok && progress.data.progress.completedChallengeIds.includes(id), true);

  const revealGuest = await openGuest(guests);
  const revealStart = await attempts.start({
    actor: { kind: "guest", credential: revealGuest.credential },
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "growth-reveal-start",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(revealStart.ok, true);
  if (!revealStart.ok) {
    return;
  }
  const revealed = await attempts.reveal({
    actor: { kind: "guest", credential: revealGuest.credential },
    sessionId: revealStart.data.session.id,
    idempotencyKey: "growth-reveal",
    untrusted: { idempotencyKey: "growth-reveal" },
  });
  assert.equal(revealed.ok && revealed.data.award?.finalScore, 0);
  assert.equal(revealed.ok && revealed.data.explanation, growth.explanation);
  const revealProgress = await guests.progress(revealGuest.credential);
  assert.equal(revealProgress.ok && revealProgress.data.progress.seasonPoints, 0);

  await adapters.players.save(player("player-1"));
  await adapters.players.save(player("player-2"));
  const playerActor: AttemptActor = { kind: "player", playerId: "player-1" };
  const playerStart = await attempts.start({
    actor: playerActor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "growth-player-start",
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
        idempotencyKey: "growth-player-answer",
        order: growth.order,
        untrusted: { order: growth.order, idempotencyKey: "growth-player-answer" },
      })
    ).ok,
    true,
  );
  const playerDone = await attempts.complete({
    actor: playerActor,
    sessionId: playerStart.data.session.id,
    idempotencyKey: "growth-player-complete",
    untrusted: { idempotencyKey: "growth-player-complete" },
  });
  assert.equal(playerDone.ok && playerDone.data.award?.finalScore, 100);
  const stored = await adapters.progression.find("player-1");
  assert.equal(presentProgression("player-1", stored).overall.points, 100);
  assert.equal(stored?.completedChallengeIds?.includes(id), true);
  const playerAgain = await attempts.start({
    actor: playerActor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "growth-player-start-2",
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
        idempotencyKey: "growth-player-answer-2",
        order: growth.order,
        untrusted: { order: growth.order, idempotencyKey: "growth-player-answer-2" },
      })
    ).ok,
    true,
  );
  const playerDuplicate = await attempts.complete({
    actor: playerActor,
    sessionId: playerAgain.data.session.id,
    idempotencyKey: "growth-player-complete-2",
    untrusted: { idempotencyKey: "growth-player-complete-2" },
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
  const created = await guests.create(`growth-guest-${String(guestKey)}`);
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
