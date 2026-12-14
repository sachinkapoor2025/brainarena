import assert from "node:assert/strict";
import test from "node:test";
import type {
  AccountState,
  AuditRecord,
  GuestSession,
  IdempotencyRecord,
  PlayerReport,
  RegisteredPlayer,
  StoredAppeal,
  StoredAward,
  StoredChallengeSession,
} from "@brainarena/shared-types";
import { hashSecret } from "../../modules/clock.js";
import { createGuestSessionService } from "../../modules/identity/guest-session-service.js";
import { guestSessionExpired } from "../../modules/identity/session-policy.js";
import { createPlayerIdentityService } from "../../modules/identity/player-identity-service.js";
import {
  PersistenceConflictError,
  PersistenceUnavailableError,
} from "../../modules/persistence-error.js";
import { createPlayerAccountService } from "../../modules/players/player-account-service.js";
import { and, compileCondition, eq, evaluateCondition, none, notExists, or } from "./conditions.js";
import { readDynamoConfig, readPersistenceMode } from "./config.js";
import { toAnswerItem, toChallengeItem, toIdempotencyItem, toRankingItem } from "./items.js";
import { playerKey, subjectKey } from "./keys.js";
import { createMemoryDynamoPort } from "./memory-port.js";
import { createDynamoAdapters } from "./repositories.js";
import { mapSdkError } from "./sdk-error.js";
import { guestHousekeepingEpoch } from "./ttl.js";

const tableName = "brainarena-test-app";

test("DynamoDB config fails closed and does not assume a region", () => {
  assert.equal(readPersistenceMode({}), "memory");
  const missing = readDynamoConfig({});
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.message.includes("us-east-1"), false);
    assert.match(missing.message, /BRAINARENA_AWS_REGION/);
  }
  const named = readDynamoConfig({
    BRAINARENA_AWS_REGION: "ap-south-1",
    BRAINARENA_DYNAMODB_TABLE_NAME: "brainarena-dev-app",
  });
  assert.equal(named.ok, true);
  assert.throws(
    () => readPersistenceMode({ BRAINARENA_PERSISTENCE: "local" }),
    /memory or dynamodb/,
  );
});

test("SDK failures do not retry and do not keep the provider message", () => {
  const throttled = mapSdkError({
    name: "ThrottlingException",
    message: "token secret gst_secret",
  });
  assert.equal(throttled instanceof PersistenceUnavailableError, true);
  assert.equal(throttled.message.includes("gst_secret"), false);
  const invalid = mapSdkError({ name: "ValidationException", message: "secret hash" });
  assert.equal(invalid.message.includes("secret"), false);
  const conditional = mapSdkError({
    name: "TransactionCanceledException",
    message: "credential",
    CancellationReasons: [{ Code: "ConditionalCheckFailed" }],
  });
  assert.equal(conditional.name, "TransactionCanceledError");
  assert.equal(conditional.message.includes("credential"), false);
});

