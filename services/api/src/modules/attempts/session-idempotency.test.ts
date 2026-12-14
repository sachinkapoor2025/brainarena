import assert from "node:assert/strict";
import test from "node:test";
import type { PublishedChallenge } from "@brainarena/shared-types";
import { notExists } from "../../adapters/dynamodb/conditions.js";
import { toAnswerItem, toChallengeItem } from "../../adapters/dynamodb/items.js";
import { createMemoryDynamoPort } from "../../adapters/dynamodb/memory-port.js";
import { TransactionCanceledError } from "../../adapters/dynamodb/port.js";
import { createDynamoAdapters } from "../../adapters/dynamodb/repositories.js";
import { createMemoryAdapters } from "../../adapters/memory.js";
import type { Clock, IdSource } from "../clock.js";
import { createChallengeAttemptService } from "./challenge-attempt-service.js";
import { createGuestSessionService } from "../identity/guest-session-service.js";
import type { AppRepositories } from "../repositories.js";

const mango: PublishedChallenge = {
  id: "mango",
  zone: "mystery",
  version: 1,
  publication: "published",
  title: "The Missing Mango Cake",
};

test("a retry or a different payload does not apply an open, answer, or hint twice", async () => {
  const { attempts, guests, adapters } = memoryHarness();
  const guest = await openGuest(guests);
  const actor = guestActor(guest.credential);
  const opened = await attempts.start({
    actor,
    challengeId: "mango",
    mode: "ranked",
    idempotencyKey: "open-once",
    untrusted: { challengeId: "mango", mode: "ranked" },
  });
  assert.equal(opened.ok, true);
  if (!opened.ok) {
    return;
  }
  const replayed = await attempts.start({
    actor,
    challengeId: "mango",
    mode: "ranked",
    idempotencyKey: "open-once",
    untrusted: { challengeId: "mango", mode: "ranked" },
  });
  assert.equal(replayed.ok && replayed.data.session.id, opened.data.session.id);
  const otherMode = await attempts.start({
    actor,
    challengeId: "mango",
    mode: "practice",
    idempotencyKey: "open-once",
    untrusted: { challengeId: "mango", mode: "practice" },
  });
  assert.equal(otherMode.ok, false);
  if (!otherMode.ok) {
    assert.equal(otherMode.code, "conflict");
  }
  assert.equal((await adapters.sessions.findById(opened.data.session.id))?.mode, "ranked");

  const missed = await attempts.answer({
    actor,
    sessionId: opened.data.session.id,
    idempotencyKey: "answer-once",
    answerId: "wrong",
    untrusted: { answerId: "wrong", idempotencyKey: "answer-once" },
  });
  assert.equal(missed.ok && missed.data.session.incorrectCount, 1);
  const answerAgain = await attempts.answer({
    actor,
    sessionId: opened.data.session.id,
    idempotencyKey: "answer-once",
    answerId: "wrong",
    untrusted: { answerId: "wrong", idempotencyKey: "answer-once" },
  });
  assert.equal(answerAgain.ok && answerAgain.data.session.incorrectCount, 1);
  const changedAnswer = await attempts.answer({
    actor,
    sessionId: opened.data.session.id,
    idempotencyKey: "answer-once",
    answerId: "suspect-1",
    untrusted: { answerId: "suspect-1", idempotencyKey: "answer-once" },
  });
  assert.equal(changedAnswer.ok, false);
  if (!changedAnswer.ok) {
    assert.equal(changedAnswer.code, "conflict");
  }
  assert.equal((await adapters.sessions.findById(opened.data.session.id))?.incorrectCount, 1);
  assert.equal((await adapters.sessions.findById(opened.data.session.id))?.phase, "in_progress");

  const hinted = await attempts.hint({
    actor,
    sessionId: opened.data.session.id,
    idempotencyKey: "hint-once",
    untrusted: { idempotencyKey: "hint-once" },
  });
  assert.equal(hinted.ok && hinted.data.session.hintsUsed, 1);
  const hintAgain = await attempts.hint({
    actor,
    sessionId: opened.data.session.id,
    idempotencyKey: "hint-once",
    untrusted: { idempotencyKey: "hint-once" },
  });
  assert.equal(hintAgain.ok && hintAgain.data.session.hintsUsed, 1);
  const changedHint = await attempts.hint({
    actor,
    sessionId: opened.data.session.id,
    idempotencyKey: "hint-once",
    untrusted: { idempotencyKey: "hint-once", note: "different" },
  });
  assert.equal(changedHint.ok, false);
  if (!changedHint.ok) {
    assert.equal(changedHint.code, "conflict");
  }
  const stored = await adapters.sessions.findById(opened.data.session.id);
  assert.equal(stored?.hintsUsed, 1);
  assert.equal(stored?.incorrectCount, 1);
  assert.equal(await adapters.ledger.findAward(`guest:${guest.session.id}`, "mango", 1), null);
  assert.equal(await adapters.progression.find(`guest:${guest.session.id}`), null);
});

