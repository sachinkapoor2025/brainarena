import assert from "node:assert/strict";
import test from "node:test";
import type { PublishedChallenge, RegisteredPlayer } from "@brainarena/shared-types";
import { createMemoryAdapters } from "../../adapters/memory.js";
import { presentProgression } from "../progression/progression.js";
import { GUEST_INACTIVITY_MS, UNFINISHED_CHALLENGE_MS } from "../identity/session-policy.js";
import { createGuestSessionService } from "../identity/guest-session-service.js";
import {
  createChallengeAttemptService,
  type AttemptActor,
  type ChallengeAttemptService,
} from "./challenge-attempt-service.js";

const mango: PublishedChallenge = {
  id: "mango",
  zone: "mystery",
  version: 1,
  publication: "published",
  title: "The Missing Mango Cake",
};

function harness() {
  const adapters = createMemoryAdapters();
  adapters.catalogue.seed(mango, "suspect-1");
  let current = Date.parse("2026-06-01T00:00:00.000Z");
  const clock = {
    nowIso: () => new Date(current).toISOString(),
    advance(ms: number) {
      current += ms;
    },
  };
  let sequence = 0;
  const ids = {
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
  return { adapters, clock, guests, attempts };
}

test("an unfinished challenge expires after seven days and awards no points", async () => {
  const { attempts, guests, adapters, clock } = harness();
  const guest = await openGuest(guests);
  const started = await start(attempts, guest.credential, "ranked", "start-expire");
  assert.equal(started.startedAt, clock.nowIso());
  clock.advance(UNFINISHED_CHALLENGE_MS);
  const completed = await attempts.complete(
    command(guest.credential, started.id, "complete-expire"),
  );
  assert.equal(completed.ok, false);
  if (!completed.ok) {
    assert.equal(completed.code, "session_expired");
  }
  assert.equal(await adapters.ledger.findAward(`guest:${guest.session.id}`, "mango", 1), null);
  const progress = await guests.progress(guest.credential);
  assert.equal(progress.ok && progress.data.progress.seasonPoints, 0);
});

test("a ranked solve scores 100 and a repeated completion does not award again", async () => {
  const { attempts, guests, adapters } = harness();
  const guest = await openGuest(guests);
  const started = await attempts.start({
    actor: guestActor(guest.credential),
    challengeId: "mango",
    mode: "ranked",
    idempotencyKey: "start-ranked-1",
    untrusted: { challengeId: "mango", mode: "ranked" },
  });
  assert.equal(started.ok && started.data.session.phase, "in_progress");
  if (!started.ok) {
    return;
  }
  const solved = await attempts.answer({
    actor: guestActor(guest.credential),
    sessionId: started.data.session.id,
    idempotencyKey: "answer-correct-1",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "answer-correct-1" },
  });
  assert.equal(solved.ok && solved.data.session.phase, "solved");
  if (!solved.ok) {
    return;
  }
  const completed = await attempts.complete(
    command(guest.credential, solved.data.session.id, "complete-1"),
  );
  assert.equal(completed.ok, true);
  if (!completed.ok) {
    return;
  }
  assert.equal(completed.data.award?.ruleVersion, "scoring-v1");
  assert.equal(completed.data.award?.finalScore, 100);
  assert.equal(completed.data.award?.eligible, true);
  const replay = await attempts.complete(
    command(guest.credential, solved.data.session.id, "complete-1"),
  );
  assert.equal(replay.ok && replay.data.award?.finalScore, 100);
  const again = await attempts.complete(
    command(guest.credential, solved.data.session.id, "complete-2"),
  );
  assert.equal(again.ok, false);
  if (!again.ok) {
    assert.equal(again.code, "invalid_transition");
  }
  const progress = await adapters.guests.findById(guest.session.id);
  assert.equal(progress?.progress.seasonPoints, 100);
  const award = await adapters.ledger.findAward(`guest:${guest.session.id}`, "mango", 1);
  assert.equal(award?.award.finalScore, 100);
});

