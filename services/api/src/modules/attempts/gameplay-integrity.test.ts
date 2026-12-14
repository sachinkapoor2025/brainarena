import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import type {
  RegisteredPlayer,
  StoredAward,
  StoredChallengeSession,
} from "@brainarena/shared-types";
import { createMemoryDynamoPort } from "../../adapters/dynamodb/memory-port.js";
import { createDynamoAdapters } from "../../adapters/dynamodb/repositories.js";
import { createMemoryAdapters } from "../../adapters/memory.js";
import { createApplication } from "../../app.js";
import { startServer } from "../../server.js";
import { GUEST_INACTIVITY_MS } from "../identity/session-policy.js";
import { createContentStudioService } from "../content/content-studio-service.js";
import { createGuestSessionService } from "../identity/guest-session-service.js";
import { presentProgression } from "../progression/progression.js";
import { PersistenceConflictError } from "../persistence-error.js";
import { createPlayerCatalogueService } from "../catalogue/player-catalogue-service.js";
import {
  createChallengeAttemptService,
  type AttemptActor,
  type ChallengeAttemptService,
} from "./challenge-attempt-service.js";

test("unpublished ids, repeated reveal, expiry, and a reused key do not award", async () => {
  const { adapters, attempts, guests, clock, studio } = harness();
  const manager = { subject: "author-1", role: "content_manager" as const };
  const reviewer = { subject: "review-1", role: "reviewer" as const };
  const draft = await studio.create(manager, {
    zone: "puzzle",
    title: "Hidden draft",
    answerId: "private-draft",
    idempotencyKey: "integrity-draft",
  });
  assert.equal(draft.ok, true);
  if (!draft.ok) {
    return;
  }
  const submitted = await studio.create(manager, {
    zone: "mystery",
    title: "Rejected case",
    answerId: "private-rejected",
    idempotencyKey: "integrity-rejected",
  });
  assert.equal(submitted.ok, true);
  if (!submitted.ok) {
    return;
  }
  assert.equal((await studio.submit(manager, submitted.data.version.id, { revision: 1 })).ok, true);
  assert.equal(
    (
      await studio.reject(reviewer, submitted.data.version.id, {
        revision: 2,
        reason: "The contradiction is missing.",
      })
    ).ok,
    true,
  );
  const guest = await openGuest(guests);
  const actor = guestActor(guest.credential);
  const before = (await auditRecords(adapters)).length;
  for (const challengeId of [
    draft.data.version.id,
    submitted.data.version.id,
    "the-missing-mango-cake",
  ]) {
    const started = await attempts.start({
      actor,
      challengeId,
      mode: "ranked",
      idempotencyKey: `start-${challengeId}`,
      untrusted: { challengeId, mode: "ranked" },
    });
    assert.equal(started.ok, false);
    if (!started.ok) {
      assert.equal(started.code, "not_found");
    }
    assert.equal(JSON.stringify(started).includes("private-"), false);
  }
  assert.equal((await auditRecords(adapters)).length, before);
  const catalogue = createPlayerCatalogueService({
    content: adapters.content,
    catalogue: adapters.catalogue,
  });
  const listed = await catalogue.list({}, {});
  assert.equal(listed.ok && listed.data.items.length, 0);
  assert.equal(listed.ok && listed.data.continuation, "end");
  assert.equal(listed.ok && JSON.stringify(listed.data).includes("private-draft"), false);
  assert.equal(listed.ok && JSON.stringify(listed.data).includes("private-rejected"), false);
  assert.equal(listed.ok && JSON.stringify(listed.data).includes("answerId"), false);

  const revealed = await startPublished(attempts, guest.credential, "ranked", "start-reveal");
  const reveal = await attempts.reveal(command(guest.credential, revealed.id, "reveal-once"));
  assert.equal(reveal.ok && reveal.data.session.phase, "revealed");
  assert.equal(reveal.ok && reveal.data.award?.finalScore, 0);
  assert.equal(reveal.ok && JSON.stringify(reveal.data).includes("answerId"), false);
  const again = await attempts.reveal(command(guest.credential, revealed.id, "reveal-twice"));
  assert.equal(again.ok, false);
  if (!again.ok) {
    assert.equal(again.code, "invalid_transition");
  }
  assert.equal(await adapters.ledger.findAward(`guest:${guest.session.id}`, "mango", 1), null);
  assert.equal(await adapters.progression.find(`guest:${guest.session.id}`), null);

  const other = await openGuest(guests);
  const foreign = await attempts.complete(
    command(other.credential, revealed.id, "foreign-complete"),
  );
  assert.equal(foreign.ok, false);
  if (!foreign.ok) {
    assert.equal(foreign.code, "forbidden");
  }

  const scored = await startPublished(attempts, guest.credential, "ranked", "start-score-reject");
  const audits = (await auditRecords(adapters)).length;
  const rejectedScore = await attempts.complete({
    actor,
    sessionId: scored.id,
    idempotencyKey: "complete-score",
    untrusted: { idempotencyKey: "complete-score", finalScore: 100 },
  });
  assert.equal(rejectedScore.ok, false);
  if (!rejectedScore.ok) {
    assert.equal(rejectedScore.code, "client_score_rejected");
  }
  assert.equal((await auditRecords(adapters)).length, audits);
  assert.equal((await adapters.sessions.findById(scored.id))?.phase, "in_progress");

  const missed = await attempts.answer({
    actor,
    sessionId: scored.id,
    idempotencyKey: "miss-reused",
    answerId: "wrong",
    untrusted: { answerId: "wrong", idempotencyKey: "miss-reused" },
  });
  assert.equal(missed.ok && missed.data.session.incorrectCount, 1);
  const reused = await attempts.answer({
    actor,
    sessionId: scored.id,
    idempotencyKey: "miss-reused",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "miss-reused" },
  });
  assert.equal(reused.ok, false);
  if (!reused.ok) {
    assert.equal(reused.code, "conflict");
  }
  assert.equal((await adapters.sessions.findById(scored.id))?.incorrectCount, 1);
  assert.equal((await adapters.sessions.findById(scored.id))?.phase, "in_progress");

  const solved = await attempts.answer({
    actor,
    sessionId: scored.id,
    idempotencyKey: "solve-then-expire",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "solve-then-expire" },
  });
  assert.equal(solved.ok && solved.data.session.phase, "solved");
  clock.advance(GUEST_INACTIVITY_MS);
  const expired = await attempts.complete(command(guest.credential, scored.id, "complete-expired"));
  assert.equal(expired.ok, false);
  if (!expired.ok) {
    assert.equal(expired.code, "session_expired");
  }
  assert.equal((await adapters.sessions.findById(scored.id))?.phase, "solved");
  assert.equal(await adapters.ledger.findAward(`guest:${guest.session.id}`, "mango", 1), null);
  assert.equal(await adapters.progression.find(`guest:${guest.session.id}`), null);
});

