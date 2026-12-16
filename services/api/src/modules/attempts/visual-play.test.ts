import assert from "node:assert/strict";
import test from "node:test";
import type { RegisteredPlayer } from "@brainarena/shared-types";
import { createMemoryAdapters } from "../../adapters/memory.js";
import type { Clock, IdSource } from "../clock.js";
import { createContentStudioService } from "../content/content-studio-service.js";
import { createGuestSessionService } from "../identity/guest-session-service.js";
import { MemoryMediaStore } from "../media/memory-media-store.js";
import { presentProgression } from "../progression/progression.js";
import { createChallengeAttemptService, type AttemptActor } from "./challenge-attempt-service.js";

const artifact = {
  mechanic: "visual" as const,
  category: "odd-one-out" as const,
  zone: "mystery" as const,
  title: "The Missing Artifact",
  prompt:
    "A curator has discovered an unusual object in an old explorer's study. Inspect the scene carefully. Which object does not belong?",
  options: [
    { id: "compass", label: "A vintage compass." },
    { id: "map", label: "An old explorer's map." },
    { id: "telescope", label: "A brass telescope." },
    { id: "speaker", label: "A modern wireless Bluetooth speaker." },
  ],
  answerId: "speaker",
  explanation:
    "The compass, map and telescope are traditional exploration tools. The wireless speaker is a modern electronic device and is out of place in the historical study.",
  hints: [
    "Three of these objects helped explorers find their way long before electricity.",
    "Look for the object that needs a battery or a wireless signal.",
  ],
};

const alt = "An old explorer's study holds several objects on a wooden desk.";

test("a visual draft rejects a missing answer, a supplied asset, and an upload from the wrong role", async () => {
  const { studio, media } = harness();
  const author = { subject: "author-1", role: "content_manager" as const };
  const invalid = await studio.create(author, {
    ...artifact,
    answerId: "missing",
    idempotencyKey: "artifact-invalid",
  });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert.equal(invalid.code, "validation_error");
  }
  const supplied = await studio.create(author, {
    ...artifact,
    asset: {
      id: "asset-supplied",
      alt,
      sourceContentType: "image/png",
      width: 1600,
      height: 900,
      uploadKey: "uploads/content-1/asset-supplied/source",
    },
    idempotencyKey: "artifact-supplied",
  });
  assert.equal(supplied.ok, false);
  if (!supplied.ok) {
    assert.equal(supplied.code, "validation_error");
  }
  const created = await studio.create(author, { ...artifact, idempotencyKey: "artifact-draft" });
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  const id = created.data.version.id;
  const reviewer = await studio.receiveAsset({ subject: "review-1", role: "reviewer" }, id, {
    contentType: "image/png",
    sizeBytes: 1600,
  });
  assert.equal(reviewer.ok, false);
  if (!reviewer.ok) {
    assert.equal(reviewer.code, "forbidden");
  }
  const otherAuthor = await studio.receiveAsset(
    { subject: "author-2", role: "content_manager" },
    id,
    { contentType: "image/png", sizeBytes: 1600 },
  );
  assert.equal(otherAuthor.ok, false);
  if (!otherAuthor.ok) {
    assert.equal(otherAuthor.code, "forbidden");
  }
  const text = await upload(studio, media, id, Buffer.from("not an image"), "image/png", alt, 1);
  assert.equal(text.ok, false);
  const portrait = await upload(studio, media, id, landscapePng(540, 960), "image/png", alt, 1);
  assert.equal(portrait.ok, false);
  const revealing = await upload(
    studio,
    media,
    id,
    landscapePng(1600, 900),
    "image/png",
    "A modern wireless Bluetooth speaker.",
    1,
  );
  assert.equal(revealing.ok, false);
  const submitted = await studio.submit(author, id, { revision: 1 });
  assert.equal(submitted.ok, false);
});