test("a guest progression transfer is atomic and is not applied twice", async () => {
  const port = createMemoryDynamoPort();
  const adapters = createDynamoAdapters({
    port,
    tableName,
    suffix: () => "transfer",
  });
  await adapters.players.save(player("player-a", "subject-a", "Ananya"));
  await adapters.players.save(player("player-b", "subject-b", "Ravi"));
  const guest = guestSession("guest-transfer");
  await adapters.guests.save(guest);
  await adapters.sessions.commitOutcome({
    session: {
      ...attempt("guest-attempt"),
      owner: { kind: "guest", sessionId: guest.id },
      challengeId: "mango",
    },
    award: { ...score(`guest:${guest.id}`, 85), challengeId: "mango" },
    idempotency: idempotency("guest-award", "hash-guest-award"),
    audit: null,
    progressionZone: "mystery",
  });
  await adapters.sessions.commitOutcome({
    session: {
      ...attempt("player-attempt"),
      owner: { kind: "player", playerId: "player-a" },
      challengeId: "pun",
    },
    award: { ...score("player-a", 70), challengeId: "pun" },
    idempotency: idempotency("player-award", "hash-player-award"),
    audit: null,
    progressionZone: "funny",
  });
  const raced = await Promise.allSettled([
    adapters.guests.commitMerged({
      session: mergedGuest(guest, "player-a"),
      idempotency: idempotency("merge-transfer-a", "hash-transfer-a"),
      audit: null,
      transferProgression: true,
    }),
    adapters.guests.commitMerged({
      session: mergedGuest(guest, "player-b"),
      idempotency: idempotency("merge-transfer-b", "hash-transfer-b"),
      audit: null,
      transferProgression: true,
    }),
  ]);
  assert.equal(raced.filter((result) => result.status === "fulfilled").length, 1);
  const storedGuest = await adapters.guests.findById(guest.id);
  const winner = storedGuest?.mergedIntoPlayerId;
  assert.ok(winner === "player-a" || winner === "player-b");
  const guestProgress = await adapters.progression.find(`guest:${guest.id}`);
  assert.equal(guestProgress?.transferredTo, winner);
  const winnerProgress = await adapters.progression.find(winner ?? "");
  const loserId = winner === "player-a" ? "player-b" : "player-a";
  const loserProgress = await adapters.progression.find(loserId);
  const mystery = winnerProgress?.zones.find((zone) => zone.zone === "mystery");
  assert.equal(mystery?.completedCount, 1);
  assert.equal(mystery?.points, 85);
  if (winner === "player-a") {
    assert.equal(winnerProgress?.zones.find((zone) => zone.zone === "funny")?.points, 70);
    assert.equal(loserProgress, null);
  } else {
    assert.equal(winnerProgress?.zones.find((zone) => zone.zone === "funny")?.completedCount, 0);
    assert.equal(loserProgress?.zones.find((zone) => zone.zone === "funny")?.points, 70);
    assert.equal(loserProgress?.zones.find((zone) => zone.zone === "mystery")?.completedCount, 0);
  }
  assert.equal(
    (await adapters.ledger.findAward(`guest:${guest.id}`, "mango", 1))?.award.finalScore,
    85,
  );
  assert.equal(port.inspect().filter((item) => item.entity === "award").length, 2);

  await adapters.guests.commitMerged({
    session: mergedGuest(guest, winner ?? "player-a"),
    idempotency: idempotency("merge-transfer-retry", "hash-transfer-retry"),
    audit: null,
    transferProgression: true,
  });
  const afterRetry = await adapters.progression.find(winner ?? "");
  assert.equal(afterRetry?.zones.find((zone) => zone.zone === "mystery")?.points, 85);

  await assert.rejects(
    () =>
      adapters.guests.commitMerged({
        session: mergedGuest(guest, loserId),
        idempotency: idempotency("merge-transfer-other", "hash-transfer-other"),
        audit: null,
        transferProgression: true,
      }),
    (error: unknown) =>
      error instanceof PersistenceConflictError && error.persistenceCode === "guest_merge_conflict",
  );
  assert.equal(
    (await adapters.progression.find(loserId))?.zones.find((zone) => zone.zone === "mystery")
      ?.completedCount ?? 0,
    0,
  );

  await adapters.sessions.commitOutcome({
    session: {
      ...attempt("later-attempt"),
      owner: { kind: "player", playerId: winner ?? "player-a" },
      challengeId: "grid",
    },
    award: { ...score(winner ?? "player-a", 60), challengeId: "grid" },
    idempotency: idempotency("later-award", "hash-later-award"),
    audit: null,
    progressionZone: "puzzle",
  });
  const later = await adapters.progression.find(winner ?? "");
  assert.equal(later?.zones.find((zone) => zone.zone === "puzzle")?.completedCount, 1);
  assert.equal(later?.zones.find((zone) => zone.zone === "puzzle")?.points, 60);
  assert.equal(later?.zones.find((zone) => zone.zone === "mystery")?.points, 85);
  assert.equal(
    (await adapters.ledger.findAward(`guest:${guest.id}`, "mango", 1))?.award.finalScore,
    85,
  );
});