test("concurrent identical opens, answers, and hints each apply once", async () => {
  const { attempts, guests, adapters } = memoryHarness();
  const guest = await openGuest(guests);
  const actor = guestActor(guest.credential);
  const opened = await Promise.all([
    attempts.start({
      actor,
      challengeId: "mango",
      mode: "ranked",
      idempotencyKey: "open-race",
      untrusted: { challengeId: "mango", mode: "ranked" },
    }),
    attempts.start({
      actor,
      challengeId: "mango",
      mode: "ranked",
      idempotencyKey: "open-race",
      untrusted: { challengeId: "mango", mode: "ranked" },
    }),
  ]);
  assert.equal(
    opened.every((result) => result.ok),
    true,
  );
  const first = opened[0];
  const second = opened[1];
  assert.equal(
    first?.ok && second?.ok && first.data.session.id,
    second?.ok && second.data.session.id,
  );
  if (!first?.ok) {
    return;
  }
  const sessionId = first.data.session.id;
  const answers = await Promise.all([
    attempts.answer({
      actor,
      sessionId,
      idempotencyKey: "answer-race",
      answerId: "wrong",
      untrusted: { answerId: "wrong", idempotencyKey: "answer-race" },
    }),
    attempts.answer({
      actor,
      sessionId,
      idempotencyKey: "answer-race",
      answerId: "wrong",
      untrusted: { answerId: "wrong", idempotencyKey: "answer-race" },
    }),
  ]);
  assert.equal(
    answers.every((result) => result.ok && result.data.session.incorrectCount === 1),
    true,
  );
  const hints = await Promise.all([
    attempts.hint({
      actor,
      sessionId,
      idempotencyKey: "hint-race",
      untrusted: { idempotencyKey: "hint-race" },
    }),
    attempts.hint({
      actor,
      sessionId,
      idempotencyKey: "hint-race",
      untrusted: { idempotencyKey: "hint-race" },
    }),
  ]);
  assert.equal(
    hints.every((result) => result.ok && result.data.session.hintsUsed === 1),
    true,
  );
  const conflicting = await Promise.all([
    attempts.answer({
      actor,
      sessionId,
      idempotencyKey: "answer-split",
      answerId: "wrong",
      untrusted: { answerId: "wrong", idempotencyKey: "answer-split" },
    }),
    attempts.answer({
      actor,
      sessionId,
      idempotencyKey: "answer-split",
      answerId: "suspect-1",
      untrusted: { answerId: "suspect-1", idempotencyKey: "answer-split" },
    }),
  ]);
  assert.equal(conflicting.filter((result) => result.ok).length, 1);
  assert.equal(conflicting.filter((result) => !result.ok).length, 1);
  const stored = await adapters.sessions.findById(sessionId);
  const oneAnswer =
    (stored?.phase === "solved" && stored.incorrectCount === 1) ||
    (stored?.phase === "in_progress" && stored.incorrectCount === 2);
  assert.equal(oneAnswer, true);
  assert.equal(stored?.hintsUsed, 1);
  assert.equal(await adapters.ledger.findAward(`guest:${guest.session.id}`, "mango", 1), null);
});