test("one hint and the free first miss score 85 and match the ledger", async () => {
  const { attempts, guests, adapters } = harness();
  const guest = await openGuest(guests);
  const started = await start(attempts, guest.credential, "ranked", "start-eighty-five");
  await attempts.hint(command(guest.credential, started.id, "hint-eighty-five"));
  await attempts.answer({
    actor: guestActor(guest.credential),
    sessionId: started.id,
    idempotencyKey: "miss-eighty-five",
    answerId: "wrong",
    untrusted: { answerId: "wrong", idempotencyKey: "miss-eighty-five" },
  });
  await attempts.answer({
    actor: guestActor(guest.credential),
    sessionId: started.id,
    idempotencyKey: "solve-eighty-five",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "solve-eighty-five" },
  });
  const completed = await attempts.complete(
    command(guest.credential, started.id, "complete-eighty-five"),
  );
  assert.equal(completed.ok && completed.data.award?.finalScore, 85);
  assert.equal(completed.ok && completed.data.award?.basePoints, 60);
  assert.equal(completed.ok && completed.data.award?.bonusPoints, 25);
  const award = await adapters.ledger.findAward(`guest:${guest.session.id}`, "mango", 1);
  assert.equal(award?.award.finalScore, 85);
  const progress = await adapters.guests.findById(guest.session.id);
  assert.equal(progress?.progress.seasonPoints, 85);
});

test("concurrent completion writes one ledger award and one guest total", async () => {
  const { attempts, guests, adapters } = harness();
  const guest = await openGuest(guests);
  const started = await start(attempts, guest.credential, "ranked", "start-race");
  await attempts.answer({
    actor: guestActor(guest.credential),
    sessionId: started.id,
    idempotencyKey: "solve-race",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "solve-race" },
  });
  const raced = await Promise.all([
    attempts.complete(command(guest.credential, started.id, "complete-race-a")),
    attempts.complete(command(guest.credential, started.id, "complete-race-b")),
  ]);
  assert.equal(raced.filter((result) => result.ok).length, 1);
  const winner = raced.find((result) => result.ok);
  assert.equal(winner?.ok && winner.data.award?.finalScore, 100);
  const award = await adapters.ledger.findAward(`guest:${guest.session.id}`, "mango", 1);
  assert.equal(award?.award.finalScore, 100);
  const progress = await adapters.guests.findById(guest.session.id);
  assert.equal(progress?.progress.seasonPoints, 100);
});

test("a merged guest award blocks the same version and leaves a later version open", async () => {
  const { attempts, guests, adapters, clock } = harness();
  await adapters.players.save(registeredPlayer("player-1", "subject-1"));
  await adapters.players.save(registeredPlayer("player-2", "subject-2"));
  const guest = await openGuest(guests);
  const solved = await solve(attempts, guest.credential, "ranked", "merge-award");
  assert.equal(solved.ok && solved.data.award?.finalScore, 100);
  const merged = await guests.merge({
    guestSessionId: guest.session.id,
    playerId: "player-1",
    idempotencyKey: "merge-award-1",
  });
  assert.equal(merged.ok && merged.data.pointsApplied, 100);
  assert.equal(merged.ok && merged.data.points, 100);
  const guestAward = await adapters.ledger.findAward(`guest:${guest.session.id}`, "mango", 1);
  assert.equal(guestAward?.award.finalScore, 100);
  assert.equal(await adapters.ledger.findAward("player-1", "mango", 1), null);
  const linked = await adapters.players.findById("player-1");
  assert.deepEqual(linked?.mergedGuestSessionIds, [guest.session.id]);

  const actor: AttemptActor = { kind: "player", playerId: "player-1" };
  const started = await attempts.start({
    actor,
    challengeId: "mango",
    mode: "ranked",
    idempotencyKey: "player-after-merge",
    untrusted: { challengeId: "mango", mode: "ranked" },
  });
  assert.equal(started.ok, true);
  if (!started.ok) {
    return;
  }
  await attempts.answer({
    actor,
    sessionId: started.data.session.id,
    idempotencyKey: "player-after-merge-solve",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "player-after-merge-solve" },
  });
  const blocked = await attempts.complete({
    actor,
    sessionId: started.data.session.id,
    idempotencyKey: "player-after-merge-complete",
    untrusted: { idempotencyKey: "player-after-merge-complete" },
  });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.code, "duplicate_award");
  }
  assert.equal(await adapters.ledger.findAward("player-1", "mango", 1), null);
  assert.equal(
    (await adapters.ledger.findAward(`guest:${guest.session.id}`, "mango", 1))?.award.finalScore,
    100,
  );

  const retry = await guests.merge({
    guestSessionId: guest.session.id,
    playerId: "player-1",
    idempotencyKey: "merge-award-2",
  });
  assert.equal(retry.ok && retry.data.pointsApplied, 0);
  assert.equal(retry.ok && retry.data.points, 100);
  assert.deepEqual((await adapters.players.findById("player-1"))?.mergedGuestSessionIds, [
    guest.session.id,
  ]);
  const other = await guests.merge({
    guestSessionId: guest.session.id,
    playerId: "player-2",
    idempotencyKey: "merge-award-3",
  });
  assert.equal(other.ok, false);
  if (!other.ok) {
    assert.equal(other.code, "conflict");
  }
  assert.deepEqual((await adapters.players.findById("player-2"))?.mergedGuestSessionIds, []);
  assert.equal((await adapters.guests.findById(guest.session.id))?.merge.points, 100);

  adapters.catalogue.seed({ ...mango, version: 2 }, "suspect-1");
  const next = await attempts.start({
    actor,
    challengeId: "mango",
    mode: "ranked",
    idempotencyKey: "player-version-2",
    untrusted: { challengeId: "mango", mode: "ranked" },
  });
  assert.equal(next.ok && next.data.session.challengeVersion, 2);
  if (!next.ok) {
    return;
  }
  await attempts.answer({
    actor,
    sessionId: next.data.session.id,
    idempotencyKey: "player-version-2-solve",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "player-version-2-solve" },
  });
  const versionTwo = await attempts.complete({
    actor,
    sessionId: next.data.session.id,
    idempotencyKey: "player-version-2-complete",
    untrusted: { idempotencyKey: "player-version-2-complete" },
  });
  assert.equal(versionTwo.ok && versionTwo.data.award?.finalScore, 100);
  assert.equal((await adapters.ledger.findAward("player-1", "mango", 2))?.award.finalScore, 100);
  assert.equal(await adapters.ledger.findAward("player-1", "mango", 1), null);
  assert.equal((await adapters.guests.findById(guest.session.id))?.progress.seasonPoints, 100);

  const expiredGuest = await openGuest(guests);
  clock.advance(GUEST_INACTIVITY_MS);
  const expired = await guests.merge({
    guestSessionId: expiredGuest.session.id,
    playerId: "player-1",
    idempotencyKey: "merge-expired",
  });
  assert.equal(expired.ok, false);
  if (!expired.ok) {
    assert.equal(expired.code, "session_expired");
  }
  assert.deepEqual((await adapters.players.findById("player-1"))?.mergedGuestSessionIds, [
    guest.session.id,
  ]);
});