test("conditions, missing rows, credentials, merge, awards, deletion, and pages", async () => {
  const compiled = compileCondition(
    and(
      or(notExists("pk"), eq("revision", 1)),
      or(eq("mergeTarget", ""), eq("mergeTarget", "player-a")),
    ),
  );
  assert.match(compiled.expression ?? "", /attribute_not_exists/);
  assert.equal(evaluateCondition(null, notExists("pk")), true);
  assert.equal(evaluateCondition({ pk: "GUEST#guest-1", revision: 2 }, eq("revision", 1)), false);

  const isolatedA = createDynamoAdapters({
    port: createMemoryDynamoPort(),
    tableName,
    suffix: () => "iso1",
  });
  const isolatedB = createDynamoAdapters({
    port: createMemoryDynamoPort(),
    tableName,
    suffix: () => "iso1",
  });
  await isolatedA.players.save(player("player-1", "subject-1", "Ananya"));
  assert.equal(await isolatedB.players.findById("player-1"), null);

  const port = createMemoryDynamoPort();
  let suffix = 0;
  const adapters = createDynamoAdapters({
    port,
    tableName,
    suffix() {
      suffix += 1;
      return `s${String(suffix)}`;
    },
  });
  assert.equal(Object.hasOwn(port, "delete"), false);
  assert.equal(await adapters.players.findById("missing"), null);
  assert.equal(await adapters.guests.findById("missing"), null);

  const secret = "gst-test-secret-value";
  const guest = guestSession("guest-1");
  await adapters.guests.save(guest);
  await adapters.guests.bindCredential("guest-1", { hash: hashSecret(secret), secret });
  const storedGuest = await adapters.guests.findByCredentialHash(hashSecret(secret));
  assert.equal(storedGuest?.id, "guest-1");
  assert.equal(await adapters.guests.secretFor("guest-1"), null);
  const dumped = JSON.stringify(port.inspect());
  assert.equal(dumped.includes(secret), false);
  const guestItem = port.inspect().find((item) => item.entity === "guest");
  assert.equal(guestItem?.ttl, guestHousekeepingEpoch(guest.lastActivityAt));
  assert.equal(guestSessionExpired(guest, guest.issuedAt), false);
  assert.equal((await adapters.guests.findById("guest-1")) !== null, true);

  const staleGuest = guestSession("guest-old");
  const aged = { ...staleGuest, lastActivityAt: "2026-01-01T00:00:00.000Z" };
  await adapters.guests.save(aged);
  assert.equal(guestSessionExpired(aged, "2026-06-01T00:00:00.000Z"), true);
  assert.equal(
    port.inspect().some((item) => item.pk === "GUEST#guest-old"),
    true,
  );

  await adapters.players.save(player("player-a", "subject-a", "Ananya"));
  await adapters.players.save(player("player-b", "subject-b", "Ravi"));
  const active = await adapters.guests.findById("guest-1");
  assert.ok(active);
  const merged = await Promise.allSettled([
    adapters.guests.commitMerged({
      session: mergedGuest(active, "player-a"),
      idempotency: idempotency("merge-key-a", "hash-a"),
      audit: null,
    }),
    adapters.guests.commitMerged({
      session: mergedGuest(active, "player-b"),
      idempotency: idempotency("merge-key-b", "hash-b"),
      audit: null,
    }),
  ]);
  assert.equal(merged.filter((result) => result.status === "fulfilled").length, 1);
  const rejected = merged.find((result) => result.status === "rejected");
  assert.ok(rejected && rejected.status === "rejected");
  assert.equal(rejected.reason instanceof PersistenceConflictError, true);
  if (rejected.reason instanceof PersistenceConflictError) {
    assert.equal(rejected.reason.persistenceCode, "guest_merge_conflict");
  }
  const afterMerge = await adapters.guests.findById("guest-1");
  assert.equal(afterMerge?.merge.points, 40);
  assert.equal(afterMerge?.progress.achievementIds.length, 1);
  assert.equal(
    afterMerge?.mergedIntoPlayerId === "player-a" || afterMerge?.mergedIntoPlayerId === "player-b",
    true,
  );
  await assert.rejects(
    () =>
      adapters.guests.commitMerged({
        session: mergedGuest(
          active,
          afterMerge?.mergedIntoPlayerId === "player-a" ? "player-b" : "player-a",
        ),
        idempotency: idempotency("merge-key-c", "hash-c"),
        audit: null,
      }),
    (error: unknown) =>
      error instanceof PersistenceConflictError && error.persistenceCode === "guest_merge_conflict",
  );

  const registrations = await Promise.allSettled([
    adapters.players.commitNew({
      player: player("player-race-a", "subject-race", "Ananya"),
      idempotency: idempotency("register-a-1", "hash-reg-a"),
      audit: audit("player_registered", "player-race-a"),
    }),
    adapters.players.commitNew({
      player: player("player-race-b", "subject-race", "Ananya"),
      idempotency: idempotency("register-b-1", "hash-reg-b"),
      audit: audit("player_registered", "player-race-b"),
    }),
  ]);
  assert.equal(registrations.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(
    port
      .inspect()
      .filter((item) => item.entity === "player" && item.cognitoSubject === "subject-race").length,
    1,
  );

  const profile = player("player-1", "subject-1", "Ananya");
  await adapters.players.save(profile);
  const edits = await Promise.allSettled([
    adapters.players.save({ ...profile, displayName: "One" }),
    adapters.players.save({ ...profile, displayName: "Two" }),
  ]);
  assert.equal(edits.filter((result) => result.status === "fulfilled").length, 1);
  const editRejected = edits.find((result) => result.status === "rejected");
  assert.ok(editRejected && editRejected.status === "rejected");
  assert.equal(
    editRejected.reason instanceof PersistenceConflictError &&
      editRejected.reason.persistenceCode === "revision_conflict",
    true,
  );

  const session = attempt("attempt-1");
  await adapters.sessions.commitOutcome({
    session,
    award: score("player-1", 100),
    idempotency: idempotency("award-key-1", "hash-award"),
    audit: audit("ranked_award", "player-1"),
  });
  await assert.rejects(
    () =>
      adapters.sessions.commitOutcome({
        session: { ...session, phase: "in_progress" },
        award: score("player-1", 60),
        idempotency: idempotency("award-key-2", "hash-award-2"),
        audit: null,
      }),
    (error: unknown) =>
      error instanceof PersistenceConflictError && error.persistenceCode === "duplicate_award",
  );
  assert.equal((await adapters.sessions.findById("attempt-1"))?.phase, "completed");
  assert.equal((await adapters.ledger.findAward("player-1", "case-1", 1))?.award.finalScore, 100);
  assert.equal(port.inspect().filter((item) => item.entity === "award").length, 1);
  await adapters.ledger.saveAward(score("player-1", 100));
  await assert.rejects(
    () =>
      adapters.sessions.commitOutcome({
        session,
        award: {
          ...score("player-1", 0),
          award: {
            ...score("player-1", 0).award,
            reason: "reveal",
            eligible: false,
            finalScore: 0,
            basePoints: 0,
          },
        },
        idempotency: idempotency("award-key-3", "hash-award-3"),
        audit: null,
      }),
    (error: unknown) =>
      error instanceof PersistenceConflictError && error.persistenceCode === "award_rejected",
  );

  const owner = player("player-del", "subject-del", "Ananya");
  await adapters.players.save(owner);
  const grace: AccountState = {
    status: "deletion_grace",
    graceEndsAt: "2026-06-01T01:00:00.000Z",
    publicProfileVisible: true,
    sessionsRevoked: false,
  };
  await adapters.deletion.commit({
    player: { ...owner, status: "deletion_grace" },
    state: grace,
    idempotency: idempotency("delete-key-1", "hash-del"),
    audit: audit("account_deletion_requested", "player-del"),
  });
  await assert.rejects(
    () =>
      adapters.deletion.commit({
        player: { ...owner, status: "deletion_grace" },
        state: { ...grace, graceEndsAt: "2026-07-01T00:00:00.000Z" },
        idempotency: idempotency("delete-key-2", "hash-del-2"),
        audit: null,
      }),
    (error: unknown) =>
      error instanceof PersistenceConflictError && error.persistenceCode === "deletion_conflict",
  );
  assert.equal(
    (await adapters.deletion.findByPlayer("player-del"))?.graceEndsAt,
    grace.graceEndsAt,
  );
  const activeState: AccountState = {
    status: "active",
    graceEndsAt: null,
    publicProfileVisible: true,
    sessionsRevoked: false,
  };
  await adapters.deletion.commit({
    player: { ...owner, status: "active" },
    state: activeState,
    idempotency: null,
    audit: audit("account_deletion_cancelled", "player-del"),
  });
  await adapters.deletion.commit({
    player: { ...owner, status: "active" },
    state: activeState,
    idempotency: null,
    audit: audit("account_deletion_cancelled", "player-del"),
  });
  await assert.rejects(
    () =>
      adapters.deletion.commit({
        player: { ...owner, status: "deleted" },
        state: {
          ...activeState,
          status: "deleted",
          publicProfileVisible: false,
          sessionsRevoked: true,
        },
        idempotency: null,
        audit: null,
      }),
    (error: unknown) =>
      error instanceof PersistenceConflictError &&
      error.persistenceCode === "deletion_finalized_blocked",
  );
  assert.equal((await adapters.players.findById("player-del"))?.status, "active");
  assert.equal(
    port.inspect().some((item) => item.status === "deleted"),
    false,
  );

  for (const definitionId of ["ach-1", "ach-2", "ach-3"]) {
    await adapters.achievements.saveAward({
      definitionId,
      playerId: "player-1",
      awardedAt: "2026-06-01T00:00:00.000Z",
      source: "server",
    });
  }
  await adapters.achievements.saveAward({
    definitionId: "ach-1",
    playerId: "player-1",
    awardedAt: "2026-07-01T00:00:00.000Z",
    source: "server",
  });
  const firstPage = await adapters.achievements.findAwards("player-1", { limit: 2 });
  assert.equal(firstPage.items.length, 2);
  assert.equal(typeof firstPage.nextCursor, "string");
  const secondPage = await adapters.achievements.findAwards("player-1", {
    limit: 2,
    cursor: firstPage.nextCursor,
  });
  assert.equal(secondPage.items.length, 1);
  assert.equal(secondPage.nextCursor, null);
  assert.equal(firstPage.nextCursor?.includes("secret"), false);
  await assert.rejects(
    () =>
      adapters.achievements.findAwards("player-1", {
        cursor: Buffer.from("PLAYER#other\nACH#ach-1").toString("base64url"),
      }),
    /page cursor/i,
  );

  await port.put({
    tableName,
    item: toChallengeItem({
      id: "case-1",
      zone: "mystery",
      version: 1,
      publication: "published",
      title: "Case",
    }),
    condition: none(),
  });
  await port.put({
    tableName,
    item: toAnswerItem("case-1", "answer-private"),
    condition: none(),
  });
  const published = await adapters.catalogue.findPublished("case-1");
  assert.equal(published?.title, "Case");
  assert.equal(JSON.stringify(published).includes("answer-private"), false);
  assert.equal(await adapters.catalogue.correctAnswerId("case-1"), "answer-private");

  for (const points of [10, 30, 20]) {
    await port.put({
      tableName,
      item: toRankingItem({
        playerId: `player-${String(points)}`,
        scope: "world",
        period: "season",
        seasonId: "season-1",
        countryCode: null,
        points,
        rank: null,
        updateStatus: "applied",
      }),
      condition: none(),
    });
  }
  const board = await adapters.leaderboard.findProjection(
    { scope: "world", period: "season", seasonId: "season-1", countryCode: null },
    { limit: 2 },
  );
  assert.deepEqual(
    board.items.map((record) => record.points),
    [30, 20],
  );
  const rest = await adapters.leaderboard.findProjection(
    { scope: "world", period: "season", seasonId: "season-1", countryCode: null },
    { limit: 2, cursor: board.nextCursor },
  );
  assert.deepEqual(
    rest.items.map((record) => record.points),
    [10],
  );
});

test("guest authentication survives without the stored secret, and deletion uses the server clock", async () => {
  const port = createMemoryDynamoPort();
  let suffix = 0;
  const adapters = createDynamoAdapters({
    port,
    tableName,
    suffix() {
      suffix += 1;
      return `g${String(suffix)}`;
    },
  });
  const clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };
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
  const created = await guests.create("guest-key-1");
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  assert.equal(JSON.stringify(port.inspect()).includes(created.data.credential), false);
  const replay = await guests.create("guest-key-1");
  assert.equal(replay.ok, false);
  if (!replay.ok) {
    assert.match(replay.message, /cannot be recovered/);
  }
  const authed = await guests.getByCredential(created.data.credential);
  assert.equal(authed.ok && authed.data.id, created.data.session.id);

  const players = createPlayerIdentityService({
    players: adapters.players,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
  });
  const registered = await players.register({
    identity: { subject: "subject-http", emailVerified: true },
    request: {
      displayName: "Ananya",
      ageCategory: "18+",
      countryCode: "IN",
      guestSessionId: null,
      idempotencyKey: "register-key-9",
    },
    idempotencyKey: "register-key-9",
    untrusted: {
      displayName: "Ananya",
      ageCategory: "18+",
      countryCode: "IN",
      guestSessionId: null,
      idempotencyKey: "register-key-9",
    },
  });
  assert.equal(registered.ok, true);
  const unconfigured = createPlayerAccountService({
    players: adapters.players,
    deletion: adapters.deletion,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    policy: { gracePeriodMs: null },
  });
  const blocked = await unconfigured.requestDeletion({
    identity: { subject: "subject-http", emailVerified: true },
    idempotencyKey: "delete-key-9",
    untrusted: { confirmation: "DELETE", idempotencyKey: "delete-key-9" },
  });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) {
    assert.equal(blocked.code, "policy_unconfigured");
  }
  assert.equal(
    port.inspect().some((item) => item.entity === "deletion"),
    false,
  );
  const accounts = createPlayerAccountService({
    players: adapters.players,
    deletion: adapters.deletion,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    policy: { gracePeriodMs: 3_600_000 },
  });
  const requested = await accounts.requestDeletion({
    identity: { subject: "subject-http", emailVerified: true },
    idempotencyKey: "delete-key-9",
    untrusted: { confirmation: "DELETE", idempotencyKey: "delete-key-9" },
  });
  assert.equal(requested.ok && requested.data.graceEndsAt, "2026-06-01T01:00:00.000Z");
  assert.equal(requested.ok && requested.data.status, "deletion_grace");
  const duplicate = await accounts.requestDeletion({
    identity: { subject: "subject-http", emailVerified: true },
    idempotencyKey: "delete-key-8",
    untrusted: { confirmation: "DELETE", idempotencyKey: "delete-key-8" },
  });
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) {
    assert.equal(duplicate.code, "conflict");
  }
});