test("a published visual scene hides the answer and scores guests and players once", async () => {
  const { adapters, guests, attempts, studio, media } = harness();
  const id = await publishArtifact(studio, media);
  const live = await adapters.catalogue.findPublished(id);
  const published = JSON.stringify(live);
  assert.equal(live?.visual?.alt, alt);
  assert.equal(live?.visual?.phoneUrl.startsWith("https://"), true);
  assert.equal(live?.visual?.phoneUrl.includes("/published/"), true);
  assert.equal(live?.visual?.desktopUrl.includes("/published/"), true);
  assert.equal(published.includes("answerId"), false);
  assert.equal(published.includes("uploadKey"), false);
  assert.equal(published.includes("phoneKey"), false);
  assert.equal(published.includes("desktopKey"), false);
  assert.equal(published.includes("sourceContentType"), false);
  assert.equal(published.includes(artifact.explanation), false);
  const firstHint = artifact.hints[0];
  assert.equal(typeof firstHint, "string");
  assert.equal(published.includes(firstHint ?? ""), false);
  assert.equal(live?.visual?.phoneUrl.toLocaleLowerCase().includes("speaker"), false);

  const guest = await openGuest(guests);
  const actor: AttemptActor = { kind: "guest", credential: guest.credential };
  const started = await attempts.start({
    actor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "artifact-start",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(started.ok, true);
  if (!started.ok) {
    return;
  }
  const sessionId = started.data.session.id;
  const unknown = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "artifact-unknown",
    answerId: "not-an-option",
    untrusted: { answerId: "not-an-option", idempotencyKey: "artifact-unknown" },
  });
  assert.equal(unknown.ok, false);
  if (!unknown.ok) {
    assert.equal(unknown.code, "validation_error");
  }
  const afterUnknown = await attempts.get(actor, sessionId);
  assert.equal(afterUnknown.ok && afterUnknown.data.session.incorrectCount, 0);
  const solved = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "artifact-correct",
    answerId: "speaker",
    untrusted: { answerId: "speaker", idempotencyKey: "artifact-correct", finalScore: 100 },
  });
  assert.equal(solved.ok, false);
  if (!solved.ok) {
    assert.equal(solved.code, "client_score_rejected");
  }
  const accepted = await attempts.answer({
    actor,
    sessionId,
    idempotencyKey: "artifact-accepted",
    answerId: "speaker",
    untrusted: { answerId: "speaker", idempotencyKey: "artifact-accepted" },
  });
  assert.equal(accepted.ok && accepted.data.session.phase, "solved");
  const finished = await attempts.complete({
    actor,
    sessionId,
    idempotencyKey: "artifact-complete",
    untrusted: { idempotencyKey: "artifact-complete" },
  });
  assert.equal(finished.ok && finished.data.award?.finalScore, 100);
  assert.equal(finished.ok && finished.data.explanation, artifact.explanation);
  const progress = await guests.progress(guest.credential);
  assert.equal(progress.ok && progress.data.progress.seasonPoints, 100);
  const refreshed = await guests.progress(guest.credential);
  assert.equal(refreshed.ok && refreshed.data.progress.seasonPoints, 100);
  assert.equal(refreshed.ok && refreshed.data.progress.completedChallengeIds.includes(id), true);

  const replay = await attempts.start({
    actor,
    challengeId: id,
    mode: "replay",
    idempotencyKey: "artifact-replay-start",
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
        idempotencyKey: "artifact-replay-answer",
        answerId: "speaker",
        untrusted: { answerId: "speaker", idempotencyKey: "artifact-replay-answer" },
      })
    ).ok,
    true,
  );
  const replayed = await attempts.complete({
    actor,
    sessionId: replay.data.session.id,
    idempotencyKey: "artifact-replay-complete",
    untrusted: { idempotencyKey: "artifact-replay-complete" },
  });
  assert.equal(replayed.ok && replayed.data.award?.finalScore, 0);
  assert.equal(replayed.ok && replayed.data.award?.reason, "replay");
  const afterReplay = await guests.progress(guest.credential);
  assert.equal(afterReplay.ok && afterReplay.data.progress.seasonPoints, 100);

  const again = await attempts.start({
    actor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "artifact-again-start",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(again.ok, true);
  if (!again.ok) {
    return;
  }
  assert.equal(
    (
      await attempts.answer({
        actor,
        sessionId: again.data.session.id,
        idempotencyKey: "artifact-again-answer",
        answerId: "speaker",
        untrusted: { answerId: "speaker", idempotencyKey: "artifact-again-answer" },
      })
    ).ok,
    true,
  );
  const duplicate = await attempts.complete({
    actor,
    sessionId: again.data.session.id,
    idempotencyKey: "artifact-again-complete",
    untrusted: { idempotencyKey: "artifact-again-complete" },
  });
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) {
    assert.equal(duplicate.code, "duplicate_award");
  }

  const practiceGuest = await openGuest(guests);
  const practiceActor: AttemptActor = { kind: "guest", credential: practiceGuest.credential };
  const practice = await attempts.start({
    actor: practiceActor,
    challengeId: id,
    mode: "practice",
    idempotencyKey: "artifact-practice-start",
    untrusted: { challengeId: id, mode: "practice" },
  });
  assert.equal(practice.ok, true);
  if (!practice.ok) {
    return;
  }
  assert.equal(
    (
      await attempts.answer({
        actor: practiceActor,
        sessionId: practice.data.session.id,
        idempotencyKey: "artifact-practice-answer",
        answerId: "speaker",
        untrusted: { answerId: "speaker", idempotencyKey: "artifact-practice-answer" },
      })
    ).ok,
    true,
  );
  const practiced = await attempts.complete({
    actor: practiceActor,
    sessionId: practice.data.session.id,
    idempotencyKey: "artifact-practice-complete",
    untrusted: { idempotencyKey: "artifact-practice-complete" },
  });
  assert.equal(practiced.ok && practiced.data.award?.finalScore, 0);
  const practiceProgress = await guests.progress(practiceGuest.credential);
  assert.equal(practiceProgress.ok && practiceProgress.data.progress.seasonPoints, 0);

  const hintGuest = await openGuest(guests);
  const hintActor: AttemptActor = { kind: "guest", credential: hintGuest.credential };
  const hintStart = await attempts.start({
    actor: hintActor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "artifact-hint-start",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(hintStart.ok, true);
  if (!hintStart.ok) {
    return;
  }
  const wrong = await attempts.answer({
    actor: hintActor,
    sessionId: hintStart.data.session.id,
    idempotencyKey: "artifact-wrong",
    answerId: "compass",
    untrusted: { answerId: "compass", idempotencyKey: "artifact-wrong" },
  });
  assert.equal(wrong.ok && wrong.data.session.phase, "in_progress");
  assert.equal(wrong.ok && wrong.data.session.incorrectCount, 1);
  const hinted = await attempts.hint({
    actor: hintActor,
    sessionId: hintStart.data.session.id,
    idempotencyKey: "artifact-hint",
    untrusted: { idempotencyKey: "artifact-hint" },
  });
  assert.equal(hinted.ok && hinted.data.hintText, artifact.hints[0]);
  const revealed = await attempts.reveal({
    actor: hintActor,
    sessionId: hintStart.data.session.id,
    idempotencyKey: "artifact-reveal",
    untrusted: { idempotencyKey: "artifact-reveal" },
  });
  assert.equal(revealed.ok && revealed.data.award?.finalScore, 0);
  assert.equal(revealed.ok && revealed.data.explanation, artifact.explanation);

  await adapters.players.save(player("player-1"));
  const playerActor: AttemptActor = { kind: "player", playerId: "player-1" };
  const playerStart = await attempts.start({
    actor: playerActor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "artifact-player-start",
    untrusted: { challengeId: id, mode: "ranked" },
  });
  assert.equal(playerStart.ok, true);
  if (!playerStart.ok) {
    return;
  }
  assert.equal(
    (
      await attempts.answer({
        actor: playerActor,
        sessionId: playerStart.data.session.id,
        idempotencyKey: "artifact-player-answer",
        answerId: "speaker",
        untrusted: { answerId: "speaker", idempotencyKey: "artifact-player-answer" },
      })
    ).ok,
    true,
  );
  const playerAward = await attempts.complete({
    actor: playerActor,
    sessionId: playerStart.data.session.id,
    idempotencyKey: "artifact-player-complete",
    untrusted: { idempotencyKey: "artifact-player-complete" },
  });
  assert.equal(playerAward.ok && playerAward.data.award?.finalScore, 100);
  const playerAgain = await attempts.start({
    actor: playerActor,
    challengeId: id,
    mode: "ranked",
    idempotencyKey: "artifact-player-again",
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
        idempotencyKey: "artifact-player-again-answer",
        answerId: "speaker",
        untrusted: { answerId: "speaker", idempotencyKey: "artifact-player-again-answer" },
      })
    ).ok,
    true,
  );
  const playerDuplicate = await attempts.complete({
    actor: playerActor,
    sessionId: playerAgain.data.session.id,
    idempotencyKey: "artifact-player-again-complete",
    untrusted: { idempotencyKey: "artifact-player-again-complete" },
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

function harness() {
  const adapters = createMemoryAdapters();
  const media = new MemoryMediaStore();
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
    media,
  });
  return { adapters, guests, attempts, studio, media };
}

async function publishArtifact(
  studio: ReturnType<typeof createContentStudioService>,
  media: MemoryMediaStore,
): Promise<string> {
  const author = { subject: "author-1", role: "content_manager" as const };
  const created = await studio.create(author, { ...artifact, idempotencyKey: "artifact-create" });
  assert.equal(created.ok, true);
  if (!created.ok) {
    throw new Error("draft was not created");
  }
  const id = created.data.version.id;
  const stored = await upload(studio, media, id, landscapePng(1600, 900), "image/png", alt, 1);
  assert.equal(stored.ok, true);
  assert.equal((await studio.submit(author, id, { revision: 2 })).ok, true);
  assert.equal(
    (
      await studio.approve({ subject: "review-1", role: "reviewer" }, id, {
        revision: 3,
        reason: "The scene is ready.",
      })
    ).ok,
    true,
  );
  assert.equal(
    (
      await studio.publish({ subject: "super-1", role: "super_admin" }, id, {
        revision: 4,
        idempotencyKey: "artifact-publish",
      })
    ).ok,
    true,
  );
  return id;
}

async function upload(
  studio: ReturnType<typeof createContentStudioService>,
  media: MemoryMediaStore,
  id: string,
  bytes: Buffer,
  contentType: "image/png",
  text: string,
  revision: number,
) {
  const prepared = await studio.receiveAsset({ subject: "author-1", role: "content_manager" }, id, {
    contentType,
    sizeBytes: bytes.length,
  });
  if (!prepared.ok) {
    return prepared;
  }
  const assetId = preparedAssetId(prepared.data);
  const uploadKey = `uploads/${id}/${assetId}/source`;
  media.put(uploadKey, bytes, contentType);
  return studio.receiveAsset({ subject: "author-1", role: "content_manager" }, id, {
    assetId,
    alt: text,
    revision,
  });
}

function preparedAssetId(value: unknown): string {
  if (
    typeof value === "object" &&
    value !== null &&
    "assetId" in value &&
    typeof value.assetId === "string"
  ) {
    return value.assetId;
  }
  throw new Error("upload was not prepared");
}

function landscapePng(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

let guestKey = 0;

async function openGuest(guests: ReturnType<typeof createGuestSessionService>) {
  guestKey += 1;
  const created = await guests.create(`artifact-guest-${String(guestKey)}`);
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