test("zone counts increase once for a ranked award and stay unconfigured", async () => {
  const { attempts, guests, adapters } = harness();
  await adapters.players.save(registeredPlayer("player-1", "subject-1"));
  await adapters.players.save(registeredPlayer("player-2", "subject-2"));
  adapters.catalogue.seed(
    {
      id: "pun",
      zone: "funny",
      version: 1,
      publication: "published",
      title: "A Small Pun",
    },
    "suspect-1",
  );
  const guest = await openGuest(guests);
  await solve(attempts, guest.credential, "practice", "mastery-practice");
  await solve(attempts, guest.credential, "replay", "mastery-replay");
  const revealed = await start(attempts, guest.credential, "ranked", "mastery-reveal-start");
  const reveal = await attempts.reveal(command(guest.credential, revealed.id, "mastery-reveal"));
  assert.equal(reveal.ok, true);
  assert.equal(await adapters.progression.find(`guest:${guest.session.id}`), null);
  const missing = presentProgression(`guest:${guest.session.id}`, null);
  assert.equal(missing.recorded, false);
  assert.equal(missing.mastery, "unconfigured");
  assert.equal(missing.overall.completedCount, null);

  await solve(attempts, guest.credential, "ranked", "mastery-mystery");
  const startedAgain = await start(attempts, guest.credential, "ranked", "mastery-mystery-again");
  await attempts.answer({
    actor: guestActor(guest.credential),
    sessionId: startedAgain.id,
    idempotencyKey: "mastery-mystery-again-solve",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "mastery-mystery-again-solve" },
  });
  const duplicate = await attempts.complete(
    command(guest.credential, startedAgain.id, "mastery-mystery-again-complete"),
  );
  assert.equal(duplicate.ok, false);
  const funny = await attempts.start({
    actor: guestActor(guest.credential),
    challengeId: "pun",
    mode: "ranked",
    idempotencyKey: "mastery-funny",
    untrusted: { challengeId: "pun", mode: "ranked" },
  });
  assert.equal(funny.ok, true);
  if (!funny.ok) {
    return;
  }
  await attempts.answer({
    actor: guestActor(guest.credential),
    sessionId: funny.data.session.id,
    idempotencyKey: "mastery-funny-solve",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "mastery-funny-solve" },
  });
  const funnyDone = await attempts.complete(
    command(guest.credential, funny.data.session.id, "mastery-funny-complete"),
  );
  assert.equal(funnyDone.ok, true);
  const guestView = presentProgression(
    `guest:${guest.session.id}`,
    await adapters.progression.find(`guest:${guest.session.id}`),
  );
  assert.equal(guestView.mastery, "unconfigured");
  assert.equal(guestView.zones.find((zone) => zone.zone === "mystery")?.completedCount, 1);
  assert.equal(guestView.zones.find((zone) => zone.zone === "funny")?.completedCount, 1);
  assert.equal(guestView.zones.find((zone) => zone.zone === "puzzle")?.completedCount, 0);
  assert.equal(guestView.overall.completedCount, 2);
  assert.equal(guestView.overall.points, 200);
  assert.equal(
    (await adapters.achievements.findAwards(`guest:${guest.session.id}`)).items.length,
    0,
  );

  const merged = await guests.merge({
    guestSessionId: guest.session.id,
    playerId: "player-1",
    idempotencyKey: "mastery-merge",
  });
  assert.equal(merged.ok, true);
  const playerView = presentProgression("player-1", await adapters.progression.find("player-1"));
  assert.equal(playerView.overall.completedCount, 2);
  assert.equal(playerView.overall.points, 200);
  assert.equal(playerView.mastery, "unconfigured");
  assert.equal((await adapters.achievements.findAwards("player-1")).items.length, 0);
  const retry = await guests.merge({
    guestSessionId: guest.session.id,
    playerId: "player-1",
    idempotencyKey: "mastery-merge-retry",
  });
  assert.equal(retry.ok && retry.data.pointsApplied, 0);
  assert.equal(
    presentProgression("player-1", await adapters.progression.find("player-1")).overall
      .completedCount,
    2,
  );
  const other = await guests.merge({
    guestSessionId: guest.session.id,
    playerId: "player-2",
    idempotencyKey: "mastery-merge-other",
  });
  assert.equal(other.ok, false);
  assert.equal(
    presentProgression("player-2", await adapters.progression.find("player-2")).recorded,
    false,
  );
});