test("player preference fields stay on the profile item", async () => {
  const port = createMemoryDynamoPort();
  let suffix = 0;
  const adapters = createDynamoAdapters({
    port,
    tableName,
    suffix() {
      suffix += 1;
      return `p${String(suffix)}`;
    },
  });
  const base = player("player-pref", "subject-pref", "Ananya");
  const { aiHelper: _aiHelper, notifications: _notifications, ...stored } = base;
  await port.put({
    tableName,
    condition: none(),
    item: {
      ...playerKey("player-pref"),
      entity: "player",
      revision: 1,
      cognitoSubject: "subject-pref",
      playerId: "player-pref",
      status: "active",
      doc: stored,
    },
  });
  await port.put({
    tableName,
    condition: none(),
    item: {
      ...subjectKey("subject-pref"),
      entity: "subject_lock",
      playerId: "player-pref",
    },
  });
  const loaded = await adapters.players.findById("player-pref");
  assert.equal(loaded?.aiHelper.nudges, false);
  assert.equal(loaded?.notifications.quietHours.start, "22:00");
  assert.equal(loaded?.notifications.quietHours.timeZone, "UTC");
  assert.equal(loaded?.displayName, "Ananya");
  const accounts = createPlayerAccountService({
    players: adapters.players,
    deletion: adapters.deletion,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock: { nowIso: () => "2026-06-01T00:00:00.000Z" },
    policy: { gracePeriodMs: null },
  });
  const updated = await accounts.updateAiPreferences({
    identity: { subject: "subject-pref", emailVerified: true },
    request: { nudges: true },
    untrusted: { nudges: true },
  });
  assert.equal(updated.ok && updated.data.postCaseExplanation, false);
  const after = await adapters.players.findById("player-pref");
  assert.equal(after?.displayName, "Ananya");
  assert.equal(after?.privacy.showRegisteredCountry, true);
  assert.equal(after?.notifications.promotionalEmail, false);
  const races = await Promise.all([
    accounts.updateAiPreferences({
      identity: { subject: "subject-pref", emailVerified: true },
      request: { postCaseExplanation: true },
      untrusted: { postCaseExplanation: true },
    }),
    accounts.updateAiPreferences({
      identity: { subject: "subject-pref", emailVerified: true },
      request: { strictSolo: true },
      untrusted: { strictSolo: true },
    }),
  ]);
  assert.equal(races.filter((result) => result.ok).length, 1);
  assert.equal(races.filter((result) => !result.ok && result.code === "conflict").length, 1);
  const finalPlayer = await adapters.players.findById("player-pref");
  assert.equal(finalPlayer?.displayName, "Ananya");
  assert.equal(finalPlayer?.privacy.spoilerFreeShareCards, true);
  assert.equal(finalPlayer?.aiHelper.nudges, true);
  assert.equal(finalPlayer?.notifications.quietHours.end, "07:00");
  assert.equal(
    port.inspect().filter((item) => item.entity === "player" && item.playerId === "player-pref")
      .length,
    1,
  );
  const broken = player("player-bad", "subject-bad", "Ravi");
  await port.put({
    tableName,
    condition: none(),
    item: {
      ...playerKey("player-bad"),
      entity: "player",
      revision: 1,
      cognitoSubject: "subject-bad",
      playerId: "player-bad",
      status: "active",
      doc: { ...broken, aiHelper: { nudges: "yes" } },
    },
  });
  await assert.rejects(
    () => adapters.players.findById("player-bad"),
    (error: unknown) => error instanceof Error && error.name === "PersistenceRejectedError",
  );
});