test("a cancelled DynamoDB transaction does not leave a session without its idempotency record", async () => {
  const raw = createMemoryDynamoPort();
  const tableName = "brainarena-test-app";
  await raw.put({ tableName, item: toChallengeItem(mango), condition: notExists("pk") });
  await raw.put({
    tableName,
    item: toAnswerItem("mango", "suspect-1"),
    condition: notExists("pk"),
  });
  let cancelNext = false;
  const transactions: string[][] = [];
  const separatePuts: string[] = [];
  const port = {
    get: raw.get.bind(raw),
    put(input: Parameters<typeof raw.put>[0]) {
      separatePuts.push(String(input.item.entity));
      return raw.put(input);
    },
    query: raw.query.bind(raw),
    transactWrite(input: Parameters<typeof raw.transactWrite>[0]) {
      const entities = input.puts.map((put) => String(put.item.entity));
      if (cancelNext && entities.includes("attempt") && entities.includes("idempotency")) {
        cancelNext = false;
        throw new TransactionCanceledError();
      }
      transactions.push(entities);
      return raw.transactWrite(input);
    },
  };
  const adapters = createDynamoAdapters({ port, tableName, suffix: () => "session-atomic" });
  const { attempts, guests } = serviceFor(adapters);
  const guest = await openGuest(guests);
  const actor = guestActor(guest.credential);
  cancelNext = true;
  await assert.rejects(() =>
    attempts.start({
      actor,
      challengeId: "mango",
      mode: "ranked",
      idempotencyKey: "dynamo-open",
      untrusted: { challengeId: "mango", mode: "ranked" },
    }),
  );
  assert.equal(
    raw.inspect().some((item) => item.entity === "attempt"),
    false,
  );
  assert.equal(await adapters.idempotency.find("dynamo-open"), null);
  const opened = await attempts.start({
    actor,
    challengeId: "mango",
    mode: "ranked",
    idempotencyKey: "dynamo-open",
    untrusted: { challengeId: "mango", mode: "ranked" },
  });
  assert.equal(opened.ok, true);
  if (!opened.ok) {
    return;
  }
  assert.equal(
    (await adapters.idempotency.find("dynamo-open"))?.responseRef,
    opened.data.session.id,
  );
  assert.equal(separatePuts.includes("attempt"), false);
  assert.equal(
    transactions.some(
      (entities) => entities.includes("attempt") && entities.includes("idempotency"),
    ),
    true,
  );

  cancelNext = true;
  await assert.rejects(() =>
    attempts.answer({
      actor,
      sessionId: opened.data.session.id,
      idempotencyKey: "dynamo-answer",
      answerId: "wrong",
      untrusted: { answerId: "wrong", idempotencyKey: "dynamo-answer" },
    }),
  );
  assert.equal((await adapters.sessions.findById(opened.data.session.id))?.incorrectCount, 0);
  assert.equal(await adapters.idempotency.find("dynamo-answer"), null);
  const answered = await attempts.answer({
    actor,
    sessionId: opened.data.session.id,
    idempotencyKey: "dynamo-answer",
    answerId: "wrong",
    untrusted: { answerId: "wrong", idempotencyKey: "dynamo-answer" },
  });
  assert.equal(answered.ok && answered.data.session.incorrectCount, 1);
  const answeredAgain = await attempts.answer({
    actor,
    sessionId: opened.data.session.id,
    idempotencyKey: "dynamo-answer",
    answerId: "wrong",
    untrusted: { answerId: "wrong", idempotencyKey: "dynamo-answer" },
  });
  assert.equal(answeredAgain.ok && answeredAgain.data.session.incorrectCount, 1);

  cancelNext = true;
  await assert.rejects(() =>
    attempts.hint({
      actor,
      sessionId: opened.data.session.id,
      idempotencyKey: "dynamo-hint",
      untrusted: { idempotencyKey: "dynamo-hint" },
    }),
  );
  assert.equal((await adapters.sessions.findById(opened.data.session.id))?.hintsUsed, 0);
  assert.equal(await adapters.idempotency.find("dynamo-hint"), null);
  const hinted = await Promise.all([
    attempts.hint({
      actor,
      sessionId: opened.data.session.id,
      idempotencyKey: "dynamo-hint",
      untrusted: { idempotencyKey: "dynamo-hint" },
    }),
    attempts.hint({
      actor,
      sessionId: opened.data.session.id,
      idempotencyKey: "dynamo-hint",
      untrusted: { idempotencyKey: "dynamo-hint" },
    }),
  ]);
  assert.equal(
    hinted.every((result) => result.ok && result.data.session.hintsUsed === 1),
    true,
  );
  assert.equal(await adapters.ledger.findAward(`guest:${guest.session.id}`, "mango", 1), null);
  assert.equal(await adapters.progression.find(`guest:${guest.session.id}`), null);
  assert.equal(
    raw.inspect().some((item) => {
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

function memoryHarness() {
  const adapters = createMemoryAdapters();
  adapters.catalogue.seed(mango, "suspect-1");
  return { adapters, ...serviceFor(adapters) };
}

function serviceFor(adapters: AppRepositories) {
  const current = Date.parse("2026-06-01T00:00:00.000Z");
  const clock: Clock = { nowIso: () => new Date(current).toISOString() };
  const ids: IdSource = sequenceIds();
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
  return { guests, attempts };
}

function sequenceIds(): IdSource {
  let sequence = 0;
  return {
    next(prefix: string) {
      sequence += 1;
      return `${prefix}-${String(sequence)}`;
    },
  };
}

function guestActor(credential: string) {
  return { kind: "guest" as const, credential };
}

let guestKey = 0;

async function openGuest(guests: ReturnType<typeof createGuestSessionService>) {
  guestKey += 1;
  const created = await guests.create(`session-atomic-${String(guestKey)}`);
  assert.equal(created.ok, true);
  if (!created.ok) {
    throw new Error("guest session was not created");
  }
  return created.data;
}