test("concurrent merges transfer guest progression once", async () => {
  const { attempts, guests, adapters } = harness();
  await adapters.players.save(registeredPlayer("player-1", "subject-1"));
  await adapters.players.save(registeredPlayer("player-2", "subject-2"));
  adapters.catalogue.seed(
    {
      id: "pun",
      zone: "funny",
      version: 1,
      publication: "published",
      title: "A Small Pun",
    },
    "suspect-1",
  );
  const guest = await openGuest(guests);
  await solve(attempts, guest.credential, "ranked", "atomic-mystery");
  const raced = await Promise.all([
    guests.merge({
      guestSessionId: guest.session.id,
      playerId: "player-1",
      idempotencyKey: "atomic-merge-1",
    }),
    guests.merge({
      guestSessionId: guest.session.id,
      playerId: "player-2",
      idempotencyKey: "atomic-merge-2",
    }),
  ]);
  assert.equal(raced.filter((result) => result.ok).length, 1);
  const stored = await adapters.guests.findById(guest.session.id);
  const winner = stored?.mergedIntoPlayerId;
  assert.ok(winner === "player-1" || winner === "player-2");
  const winnerView = presentProgression(
    winner ?? "",
    await adapters.progression.find(winner ?? ""),
  );
  assert.equal(winnerView.overall.completedCount, 1);
  assert.equal(winnerView.overall.points, 100);
  assert.equal(
    (await adapters.progression.find(`guest:${guest.session.id}`))?.transferredTo,
    winner,
  );
  const loser = winner === "player-1" ? "player-2" : "player-1";
  assert.equal(presentProgression(loser, await adapters.progression.find(loser)).recorded, false);
  const samePlayer = await Promise.all([
    guests.merge({
      guestSessionId: guest.session.id,
      playerId: winner ?? "player-1",
      idempotencyKey: "atomic-merge-retry-a",
    }),
    guests.merge({
      guestSessionId: guest.session.id,
      playerId: winner ?? "player-1",
      idempotencyKey: "atomic-merge-retry-b",
    }),
  ]);
  assert.equal(
    samePlayer.every((result) => result.ok && result.data.pointsApplied === 0),
    true,
  );
  assert.equal(
    presentProgression(winner ?? "", await adapters.progression.find(winner ?? "")).overall
      .completedCount,
    1,
  );
  const actor: AttemptActor = { kind: "player", playerId: winner ?? "player-1" };
  const started = await attempts.start({
    actor,
    challengeId: "pun",
    mode: "ranked",
    idempotencyKey: "atomic-funny",
    untrusted: { challengeId: "pun", mode: "ranked" },
  });
  assert.equal(started.ok, true);
  if (!started.ok) {
    return;
  }
  await attempts.answer({
    actor,
    sessionId: started.data.session.id,
    idempotencyKey: "atomic-funny-solve",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "atomic-funny-solve" },
  });
  const completed = await attempts.complete({
    actor,
    sessionId: started.data.session.id,
    idempotencyKey: "atomic-funny-complete",
    untrusted: { idempotencyKey: "atomic-funny-complete" },
  });
  assert.equal(completed.ok && completed.data.award?.finalScore, 100);
  const after = presentProgression(winner ?? "", await adapters.progression.find(winner ?? ""));
  assert.equal(after.zones.find((zone) => zone.zone === "mystery")?.completedCount, 1);
  assert.equal(after.zones.find((zone) => zone.zone === "funny")?.completedCount, 1);
  assert.equal(after.overall.completedCount, 2);
  assert.equal(
    (await adapters.ledger.findAward(`guest:${guest.session.id}`, "mango", 1))?.award.finalScore,
    100,
  );
  assert.equal(await adapters.ledger.findAward(winner ?? "", "mango", 1), null);
});