test("device sessions stay on the player partition", async () => {
  const port = createMemoryDynamoPort();
  let suffix = 0;
  const adapters = createDynamoAdapters({
    port,
    tableName,
    suffix() {
      suffix += 1;
      return `d${String(suffix)}`;
    },
  });
  const first = device("player-1", "origin-a");
  const second = device("player-1", "origin-b");
  await adapters.devices.save(first);
  await adapters.devices.save(second);
  await adapters.devices.save(device("player-2", "origin-c"));
  const page = await adapters.devices.listForPlayer("player-1", { limit: 1 });
  assert.equal(page.items.length, 1);
  assert.ok(page.nextCursor !== null);
  const rest = await adapters.devices.listForPlayer("player-1", {
    limit: 1,
    cursor: page.nextCursor,
  });
  assert.equal(rest.items.length, 1);
  assert.equal(rest.nextCursor, null);
  assert.deepEqual([page.items[0]?.id, rest.items[0]?.id].sort(), ["origin-a", "origin-b"]);
  assert.equal((await adapters.devices.listForPlayer("player-2")).items[0]?.id, "origin-c");
  assert.equal(await adapters.devices.findForPlayer("player-1", "missing"), null);
  const races = await Promise.all([
    adapters.devices.revoke("player-1", "origin-b", "2026-06-02T00:00:00.000Z"),
    adapters.devices.revoke("player-1", "origin-b", "2026-06-02T00:00:00.000Z"),
  ]);
  assert.equal(races.filter((result) => result?.wrote).length, 1);
  assert.equal(
    races.every((result) => result?.session.revokedAt !== null),
    true,
  );
  const stored = await adapters.devices.findForPlayer("player-1", "origin-b");
  assert.equal(stored?.playerId, "player-1");
  assert.equal(stored?.createdAt, first.createdAt);
  assert.equal(JSON.stringify(stored).includes("token"), false);
  const active = await adapters.devices.findForPlayer("player-1", "origin-a");
  assert.equal(active?.revokedAt, null);
  await assert.rejects(
    () =>
      adapters.devices.save({
        ...second,
        revokedAt: null,
        lastActiveAt: "2026-06-03T00:00:00.000Z",
      }),
    (error: unknown) =>
      error instanceof PersistenceConflictError && error.persistenceCode === "conditional_failed",
  );
  assert.equal(
    port.inspect().filter((item) => item.entity === "device" && item.playerId === "player-1")
      .length,
    2,
  );
});

