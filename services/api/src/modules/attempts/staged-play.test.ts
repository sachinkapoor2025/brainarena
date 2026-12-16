import assert from "node:assert/strict";
import test from "node:test";
import type { RegisteredPlayer } from "@brainarena/shared-types";
import { createMemoryAdapters } from "../../adapters/memory.js";
import type { Clock, IdSource } from "../clock.js";
import { createContentStudioService } from "../content/content-studio-service.js";
import { createGuestSessionService } from "../identity/guest-session-service.js";
import { presentProgression } from "../progression/progression.js";
import { createChallengeAttemptService, type AttemptActor } from "./challenge-attempt-service.js";

const transmission = {
  mechanic: "staged" as const,
  zone: "mystery" as const,
  title: "The Final Transmission",
  prompt:
    "A damaged research station has sent a three-part emergency transmission. Solve each stage to reconstruct the message and restore communication.",
  stages: [
    {
      id: "signal",
      prompt: "Which signal is most likely to indicate that the station's power system is failing?",
      options: [
        { id: "steady", label: "A steady green status light." },
        { id: "warnings", label: "Repeated red power warnings." },
        { id: "temperature", label: "A normal temperature reading." },
      ],
      answerId: "warnings",
      hint: "A failing power system repeats its alarm instead of showing a calm status.",
    },
    {
      id: "connection",
      prompt:
        "The station's backup communication link is offline. What should the operator check first?",
      options: [
        { id: "supply", label: "The backup power supply." },
        { id: "inventory", label: "The cafeteria inventory." },
        { id: "paint", label: "The exterior paint condition." },
      ],
      answerId: "supply",
      hint: "A backup link needs its own power before anything else on the station matters.",
    },
    {
      id: "confirm",
      prompt:
        "The connection has been restored. What confirms that the message was successfully transmitted?",
      options: [
        { id: "acknowledgement", label: "A transmission acknowledgement." },
        { id: "light", label: "A brighter room light." },
        { id: "room", label: "A lower room temperature." },
      ],
      answerId: "acknowledgement",
      hint: "The station answers a successful send with an acknowledgement.",
    },
  ],
  explanation:
    "Red power warnings show the station is losing power. The backup link comes back only after its power supply is checked. An acknowledgement is the proof that the emergency message left the station.",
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

test("a staged challenge advances only on the server and awards scoring-v1 once", async () => {
  const { adapters, guests, attempts, studio } = harness();
  const created = await studio.create(
    { subject: "author-1", role: "content_manager" },
    { ...transmission, idempotencyKey: "transmission-create" },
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
        reason: "The transmission is ready.",
      })
    ).ok,
    true,
  );
  assert.equal(
    (
      await studio.publish({ subject: "super-1", role: "super_admin" }, id, {
        revision: 3,
        idempotencyKey: "transmission-publish",
      })
    ).ok,
    true,
  );
  const live = await adapters.catalogue.findPublished(id);
  assert.equal(live?.staged?.stageCount, 3);
  assert.equal(JSON.stringify(live).includes("warnings"), false);

  const guest = await openGuest(guests);
  const actor: AttemptActor = { kind: "guest", credential: guest.credential };
  const started = await attempts.start({
    actor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "transmission-start",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(started.ok, true);
  if (!started.ok) {
    return;
  }
  const sessionId = started.data.session.id;
  assert.equal(started.data.session.stageIndex, 0);
  assert.equal(started.data.stage?.id, "signal");
  assert.equal(started.data.stage?.index, 0);
  assert.equal(started.data.stage?.count, 3);
  assert.equal(JSON.stringify(started.data.stage).includes('"answerId"'), false);

  const future = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "transmission-future",
    answerId: "supply",
    untrusted: { answerId: "supply", idempotencyKey: "transmission-future" },
  });
  assert.equal(future.ok, false);
  if (!future.ok) {
    assert.equal(future.code, "validation_error");
  }
  assert.equal((await adapters.sessions.findById(sessionId))?.incorrectCount, 0);
  assert.equal((await adapters.sessions.findById(sessionId))?.stageIndex, 0);

  const unknown = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "transmission-unknown",
    answerId: "nope",
    untrusted: { answerId: "nope", idempotencyKey: "transmission-unknown" },
  });
  assert.equal(unknown.ok, false);
  if (!unknown.ok) {
    assert.equal(unknown.code, "validation_error");
  }

  const clientStage = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "transmission-client-stage",
    answerId: "warnings",
    untrusted: {
      answerId: "warnings",
      idempotencyKey: "transmission-client-stage",
      stageIndex: 2,
    },
  });
  assert.equal(clientStage.ok, false);
  if (!clientStage.ok) {
    assert.equal(clientStage.code, "validation_error");
  }
  assert.equal((await adapters.sessions.findById(sessionId))?.stageIndex, 0);

  const scored = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "transmission-score",
    answerId: "warnings",
    untrusted: {
      answerId: "warnings",
      idempotencyKey: "transmission-score",
      finalScore: 100,
    },
  });
  assert.equal(scored.ok, false);
  if (!scored.ok) {
    assert.equal(scored.code, "client_score_rejected");
  }

  const missed = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "transmission-miss",
    answerId: "steady",
    untrusted: { answerId: "steady", idempotencyKey: "transmission-miss" },
  });
  assert.equal(missed.ok && missed.data.session.phase, "in_progress");
  assert.equal(missed.ok && missed.data.session.incorrectCount, 1);
  assert.equal(missed.ok && missed.data.session.stageIndex, 0);
  assert.equal(missed.ok && missed.data.stage?.id, "signal");

  const hinted = await attempts.hint({
    actor,
    sessionId,
    idempotencyKey: "transmission-hint",
    untrusted: { idempotencyKey: "transmission-hint" },
  });
  assert.equal(hinted.ok && hinted.data.hintText, transmission.stages[0]?.hint);
  assert.equal(hinted.ok && hinted.data.session.hintsUsed, 1);
  assert.equal(
    JSON.stringify(hinted).includes(transmission.stages[1]?.hint ?? "missing-hint"),
    false,
  );

  const first = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "transmission-stage-1",
    answerId: "warnings",
    untrusted: { answerId: "warnings", idempotencyKey: "transmission-stage-1" },
  });
  assert.equal(first.ok && first.data.session.phase, "in_progress");
  assert.equal(first.ok && first.data.session.stageIndex, 1);
  assert.equal(first.ok && first.data.stage?.id, "connection");
  const repeated = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "transmission-stage-1",
    answerId: "warnings",
    untrusted: { answerId: "warnings", idempotencyKey: "transmission-stage-1" },
  });
  assert.equal(repeated.ok && repeated.data.session.stageIndex, 1);

  const reopened = await attempts.get(actor, sessionId);
  assert.equal(reopened.ok && reopened.data.session.stageIndex, 1);
  assert.equal(reopened.ok && reopened.data.stage?.prompt, transmission.stages[1]?.prompt);

  const finishedStage = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "transmission-finished-stage",
    answerId: "warnings",
    untrusted: { answerId: "warnings", idempotencyKey: "transmission-finished-stage" },
  });
  assert.equal(finishedStage.ok, false);
  if (!finishedStage.ok) {
    assert.equal(finishedStage.code, "validation_error");
  }
  assert.equal((await adapters.sessions.findById(sessionId))?.incorrectCount, 1);
  assert.equal((await adapters.sessions.findById(sessionId))?.stageIndex, 1);

  const second = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "transmission-stage-2",
    answerId: "supply",
    untrusted: { answerId: "supply", idempotencyKey: "transmission-stage-2" },
  });
  assert.equal(second.ok && second.data.stage?.id, "confirm");
  assert.equal(second.ok && second.data.session.stageIndex, 2);
  const third = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "transmission-stage-3",
    answerId: "acknowledgement",
    untrusted: { answerId: "acknowledgement", idempotencyKey: "transmission-stage-3" },
  });
  assert.equal(third.ok && third.data.session.phase, "solved");
  assert.equal(third.ok && third.data.award, null);

  const completed = await attempts.complete({
    actor,
    sessionId,
    idempotencyKey: "transmission-complete",
    untrusted: { idempotencyKey: "transmission-complete" },
  });
  assert.equal(completed.ok && completed.data.award?.finalScore, 85);
  assert.equal(completed.ok && completed.data.award?.ruleVersion, "scoring-v1");
  assert.equal(completed.ok && completed.data.explanation, transmission.explanation);
  assert.equal(JSON.stringify(completed).includes('"answerId"'), false);
  const guestProgress = await guests.getByCredential(guest.credential);
  assert.equal(guestProgress.ok && guestProgress.data.progress.seasonPoints, 85);
  assert.equal(
    guestProgress.ok && guestProgress.data.progress.completedChallengeIds.includes(id),
    true,
  );

  const again = await attempts.complete({
    actor,
    sessionId,
    idempotencyKey: "transmission-complete-again",
    untrusted: { idempotencyKey: "transmission-complete-again" },
  });
  assert.equal(again.ok, false);

  const rankedAgain = await attempts.start({
    actor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "transmission-start-2",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(rankedAgain.ok, true);
  if (!rankedAgain.ok) {
    return;
  }
  for (const [key, answerId] of [
    ["transmission-again-1", "warnings"],
    ["transmission-again-2", "supply"],
    ["transmission-again-3", "acknowledgement"],
  ] as const) {
    assert.equal(
      (
        await attempts.answer({
          actor,
          sessionId: rankedAgain.data.session.id,
          idempotencyKey: key,
          answerId,
          untrusted: { answerId, idempotencyKey: key },
        })
      ).ok,
      true,
    );
  }
  const duplicate = await attempts.complete({
    actor,
    sessionId: rankedAgain.data.session.id,
    idempotencyKey: "transmission-duplicate",
    untrusted: { idempotencyKey: "transmission-duplicate" },
  });
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) {
    assert.equal(duplicate.code, "duplicate_award");
  }

  const replay = await attempts.start({
    actor,
    challengeId: id,
    mode: "replay",
    idempotencyKey: "transmission-replay",
    untrusted: { challengeId: id, mode: "replay" },
  });
  assert.equal(replay.ok, true);
  if (!replay.ok) {
    return;
  }
  for (const [key, answerId] of [
    ["transmission-replay-1", "warnings"],
    ["transmission-replay-2", "supply"],
    ["transmission-replay-3", "acknowledgement"],
  ] as const) {
    assert.equal(
      (
        await attempts.answer({
          actor,
          sessionId: replay.data.session.id,
          idempotencyKey: key,
          answerId,
          untrusted: { answerId, idempotencyKey: key },
        })
      ).ok,
      true,
    );
  }
  const replayed = await attempts.complete({
    actor,
    sessionId: replay.data.session.id,
    idempotencyKey: "transmission-replay-complete",
    untrusted: { idempotencyKey: "transmission-replay-complete" },
  });
  assert.equal(replayed.ok && replayed.data.award?.finalScore, 0);
  assert.equal(replayed.ok && replayed.data.award?.reason, "replay");

  const practice = await attempts.start({
    actor,
    challengeId: id,
    mode: "practice",
    idempotencyKey: "transmission-practice",
    untrusted: { challengeId: id, mode: "practice" },
  });
  assert.equal(practice.ok, true);
  if (!practice.ok) {
    return;
  }
  for (const [key, answerId] of [
    ["transmission-practice-1", "warnings"],
    ["transmission-practice-2", "supply"],
    ["transmission-practice-3", "acknowledgement"],
  ] as const) {
    assert.equal(
      (
        await attempts.answer({
          actor,
          sessionId: practice.data.session.id,
          idempotencyKey: key,
          answerId,
          untrusted: { answerId, idempotencyKey: key },
        })
      ).ok,
      true,
    );
  }
  const practiced = await attempts.complete({
    actor,
    sessionId: practice.data.session.id,
    idempotencyKey: "transmission-practice-complete",
    untrusted: { idempotencyKey: "transmission-practice-complete" },
  });
  assert.equal(practiced.ok && practiced.data.award?.finalScore, 0);
  assert.equal(practiced.ok && practiced.data.award?.reason, "practice");

  const revealGuest = await openGuest(guests);
  const revealActor: AttemptActor = { kind: "guest", credential: revealGuest.credential };
  const revealStart = await attempts.start({
    actor: revealActor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "transmission-reveal-start",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(revealStart.ok, true);
  if (!revealStart.ok) {
    return;
  }
  const revealed = await attempts.reveal({
    actor: revealActor,
    sessionId: revealStart.data.session.id,
    idempotencyKey: "transmission-reveal",
    untrusted: { idempotencyKey: "transmission-reveal" },
  });
  assert.equal(revealed.ok && revealed.data.session.phase, "revealed");
  assert.equal(revealed.ok && revealed.data.award?.finalScore, 0);
  assert.equal(revealed.ok && revealed.data.explanation, transmission.explanation);
  assert.equal(JSON.stringify(revealed).includes('"answerId"'), false);
  const revealProgress = await guests.getByCredential(revealGuest.credential);
  assert.equal(revealProgress.ok && revealProgress.data.progress.seasonPoints, 0);

  await adapters.players.save(player("player-1"));
  const playerActor: AttemptActor = { kind: "player", playerId: "player-1" };
  const playerStart = await attempts.start({
    actor: playerActor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "transmission-player-start",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(playerStart.ok, true);
  if (!playerStart.ok) {
    return;
  }
  for (const [key, answerId] of [
    ["transmission-player-1", "warnings"],
    ["transmission-player-2", "supply"],
    ["transmission-player-3", "acknowledgement"],
  ] as const) {
    assert.equal(
      (
        await attempts.answer({
          actor: playerActor,
          sessionId: playerStart.data.session.id,
          idempotencyKey: key,
          answerId,
          untrusted: { answerId, idempotencyKey: key },
        })
      ).ok,
      true,
    );
  }
  const playerDone = await attempts.complete({
    actor: playerActor,
    sessionId: playerStart.data.session.id,
    idempotencyKey: "transmission-player-complete",
    untrusted: { idempotencyKey: "transmission-player-complete" },
  });
  assert.equal(playerDone.ok && playerDone.data.award?.finalScore, 100);
  assert.equal(
    presentProgression("player-1", await adapters.progression.find("player-1")).overall.points,
    100,
  );
  const stored = await adapters.sessions.findById(playerStart.data.session.id);
  assert.equal(stored?.phase, "completed");
});

let guestKey = 0;

async function openGuest(guests: ReturnType<typeof createGuestSessionService>) {
  guestKey += 1;
  const created = await guests.create(`transmission-guest-${String(guestKey)}`);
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