test("the first miss is free and the next miss deducts five bonus points", async () => {
  const free = await finishRanked(["wrong"], 0);
  assert.equal(free.ok && free.data.award?.incorrectDeduction, 0);
  assert.equal(free.ok && free.data.award?.finalScore, 100);
  const extra = await finishRanked(["wrong", "wrong"], 0);
  assert.equal(extra.ok && extra.data.award?.incorrectDeduction, 5);
  assert.equal(extra.ok && extra.data.award?.finalScore, 95);
});

test("two hints are allowed, the third is rejected, and the bonus floor holds", async () => {
  const { attempts, guests } = harness();
  const guest = await openGuest(guests);
  const started = await start(attempts, guest.credential, "ranked", "start-hints");
  const first = await attempts.hint(command(guest.credential, started.id, "hint-1"));
  const second = await attempts.hint(command(guest.credential, started.id, "hint-2"));
  const third = await attempts.hint(command(guest.credential, started.id, "hint-3"));
  assert.equal(first.ok && first.data.session.hintsUsed, 1);
  assert.equal(second.ok && second.data.session.hintsUsed, 2);
  assert.equal(third.ok, false);
  if (!third.ok) {
    assert.equal(third.code, "hint_limit");
  }
  assert.equal(second.ok && second.data.session.hintsUsed, 2);
  for (const [index, key] of ["miss-1", "miss-2", "miss-3"].entries()) {
    const missed = await attempts.answer({
      actor: guestActor(guest.credential),
      sessionId: started.id,
      idempotencyKey: key,
      answerId: "wrong",
      untrusted: { answerId: "wrong", idempotencyKey: key },
    });
    assert.equal(missed.ok && missed.data.session.incorrectCount, index + 1);
  }
  const sameMiss = await attempts.answer({
    actor: guestActor(guest.credential),
    sessionId: started.id,
    idempotencyKey: "miss-3",
    answerId: "wrong",
    untrusted: { answerId: "wrong", idempotencyKey: "miss-3" },
  });
  assert.equal(sameMiss.ok && sameMiss.data.session.incorrectCount, 3);
  await attempts.answer({
    actor: guestActor(guest.credential),
    sessionId: started.id,
    idempotencyKey: "solve-floor",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "solve-floor" },
  });
  const completed = await attempts.complete(
    command(guest.credential, started.id, "complete-floor"),
  );
  assert.equal(completed.ok && completed.data.award?.hintDeduction, 30);
  assert.equal(completed.ok && completed.data.award?.incorrectDeduction, 10);
  assert.equal(completed.ok && completed.data.award?.bonusPoints, 0);
  assert.equal(completed.ok && completed.data.award?.finalScore, 60);
});