test("a pinned version survives publication and a later award stays on the player", async () => {
  const { adapters, attempts, guests, studio } = harness();
  const manager = { subject: "author-1", role: "content_manager" as const };
  const reviewer = { subject: "review-1", role: "reviewer" as const };
  const chief = { subject: "super-1", role: "super_admin" as const };
  await adapters.players.save(registeredPlayer("player-1", "subject-1"));
  await adapters.players.save(registeredPlayer("player-2", "subject-2"));
  const created = await studio.create(manager, {
    zone: "mystery",
    title: "Pinned case",
    answerId: "answer-v1",
    idempotencyKey: "pin-create",
  });
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  const id = created.data.version.id;
  assert.equal((await studio.submit(manager, id, { revision: 1 })).ok, true);
  assert.equal((await studio.approve(reviewer, id, { revision: 2, reason: "Clear." })).ok, true);
  const published = await studio.publish(chief, id, {
    revision: 3,
    idempotencyKey: "pin-publish",
  });
  assert.equal(published.ok && published.data.version.version, 1);
  if (!published.ok) {
    return;
  }
  const guest = await openGuest(guests);
  const actor = guestActor(guest.credential);
  const started = await attempts.start({
    actor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "pin-start",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(started.ok && started.data.session.challengeVersion, 1);
  if (!started.ok) {
    return;
  }
  const opened = await studio.openVersion(manager, id, {
    zone: "funny",
    title: "Pinned case revised",
    answerId: "answer-v2",
    revision: published.data.revision,
    idempotencyKey: "pin-version",
  });
  assert.equal(opened.ok && opened.data.version.version, 2);
  if (!opened.ok) {
    return;
  }
  assert.equal((await studio.submit(manager, id, { revision: opened.data.revision })).ok, true);
  const approved = await studio.approve(reviewer, id, {
    revision: opened.data.revision + 1,
    reason: "Ready.",
  });
  assert.equal(approved.ok, true);
  if (!approved.ok) {
    return;
  }
  const next = await studio.publish(chief, id, {
    revision: approved.data.revision,
    idempotencyKey: "pin-publish-2",
  });
  assert.equal(next.ok, true);
  assert.equal((await adapters.catalogue.findPublished(id))?.version, 2);
  assert.equal((await adapters.catalogue.findPublished(id))?.zone, "funny");
  const wrong = await attempts.answer({
    actor,
    sessionId: started.data.session.id,
    idempotencyKey: "pin-wrong-version",
    answerId: "answer-v2",
    untrusted: { answerId: "answer-v2", idempotencyKey: "pin-wrong-version" },
  });
  assert.equal(wrong.ok && wrong.data.session.phase, "in_progress");
  assert.equal(wrong.ok && wrong.data.session.challengeVersion, 1);
  const solved = await attempts.answer({
    actor,
    sessionId: started.data.session.id,
    idempotencyKey: "pin-solve",
    answerId: "answer-v1",
    untrusted: { answerId: "answer-v1", idempotencyKey: "pin-solve" },
  });
  assert.equal(solved.ok && solved.data.session.phase, "solved");
  const completed = await attempts.complete(
    command(guest.credential, started.data.session.id, "pin-complete"),
  );
  assert.equal(completed.ok && completed.data.award?.finalScore, 100);
  assert.equal(JSON.stringify(completed).includes("answer-v1"), false);
  const guestOwner = `guest:${guest.session.id}`;
  assert.equal((await adapters.ledger.findAward(guestOwner, id, 1))?.award.finalScore, 100);
  assert.equal(await adapters.ledger.findAward(guestOwner, id, 2), null);
  const guestProgress = presentProgression(guestOwner, await adapters.progression.find(guestOwner));
  assert.equal(guestProgress.zones.find((zone) => zone.zone === "mystery")?.completedCount, 1);
  assert.equal(guestProgress.zones.find((zone) => zone.zone === "funny")?.completedCount, 0);
  assert.equal(guestProgress.overall.completedCount, 1);
  assert.equal(guestProgress.overall.points, 100);
  assert.equal(guestProgress.mastery, "unconfigured");

  const merged = await guests.merge({
    guestSessionId: guest.session.id,
    playerId: "player-1",
    idempotencyKey: "pin-merge",
  });
  assert.equal(merged.ok && merged.data.pointsApplied, 100);
  const playerBefore = presentProgression("player-1", await adapters.progression.find("player-1"));
  assert.equal(playerBefore.zones.find((zone) => zone.zone === "mystery")?.points, 100);
  assert.equal(playerBefore.zones.find((zone) => zone.zone === "funny")?.completedCount, 0);
  assert.equal((await adapters.progression.find(guestOwner))?.transferredTo, "player-1");
  assert.equal(await adapters.ledger.findAward("player-1", id, 1), null);

  const player: AttemptActor = { kind: "player", playerId: "player-1" };
  const second = await attempts.start({
    actor: player,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "pin-player-start",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(second.ok && second.data.session.challengeVersion, 2);
  if (!second.ok) {
    return;
  }
  const oldAnswer = await attempts.answer({
    actor: player,
    sessionId: second.data.session.id,
    idempotencyKey: "pin-player-old",
    answerId: "answer-v1",
    untrusted: { answerId: "answer-v1", idempotencyKey: "pin-player-old" },
  });
  assert.equal(oldAnswer.ok && oldAnswer.data.session.phase, "in_progress");
  const currentAnswer = await attempts.answer({
    actor: player,
    sessionId: second.data.session.id,
    idempotencyKey: "pin-player-new",
    answerId: "answer-v2",
    untrusted: { answerId: "answer-v2", idempotencyKey: "pin-player-new" },
  });
  assert.equal(currentAnswer.ok && currentAnswer.data.session.phase, "solved");
  const playerDone = await attempts.complete({
    actor: player,
    sessionId: second.data.session.id,
    idempotencyKey: "pin-player-complete",
    untrusted: { idempotencyKey: "pin-player-complete" },
  });
  assert.equal(playerDone.ok && playerDone.data.award?.finalScore, 100);
  const playerAfter = presentProgression("player-1", await adapters.progression.find("player-1"));
  assert.equal(playerAfter.zones.find((zone) => zone.zone === "mystery")?.completedCount, 1);
  assert.equal(playerAfter.zones.find((zone) => zone.zone === "funny")?.completedCount, 1);
  assert.equal(playerAfter.overall.completedCount, 2);
  assert.equal(playerAfter.overall.points, 200);
  assert.equal(playerAfter.mastery, "unconfigured");
  const guestAfter = presentProgression(guestOwner, await adapters.progression.find(guestOwner));
  assert.equal(guestAfter.overall.completedCount, 1);
  assert.equal(guestAfter.overall.points, 100);
  assert.equal((await adapters.ledger.findAward("player-1", id, 2))?.award.finalScore, 100);
  assert.equal(await adapters.ledger.findAward("player-1", id, 1), null);
  const retry = await guests.merge({
    guestSessionId: guest.session.id,
    playerId: "player-1",
    idempotencyKey: "pin-merge-retry",
  });
  assert.equal(retry.ok && retry.data.pointsApplied, 0);
  assert.equal(
    presentProgression("player-1", await adapters.progression.find("player-1")).overall.points,
    200,
  );
  const other = await guests.merge({
    guestSessionId: guest.session.id,
    playerId: "player-2",
    idempotencyKey: "pin-merge-other",
  });
  assert.equal(other.ok, false);
  assert.equal(
    presentProgression("player-2", await adapters.progression.find("player-2")).recorded,
    false,
  );
});

test("a failed award transaction does not complete the session or the progression", async () => {
  const port = createMemoryDynamoPort();
  const adapters = createDynamoAdapters({
    port,
    tableName: "brainarena-test-app",
    suffix: () => "integrity",
  });
  const owner = "player-1";
  const existing = rankedAward(owner, 60);
  await adapters.ledger.saveAward(existing);
  const session: StoredChallengeSession = {
    id: "attempt-open",
    owner: { kind: "player", playerId: owner },
    challengeId: "case-1",
    challengeVersion: 1,
    phase: "in_progress",
    mode: "ranked",
    hintsUsed: 0,
    incorrectCount: 0,
    submissionLocked: false,
  };
  await adapters.sessions.save(session);
  await assert.rejects(
    () =>
      adapters.sessions.commitOutcome({
        session: { ...session, phase: "completed", submissionLocked: true },
        award: rankedAward(owner, 100),
        idempotency: {
          key: "failed-award",
          operation: "completion",
          requestHash: "hash-failed-award",
          responseRef: session.id,
        },
        audit: {
          action: "ranked_award",
          actorId: owner,
          at: "2026-06-01T00:00:00.000Z",
          clockSource: "server",
        },
        progressionZone: "mystery",
      }),
    (error: unknown) =>
      error instanceof PersistenceConflictError && error.persistenceCode === "duplicate_award",
  );
  assert.equal((await adapters.sessions.findById(session.id))?.phase, "in_progress");
  assert.equal((await adapters.ledger.findAward(owner, "case-1", 1))?.award.finalScore, 60);
  assert.equal(await adapters.progression.find(owner), null);
  assert.equal(await adapters.idempotency.find("failed-award"), null);
  assert.equal(
    port.inspect().some((item) => {
      const doc = item.doc;
      return (
        item.entity === "audit" &&
        doc !== null &&
        typeof doc === "object" &&
        "action" in doc &&
        doc.action === "ranked_award"
      );
    }),
    false,
  );
});

test("public attempt routes reject a preview, a forged score, and another guest", async () => {
  const adapters = createMemoryAdapters();
  adapters.catalogue.seed(
    {
      id: "mango",
      zone: "mystery",
      version: 1,
      publication: "published",
      title: "The Missing Mango Cake",
    },
    "suspect-1",
  );
  let current = Date.parse("2026-06-01T00:00:00.000Z");
  const server = startServer(
    0,
    "127.0.0.1",
    createApplication({
      adapters,
      clock: { nowIso: () => new Date(current).toISOString() },
      ids: sequenceIds(),
    }),
  );
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const first = await post(base, "/guest-sessions", "http-guest-1", {});
    const second = await post(base, "/guest-sessions", "http-guest-2", {});
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    const guest = (await first.json()) as { data: { credential: string } };
    const other = (await second.json()) as { data: { credential: string } };
    const preview = await post(
      base,
      "/challenge-sessions",
      "http-preview",
      { challengeId: "the-missing-mango-cake", mode: "ranked" },
      guest.data.credential,
    );
    assert.equal(preview.status, 404);
    assert.equal((await preview.json()) !== null, true);
    const started = await post(
      base,
      "/challenge-sessions",
      "http-start",
      { challengeId: "mango", mode: "ranked" },
      guest.data.credential,
    );
    assert.equal(started.status, 201);
    const body = (await started.json()) as { data: { session: { id: string } } };
    assert.equal(JSON.stringify(body).includes("suspect-1"), false);
    assert.equal(JSON.stringify(body).includes("answerId"), false);
    const forged = await post(
      base,
      `/challenge-sessions/${body.data.session.id}/complete`,
      "http-forged",
      { idempotencyKey: "http-forged", finalScore: 100 },
      guest.data.credential,
    );
    assert.equal(forged.status, 400);
    const forgedBody = (await forged.json()) as { error: { code: string } };
    assert.equal(forgedBody.error.code, "client_score_rejected");
    const stolen = await post(
      base,
      `/challenge-sessions/${body.data.session.id}/reveal`,
      "http-stolen",
      { idempotencyKey: "http-stolen" },
      other.data.credential,
    );
    assert.equal(stolen.status, 403);
    const revealed = await post(
      base,
      `/challenge-sessions/${body.data.session.id}/reveal`,
      "http-reveal",
      { idempotencyKey: "http-reveal" },
      guest.data.credential,
    );
    assert.equal(revealed.status, 200);
    const revealedBody = (await revealed.json()) as {
      data: { session: { phase: string }; award: { finalScore: number } };
    };
    assert.equal(revealedBody.data.session.phase, "revealed");
    assert.equal(revealedBody.data.award.finalScore, 0);
    assert.equal(JSON.stringify(revealedBody).includes("suspect-1"), false);
    const afterReveal = await post(
      base,
      `/challenge-sessions/${body.data.session.id}/complete`,
      "http-after-reveal",
      { idempotencyKey: "http-after-reveal" },
      guest.data.credential,
    );
    assert.equal(afterReveal.status, 409);
    const ledger = await fetch(`${base}/admin/games/ledger`, { method: "POST" });
    assert.equal(ledger.status, 404);
    assert.equal(await adapters.ledger.findAward("unused", "mango", 1), null);
    current += GUEST_INACTIVITY_MS;
  } finally {
    await close(server);
  }
});

function harness() {
  const adapters = createMemoryAdapters();
  adapters.catalogue.seed(
    {
      id: "mango",
      zone: "mystery",
      version: 1,
      publication: "published",
      title: "The Missing Mango Cake",
    },
    "suspect-1",
  );
  let current = Date.parse("2026-06-01T00:00:00.000Z");
  const clock = {
    nowIso: () => new Date(current).toISOString(),
    advance(ms: number) {
      current += ms;
    },
  };
  const ids = sequenceIds();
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
  return { adapters, clock, guests, attempts, studio };
}

function sequenceIds() {
  let sequence = 0;
  return {
    next(prefix: string) {
      sequence += 1;
      return `${prefix}-${String(sequence)}`;
    },
  };
}

function guestActor(credential: string): AttemptActor {
  return { kind: "guest", credential };
}

function command(credential: string, sessionId: string, idempotencyKey: string) {
  return {
    actor: guestActor(credential),
    sessionId,
    idempotencyKey,
    untrusted: { idempotencyKey },
  };
}

async function startPublished(
  attempts: ChallengeAttemptService,
  credential: string,
  mode: "ranked",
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

let guestKey = 0;

async function openGuest(guests: ReturnType<typeof createGuestSessionService>) {
  guestKey += 1;
  const created = await guests.create(`integrity-guest-${String(guestKey)}`);
  assert.equal(created.ok, true);
  if (!created.ok) {
    throw new Error("guest session was not created");
  }
  return created.data;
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

async function auditRecords(adapters: { audit: object }): Promise<readonly { action: string }[]> {
  const listed = adapters.audit as { list?: () => Promise<readonly { action: string }[]> };
  if (listed.list === undefined) {
    return [];
  }
  return listed.list();
}

function rankedAward(playerId: string, finalScore: number): StoredAward {
  return {
    playerId,
    challengeId: "case-1",
    challengeVersion: 1,
    award: {
      ruleVersion: "scoring-v1",
      basePoints: 60,
      bonusPoints: finalScore - 60,
      hintDeduction: 0,
      incorrectDeduction: 0,
      finalScore,
      eligible: true,
      reason: "ranked_solve",
    },
  };
}

function post(base: string, path: string, key: string, body: unknown, guest?: string) {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": key,
      ...(guest === undefined ? {} : { authorization: `Guest ${guest}` }),
    },
    body: JSON.stringify(body),
  });
}

function close(server: { close: (callback: (error?: Error) => void) => void }): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error !== undefined) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}