test("report and appeal items stay conditional, scoped, and free of a table scan", async () => {
  const port = createMemoryDynamoPort();
  let suffix = 0;
  const adapters = createDynamoAdapters({
    port,
    tableName,
    suffix() {
      suffix += 1;
      return `safe${String(suffix)}`;
    },
  });
  const filed = sampleReport("rpt-1", "player-1");
  await adapters.reports.commitNew({
    report: filed,
    idempotency: moderationRecord("report-key-1", "report", "hash-1", filed.id),
    audit: audit("player_report_submitted", "player-1"),
  });
  const loaded = await adapters.reports.findById(filed.id);
  assert.deepEqual(loaded, filed);
  const listed = await adapters.reports.listForPlayer("player-1", { limit: 1 });
  assert.deepEqual(listed.items, [filed]);
  assert.equal(listed.nextCursor, null);
  const queued = await adapters.reports.listQueue({ limit: 1 });
  assert.equal(queued.items[0]?.id, filed.id);
  const reviewed = { ...filed, status: "under_review" as const, moderatedBy: "admin-1" };
  await adapters.reports.commitTransition({
    previousStatus: "submitted",
    report: reviewed,
    audit: audit("admin_report_reviewed", "admin-1"),
  });
  assert.deepEqual(await adapters.reports.findById(filed.id), reviewed);
  assert.equal((await adapters.reports.listForPlayer("player-1")).items[0]?.moderatedBy, "admin-1");
  await adapters.reports.commitNew({
    report: sampleReport("rpt-2", "player-1"),
    idempotency: moderationRecord("report-key-2", "report", "hash-2", "rpt-2"),
    audit: null,
  });
  await adapters.reports.commitNew({
    report: sampleReport("rpt-3", "player-2"),
    idempotency: moderationRecord("report-key-3", "report", "hash-3", "rpt-3"),
    audit: null,
  });
  const first = await adapters.reports.listForPlayer("player-1", { limit: 1 });
  const second = await adapters.reports.listForPlayer("player-1", {
    limit: 1,
    cursor: first.nextCursor,
  });
  const again = await adapters.reports.listForPlayer("player-1", { limit: 1 });
  assert.deepEqual([first.items[0]?.id, second.items[0]?.id], ["rpt-1", "rpt-2"]);
  assert.equal(again.items[0]?.id, first.items[0]?.id);
  assert.equal((await adapters.reports.listForPlayer("player-2")).items[0]?.id, "rpt-3");
  await assert.rejects(
    () =>
      adapters.reports.commitNew({
        report: sampleReport("rpt-4", "player-1"),
        idempotency: moderationRecord("report-key-1", "report", "hash-1", "rpt-4"),
        audit: null,
      }),
    (error: unknown) =>
      error instanceof PersistenceConflictError && error.persistenceCode === "conditional_failed",
  );
  assert.equal(await adapters.reports.findById("rpt-4"), null);
  const rows = port.inspect();
  assert.equal(
    rows.some((item) => item.pk === "REPORT#rpt-1" && item.sk === "REPORT"),
    true,
  );
  assert.equal(
    rows.some((item) => item.pk === "PLAYER#player-1" && item.sk === "REPORT#rpt-1"),
    true,
  );
  assert.equal(
    rows.some(
      (item) =>
        item.pk === "MOD#REPORT" && item.sk === "REPORT#rpt-1" && item.status === "under_review",
    ),
    true,
  );
  assert.equal(
    rows.some((item) => JSON.stringify(item).includes("moderatorNote")),
    false,
  );

  const appeal = sampleAppeal("apl-1", "player-1", "decision-1");
  const otherAppeal = sampleAppeal("apl-2", "player-2", "decision-1");
  await adapters.appeals.commitNew({
    appeal,
    idempotency: moderationRecord("appeal-key-1", "appeal", "hash-a", appeal.id),
    audit: audit("player_appeal_submitted", "player-1"),
  });
  await adapters.appeals.commitNew({
    appeal: otherAppeal,
    idempotency: moderationRecord("appeal-key-2", "appeal", "hash-b", otherAppeal.id),
    audit: null,
  });
  assert.deepEqual(await adapters.appeals.findForPlayer("player-1", "apl-1"), appeal);
  assert.equal(await adapters.appeals.findForPlayer("player-1", "apl-2"), null);
  const appealPage = await adapters.appeals.listForPlayer("player-1");
  assert.equal(appealPage.items.length, 1);
  const appealQueue = await adapters.appeals.listQueue();
  assert.deepEqual(
    appealQueue.items.map((item) => item.id),
    ["apl-1", "apl-2"],
  );
  assert.deepEqual(await adapters.appeals.findQueued("apl-1"), appeal);
  assert.equal(appealPage.items[0]?.explanation, appeal.explanation);
  const storedAppeal = port
    .inspect()
    .find((item) => item.pk === "PLAYER#player-1" && item.sk === "APPEAL#decision-1");
  assert.equal(
    storedAppeal !== undefined &&
      typeof storedAppeal.doc === "object" &&
      storedAppeal.doc !== null &&
      "explanation" in storedAppeal.doc &&
      storedAppeal.doc.explanation,
    appeal.explanation,
  );
  const raced = await Promise.allSettled([
    adapters.appeals.commitNew({
      appeal: sampleAppeal("apl-3", "player-1", "decision-2"),
      idempotency: moderationRecord("appeal-key-3", "appeal", "hash-c", "apl-3"),
      audit: null,
    }),
    adapters.appeals.commitNew({
      appeal: sampleAppeal("apl-4", "player-1", "decision-2"),
      idempotency: moderationRecord("appeal-key-4", "appeal", "hash-d", "apl-4"),
      audit: null,
    }),
  ]);
  assert.equal(raced.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(raced.filter((result) => result.status === "rejected").length, 1);
  assert.equal((await adapters.appeals.listForPlayer("player-1")).items.length, 2);

  await port.put({
    tableName,
    item: toIdempotencyItem(moderationRecord("report-key-cancel", "report", "hash-old", "none")),
    condition: notExists("pk"),
  });
  await assert.rejects(
    () =>
      adapters.reports.commitNew({
        report: sampleReport("rpt-cancel", "player-1"),
        idempotency: moderationRecord("report-key-cancel", "report", "hash-new", "rpt-cancel"),
        audit: audit("player_report_submitted", "player-1"),
      }),
    (error: unknown) =>
      error instanceof PersistenceConflictError && error.persistenceCode === "conditional_failed",
  );
  assert.equal(await adapters.reports.findById("rpt-cancel"), null);
  assert.equal(
    port.inspect().some((item) => item.pk === "PLAYER#player-1" && item.sk === "REPORT#rpt-cancel"),
    false,
  );
});

function sampleReport(id: string, playerId: string): PlayerReport {
  return {
    id,
    playerId,
    target: "profile",
    reason: "spam",
    explanation: "This profile repeats a promo link.",
    attachments: [],
    status: "submitted",
    submittedAt: "2026-06-01T00:00:00.000Z",
    moderatedBy: null,
  };
}

function sampleAppeal(id: string, playerId: string, decisionId: string): StoredAppeal {
  return {
    id,
    playerId,
    decisionId,
    explanation: `Please review decision ${decisionId} for ${playerId}.`,
    status: "submitted",
    submittedAt: "2026-06-01T00:00:00.000Z",
    slaDueAt: "2026-06-04T00:00:00.000Z",
    resolvedAt: null,
    withinSla: null,
    outcome: null,
  };
}

function moderationRecord(
  key: string,
  operation: "report" | "appeal",
  requestHash: string,
  responseRef: string,
): IdempotencyRecord {
  return { key, operation, requestHash, responseRef };
}

function device(playerId: string, id: string) {
  return {
    id,
    playerId,
    createdAt: "2026-06-01T00:00:00.000Z",
    lastActiveAt: "2026-06-01T00:00:00.000Z",
    absoluteExpiresAt: "2026-08-30T00:00:00.000Z",
    revokedAt: null,
  };
}

function player(playerId: string, subject: string, displayName: string): RegisteredPlayer {
  return {
    playerId,
    kind: "registered",
    cognito: { provider: "cognito_user_pool", subject },
    displayName,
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

function guestSession(id: string): GuestSession {
  return {
    kind: "server-issued",
    id,
    issuedAt: "2026-06-01T00:00:00.000Z",
    lastActivityAt: "2026-06-01T00:00:00.000Z",
    tokenExpiresAt: "2026-06-02T00:00:00.000Z",
    status: "active",
    progress: { seasonPoints: 40, achievementIds: ["ach-1"], completedChallengeIds: ["case-1"] },
    mergedIntoPlayerId: null,
    merge: { status: "pending", idempotencyKey: null, points: 0, achievementIds: [] },
  };
}

function mergedGuest(session: GuestSession, playerId: string): GuestSession {
  return {
    ...session,
    status: "merged",
    mergedIntoPlayerId: playerId,
    merge: {
      status: "completed",
      idempotencyKey: `merge-${playerId}`,
      points: session.progress.seasonPoints,
      achievementIds: session.progress.achievementIds,
    },
  };
}

function attempt(id: string): StoredChallengeSession {
  return {
    id,
    owner: { kind: "player", playerId: "player-1" },
    challengeId: "case-1",
    challengeVersion: 1,
    phase: "completed",
    mode: "ranked",
    hintsUsed: 0,
    incorrectCount: 0,
    submissionLocked: true,
  };
}

function score(playerId: string, finalScore: number): StoredAward {
  const ranked = finalScore > 0;
  return {
    playerId,
    challengeId: "case-1",
    challengeVersion: 1,
    award: {
      ruleVersion: "scoring-v1",
      basePoints: ranked ? 60 : 0,
      bonusPoints: ranked ? finalScore - 60 : 0,
      hintDeduction: 0,
      incorrectDeduction: 0,
      finalScore,
      eligible: ranked,
      reason: ranked ? "ranked_solve" : "reveal",
    },
  };
}

function idempotency(key: string, requestHash: string): IdempotencyRecord {
  return { key, operation: "guest_merge", requestHash, responseRef: "ref" };
}

function audit(action: string, actorId: string): AuditRecord {
  return { action, actorId, at: "2026-06-01T00:00:00.000Z", clockSource: "server" };
}