test("reveal, replay, and practice award zero", async () => {
  const { attempts, guests, adapters } = harness();
  const guest = await openGuest(guests);
  const revealed = await start(attempts, guest.credential, "ranked", "start-reveal");
  const reveal = await attempts.reveal(command(guest.credential, revealed.id, "reveal-1"));
  assert.equal(reveal.ok && reveal.data.award?.finalScore, 0);
  assert.equal(reveal.ok && reveal.data.award?.reason, "reveal");
  const afterReveal = await attempts.complete(
    command(guest.credential, revealed.id, "complete-reveal"),
  );
  assert.equal(afterReveal.ok, false);
  if (!afterReveal.ok) {
    assert.equal(afterReveal.code, "invalid_transition");
  }
  for (const mode of ["replay", "practice"] as const) {
    const started = await start(attempts, guest.credential, mode, `start-${mode}`);
    await attempts.answer({
      actor: guestActor(guest.credential),
      sessionId: started.id,
      idempotencyKey: `solve-${mode}`,
      answerId: "suspect-1",
      untrusted: { answerId: "suspect-1", idempotencyKey: `solve-${mode}` },
    });
    const completed = await attempts.complete(
      command(guest.credential, started.id, `complete-${mode}`),
    );
    assert.equal(completed.ok && completed.data.award?.finalScore, 0);
    assert.equal(completed.ok && completed.data.award?.reason, mode);
  }
  const progress = await adapters.guests.findById(guest.session.id);
  assert.equal(progress?.progress.seasonPoints, 0);
});

test("a second ranked award for the same challenge is rejected", async () => {
  const { attempts, guests, adapters } = harness();
  const guest = await openGuest(guests);
  await solve(attempts, guest.credential, "ranked", "first");
  const second = await start(attempts, guest.credential, "ranked", "start-second");
  await attempts.answer({
    actor: guestActor(guest.credential),
    sessionId: second.id,
    idempotencyKey: "solve-second",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "solve-second" },
  });
  const duplicate = await attempts.complete(
    command(guest.credential, second.id, "complete-second"),
  );
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) {
    assert.equal(duplicate.code, "duplicate_award");
  }
  const progress = await adapters.guests.findById(guest.session.id);
  assert.equal(progress?.progress.seasonPoints, 100);
});

test("expired sessions, invalid transitions, and other owners are rejected", async () => {
  const { attempts, guests, clock } = harness();
  const guest = await openGuest(guests);
  const other = await openGuest(guests);
  const started = await start(attempts, guest.credential, "ranked", "start-guards");
  const early = await attempts.complete(command(guest.credential, started.id, "complete-early"));
  assert.equal(early.ok, false);
  if (!early.ok) {
    assert.equal(early.code, "invalid_transition");
  }
  const unknown = await attempts.get(guestActor(guest.credential), "attempt-missing");
  assert.equal(unknown.ok, false);
  if (!unknown.ok) {
    assert.equal(unknown.code, "not_found");
  }
  const foreign = await attempts.answer({
    actor: guestActor(other.credential),
    sessionId: started.id,
    idempotencyKey: "foreign-answer",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "foreign-answer" },
  });
  assert.equal(foreign.ok, false);
  if (!foreign.ok) {
    assert.equal(foreign.code, "forbidden");
  }
  clock.advance(GUEST_INACTIVITY_MS);
  const expired = await attempts.answer({
    actor: guestActor(guest.credential),
    sessionId: started.id,
    idempotencyKey: "expired-answer",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "expired-answer" },
  });
  assert.equal(expired.ok, false);
  if (!expired.ok) {
    assert.equal(expired.code, "session_expired");
  }
});

test("a client score, role, or expiry is not authoritative", async () => {
  const { attempts, guests } = harness();
  const guest = await openGuest(guests);
  const started = await start(attempts, guest.credential, "ranked", "start-untrusted");
  const scored = await attempts.answer({
    actor: guestActor(guest.credential),
    sessionId: started.id,
    idempotencyKey: "score-key",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", finalScore: 100 },
  });
  assert.equal(scored.ok, false);
  if (!scored.ok) {
    assert.equal(scored.code, "client_score_rejected");
  }
  const role = await attempts.answer({
    actor: guestActor(guest.credential),
    sessionId: started.id,
    idempotencyKey: "role-key",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", role: "super_admin" },
  });
  assert.equal(role.ok, false);
  if (!role.ok) {
    assert.equal(role.code, "client_identity_rejected");
  }
  const stored = await attempts.get(guestActor(guest.credential), started.id);
  assert.equal(stored.ok && stored.data.session.phase, "in_progress");
});

test("a registered player session keeps scoring-v1 and rejects another player", async () => {
  const { attempts, adapters } = harness();
  await adapters.players.save(registeredPlayer("player-1", "subject-1"));
  await adapters.players.save(registeredPlayer("player-2", "subject-2"));
  const actor: AttemptActor = { kind: "player", playerId: "player-1" };
  const other: AttemptActor = { kind: "player", playerId: "player-2" };
  const started = await attempts.start({
    actor,
    challengeId: "mango",
    mode: "ranked",
    idempotencyKey: "player-start-1",
    untrusted: { challengeId: "mango", mode: "ranked" },
  });
  assert.equal(started.ok && started.data.session.owner.kind, "player");
  if (!started.ok || started.data.session.owner.kind !== "player") {
    return;
  }
  assert.equal(started.data.session.owner.playerId, "player-1");
  const loaded = await attempts.get(actor, started.data.session.id);
  assert.equal(loaded.ok, true);
  const foreign = await attempts.get(other, started.data.session.id);
  assert.equal(foreign.ok, false);
  if (!foreign.ok) {
    assert.equal(foreign.code, "forbidden");
  }
  const hinted = await attempts.hint({
    actor,
    sessionId: started.data.session.id,
    idempotencyKey: "player-hint-1",
    untrusted: { idempotencyKey: "player-hint-1" },
  });
  const second = await attempts.hint({
    actor,
    sessionId: started.data.session.id,
    idempotencyKey: "player-hint-2",
    untrusted: { idempotencyKey: "player-hint-2" },
  });
  const third = await attempts.hint({
    actor,
    sessionId: started.data.session.id,
    idempotencyKey: "player-hint-3",
    untrusted: { idempotencyKey: "player-hint-3" },
  });
  assert.equal(hinted.ok && hinted.data.session.hintsUsed, 1);
  assert.equal(second.ok && second.data.session.hintsUsed, 2);
  assert.equal(third.ok, false);
  if (!third.ok) {
    assert.equal(third.code, "hint_limit");
  }
  const solved = await attempts.answer({
    actor,
    sessionId: started.data.session.id,
    idempotencyKey: "player-solve-1",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "player-solve-1" },
  });
  assert.equal(solved.ok && solved.data.session.phase, "solved");
  const completed = await attempts.complete({
    actor,
    sessionId: started.data.session.id,
    idempotencyKey: "player-complete-1",
    untrusted: { idempotencyKey: "player-complete-1" },
  });
  assert.equal(completed.ok && completed.data.award?.finalScore, 70);
  assert.equal(completed.ok && completed.data.award?.ruleVersion, "scoring-v1");
  const again = await attempts.start({
    actor,
    challengeId: "mango",
    mode: "ranked",
    idempotencyKey: "player-start-2",
    untrusted: { challengeId: "mango", mode: "ranked" },
  });
  assert.equal(again.ok, true);
  if (!again.ok) {
    return;
  }
  await attempts.answer({
    actor,
    sessionId: again.data.session.id,
    idempotencyKey: "player-solve-2",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "player-solve-2" },
  });
  const duplicate = await attempts.complete({
    actor,
    sessionId: again.data.session.id,
    idempotencyKey: "player-complete-2",
    untrusted: { idempotencyKey: "player-complete-2" },
  });
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) {
    assert.equal(duplicate.code, "duplicate_award");
  }
  const award = await adapters.ledger.findAward("player-1", "mango", 1);
  const repeated = await adapters.ledger.findAward("player-1", "mango", 1);
  assert.equal(award?.award.finalScore, 70);
  assert.equal(repeated?.award.finalScore, 70);
});

test("an attempt keeps the published version it started when the live challenge changes", async () => {
  const { attempts, guests, adapters } = harness();
  const guest = await openGuest(guests);
  const supplied = await attempts.start({
    actor: guestActor(guest.credential),
    challengeId: "mango",
    mode: "ranked",
    idempotencyKey: "start-supplied",
    untrusted: {
      challengeId: "mango",
      mode: "ranked",
      challengeVersion: 2,
      seasonId: "season-12",
      assignmentId: "daily-1",
      difficulty: "Beginner",
    },
  });
  assert.equal(supplied.ok, false);
  if (!supplied.ok) {
    assert.equal(supplied.code, "validation_error");
  }
  const dated = await attempts.start({
    actor: guestActor(guest.credential),
    challengeId: "mango",
    mode: "ranked",
    idempotencyKey: "start-dated",
    untrusted: { challengeId: "mango", mode: "ranked", date: "2026-06-02" },
  });
  assert.equal(dated.ok, false);
  if (!dated.ok) {
    assert.equal(dated.code, "client_clock_rejected");
  }
  const started = await attempts.start({
    actor: guestActor(guest.credential),
    challengeId: "mango",
    mode: "ranked",
    idempotencyKey: "start-pinned",
    untrusted: { challengeId: "mango", mode: "ranked" },
  });
  assert.equal(started.ok && started.data.session.challengeVersion, 1);
  if (!started.ok) {
    return;
  }
  adapters.catalogue.seed(
    { id: "mango", zone: "funny", version: 2, publication: "published", title: "Later case" },
    "other-answer",
  );
  const replaced = await attempts.answer({
    actor: guestActor(guest.credential),
    sessionId: started.data.session.id,
    idempotencyKey: "answer-replaced",
    answerId: "other-answer",
    untrusted: { answerId: "other-answer", idempotencyKey: "answer-replaced" },
  });
  assert.equal(replaced.ok && replaced.data.session.phase, "in_progress");
  const solved = await attempts.answer({
    actor: guestActor(guest.credential),
    sessionId: started.data.session.id,
    idempotencyKey: "answer-pinned",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "answer-pinned" },
  });
  assert.equal(solved.ok && solved.data.session.phase, "solved");
  const completed = await attempts.complete(
    command(guest.credential, started.data.session.id, "complete-pinned"),
  );
  assert.equal(completed.ok && completed.data.award?.finalScore, 100);
  assert.equal(completed.ok && completed.data.award?.ruleVersion, "scoring-v1");
  const award = await adapters.ledger.findAward(`guest:${guest.session.id}`, "mango", 1);
  assert.equal(award?.challengeVersion, 1);
  assert.equal(award?.award.finalScore, 100);
  assert.equal(await adapters.ledger.findAward(`guest:${guest.session.id}`, "mango", 2), null);
  const progress = presentProgression(
    `guest:${guest.session.id}`,
    await adapters.progression.find(`guest:${guest.session.id}`),
  );
  assert.equal(progress.zones.find((zone) => zone.zone === "mystery")?.completedCount, 1);
  assert.equal(progress.zones.find((zone) => zone.zone === "funny")?.completedCount, 0);
  assert.equal(progress.mastery, "unconfigured");
});

async function finishRanked(misses: readonly string[], hints: number) {
  const { attempts, guests } = harness();
  const guest = await openGuest(guests);
  const started = await start(attempts, guest.credential, "ranked", "start-score");
  for (let hint = 0; hint < hints; hint += 1) {
    await attempts.hint(command(guest.credential, started.id, `hint-${String(hint)}`));
  }
  for (const [index] of misses.entries()) {
    await attempts.answer({
      actor: guestActor(guest.credential),
      sessionId: started.id,
      idempotencyKey: `miss-${String(index)}`,
      answerId: "wrong",
      untrusted: { answerId: "wrong", idempotencyKey: `miss-${String(index)}` },
    });
  }
  await attempts.answer({
    actor: guestActor(guest.credential),
    sessionId: started.id,
    idempotencyKey: "solve-score",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "solve-score" },
  });
  return attempts.complete(command(guest.credential, started.id, "complete-score"));
}

async function solve(
  attempts: ChallengeAttemptService,
  credential: string,
  mode: "ranked" | "replay" | "practice",
  label: string,
) {
  const started = await start(attempts, credential, mode, `start-${label}`);
  await attempts.answer({
    actor: guestActor(credential),
    sessionId: started.id,
    idempotencyKey: `solve-${label}`,
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: `solve-${label}` },
  });
  const completed = await attempts.complete(command(credential, started.id, `complete-${label}`));
  assert.equal(completed.ok, true);
  return completed;
}

async function start(
  attempts: ChallengeAttemptService,
  credential: string,
  mode: "ranked" | "replay" | "practice",
  key: string,
) {
  const started = await attempts.start({
    actor: guestActor(credential),
    challengeId: "mango",
    mode,
    idempotencyKey: key,
    untrusted: { challengeId: "mango", mode },
  });
  assert.equal(started.ok, true);
  if (!started.ok) {
    throw new Error("session did not start");
  }
  return started.data.session;
}

function command(credential: string, sessionId: string, idempotencyKey: string) {
  return {
    actor: guestActor(credential),
    sessionId,
    idempotencyKey,
    untrusted: { idempotencyKey },
  };
}

function guestActor(credential: string): AttemptActor {
  return { kind: "guest", credential };
}

function registeredPlayer(playerId: string, subject: string): RegisteredPlayer {
  return {
    playerId,
    kind: "registered",
    cognito: { provider: "cognito_user_pool", subject },
    displayName: "Ananya",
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

let guestKey = 0;

async function openGuest(guests: ReturnType<typeof createGuestSessionService>) {
  guestKey += 1;
  const created = await guests.create(`guest-key-${String(guestKey)}`);
  assert.equal(created.ok, true);
  if (!created.ok) {
    throw new Error("guest session was not created");
  }
  return created.data;
}
