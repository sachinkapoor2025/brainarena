import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createMemoryAccountSessionStore,
  createMemoryGuestSessionStore,
  createPlayerAuthClient,
  guestProgressSummary,
  readGuestProgress,
} from "./player-auth-client.ts";

const credential = "gst-secret-value";
const replacement = "gst-secret-replacement";

test("the first visit stores the server credential and a refresh reuses it", async () => {
  const calls: Recorded[] = [];
  const store = createMemoryGuestSessionStore();
  const client = createPlayerAuthClient(
    "http://127.0.0.1:9",
    script(calls, [json(guestBody(credential, "guest-1"), 201)]),
    store,
  );
  const created = await client.createGuest();
  assert.equal(created.ok, true);
  if (created.ok) {
    assert.equal(created.data.sessionId, "guest-1");
    assert.equal(JSON.stringify(created).includes(credential), false);
  }
  const repeat = await client.createGuest();
  assert.equal(repeat.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.method, "POST");
  assert.equal(calls[0]?.url.endsWith("/guest-sessions"), true);
  assert.equal(calls[0]?.body, "{}");
  assert.equal(typeof calls[0]?.headers["idempotency-key"], "string");
  const restored = createPlayerAuthClient("http://127.0.0.1:9", script(calls, []), store);
  const again = await restored.createGuest();
  assert.equal(again.ok && again.data.sessionId, "guest-1");
  assert.equal(restored.guestCredential(), credential);
  assert.equal(calls.length, 1);
});

test("a valid stored guest is kept and progress is read with the guest credential", async () => {
  const calls: Recorded[] = [];
  const store = createMemoryGuestSessionStore();
  store.write({ credential, sessionId: "guest-1", idempotencyKey: "guest-key-1" });
  const client = createPlayerAuthClient(
    "http://127.0.0.1:9",
    script(calls, [
      json({ ok: true, data: { id: "guest-1", status: "active" } }),
      json(progressBody(15, ["mango"]), 200),
    ]),
    store,
  );
  const progress = await client.readGuestProgress();
  assert.equal(progress.ok && progress.data.progress.seasonPoints, 15);
  assert.equal(calls.length, 2);
  assert.equal(
    calls.every((call) => call.method === "GET"),
    true,
  );
  assert.equal(calls[1]?.authorization, `Guest ${credential}`);
  assert.equal(store.read()?.credential, credential);
});

test("a stored guest is validated and an invalid credential is replaced", async () => {
  const calls: Recorded[] = [];
  const store = createMemoryGuestSessionStore();
  store.write({
    credential,
    sessionId: "guest-old",
    idempotencyKey: "guest-key-old",
  });
  const client = createPlayerAuthClient(
    "http://127.0.0.1:9",
    script(calls, [
      json(
        { ok: false, error: { code: "unauthenticated", message: "The guest session is invalid." } },
        401,
      ),
      json(guestBody(replacement, "guest-new"), 201),
      json(progressBody(0, []), 200),
    ]),
    store,
  );
  const progress = await client.readGuestProgress();
  assert.equal(progress.ok, true);
  if (progress.ok) {
    assert.equal(progress.data.progress.seasonPoints, 0);
    assert.equal(JSON.stringify(progress).includes(replacement), false);
    assert.equal(JSON.stringify(progress).includes("guest-new"), false);
  }
  assert.equal(calls[0]?.method, "GET");
  assert.equal(calls[0]?.url.endsWith("/guest-sessions/current"), true);
  assert.equal(calls[0]?.authorization, `Guest ${credential}`);
  assert.equal(calls[1]?.method, "POST");
  assert.equal(calls[1]?.headers["idempotency-key"] === "guest-key-old", false);
  assert.equal(calls[2]?.authorization, `Guest ${replacement}`);
  assert.equal(calls[2]?.url.endsWith("/guest-sessions/current/progress"), true);
  assert.equal(calls[2]?.body, "");
  assert.equal(client.guestCredential(), replacement);
});

test("a network failure keeps the stored guest session", async () => {
  const store = createMemoryGuestSessionStore();
  store.write({ credential, sessionId: "guest-1", idempotencyKey: "guest-key-1" });
  const client = createPlayerAuthClient(
    "http://127.0.0.1:9",
    () => Promise.reject(new Error(credential)),
    store,
  );
  const current = await client.ensureGuest();
  assert.equal(current.ok, false);
  if (!current.ok) {
    assert.equal(current.message.includes(credential), false);
  }
  assert.equal(client.guestCredential(), credential);
  assert.equal(store.read()?.sessionId, "guest-1");
});

test("guest creation retries the same idempotency key and rotates it after a lost credential", async () => {
  const calls: Recorded[] = [];
  const client = createPlayerAuthClient(
    "http://127.0.0.1:9",
    script(calls, [
      json(
        { ok: false, error: { code: "unavailable", message: "Authentication is unavailable." } },
        503,
      ),
      json(
        {
          ok: false,
          error: {
            code: "conflict",
            message: "The guest credential was already issued and cannot be recovered.",
          },
        },
        409,
      ),
      json(guestBody(credential, "guest-2"), 201),
    ]),
  );
  const failed = await client.createGuest();
  assert.equal(failed.ok, false);
  const recovered = await client.createGuest();
  assert.equal(recovered.ok, true);
  assert.equal(calls[0]?.headers["idempotency-key"], calls[1]?.headers["idempotency-key"]);
  assert.equal(
    calls[1]?.headers["idempotency-key"] === calls[2]?.headers["idempotency-key"],
    false,
  );
  assert.equal(calls[2]?.body, "{}");
  assert.equal(JSON.stringify(calls[2]?.body).includes("guest-2"), false);
});

test("guest progress comes from the server payload and ignores extra score fields", () => {
  const parsed = readGuestProgress({
    profile: { kind: "guest", status: "active" },
    progress: {
      seasonPoints: 40,
      achievementIds: ["first-clear"],
      completedChallengeIds: ["mango"],
      score: 999,
    },
  });
  assert.ok(parsed !== null);
  if (parsed === null) {
    return;
  }
  const summary = guestProgressSummary(parsed);
  assert.equal(summary.points, "40");
  assert.equal(summary.completed, "1 game cleared.");
  assert.equal(summary.achievements, "first-clear");
  assert.equal(JSON.stringify(summary).includes("999"), false);
  assert.equal(JSON.stringify(summary).includes("Ananya"), false);
  assert.equal(JSON.stringify(summary).includes("+85"), false);
  const empty = guestProgressSummary({
    profile: { kind: "guest", status: "active" },
    progress: { seasonPoints: 0, achievementIds: [], completedChallengeIds: [] },
  });
  assert.equal(empty.points, "0");
  assert.equal(empty.completed, "No games cleared.");
  assert.equal(empty.achievements, "No achievements.");
  assert.equal(readGuestProgress({ progress: { seasonPoints: -1 } }), null);
});

test("guest challenge calls use the server award and never send a score", async () => {
  const calls: Recorded[] = [];
  const store = createMemoryGuestSessionStore();
  store.write({ credential, sessionId: "guest-1", idempotencyKey: "guest-key-1" });
  const challenge = {
    id: "content_dev",
    zone: "puzzle",
    version: 1,
    publication: "published",
    title: "DEV test",
    answerId: "pencil",
  };
  const guestCurrent = () => json({ ok: true, data: { id: "guest-1", status: "active" } });
  const client = createPlayerAuthClient(
    "http://127.0.0.1:9",
    script(calls, [
      guestCurrent(),
      json({ ok: true, data: { items: [challenge], nextCursor: null, continuation: "end" } }),
      guestCurrent(),
      json({ ok: true, data: challenge }),
      guestCurrent(),
      json(
        {
          ok: true,
          data: { session: sessionBody("attempt-1", "in_progress", 0), award: null },
        },
        201,
      ),
      guestCurrent(),
      json({
        ok: true,
        data: { session: sessionBody("attempt-1", "solved", 0), award: null },
      }),
      guestCurrent(),
      json({
        ok: true,
        data: {
          session: sessionBody("attempt-1", "completed", 0),
          award: { finalScore: 100, eligible: true },
        },
      }),
    ]),
    store,
  );
  const listed = await client.listPublishedChallenges("puzzle");
  assert.equal(listed.ok && listed.data[0]?.title, "DEV test");
  assert.equal(JSON.stringify(listed).includes("pencil"), false);
  const opened = await client.readPublishedChallenge("content_dev");
  assert.equal(opened.ok && opened.data.id, "content_dev");
  const started = await client.startChallenge("content_dev");
  assert.equal(started.ok && started.data.points, null);
  const answered = await client.submitChallengeAnswer("attempt-1", "pencil");
  assert.equal(answered.ok && answered.data.phase, "solved");
  const completed = await client.completeChallenge("attempt-1");
  assert.equal(completed.ok && completed.data.points, 100);
  assert.equal(
    calls.every((call) => call.authorization === `Guest ${credential}`),
    true,
  );
  const catalogue = calls.find((call) => call.url.endsWith("/challenges?zone=puzzle"));
  const startedCall = calls.find(
    (call) => call.method === "POST" && call.url.endsWith("/challenge-sessions"),
  );
  const answerCall = calls.find((call) => call.url.endsWith("/answers"));
  const completeCall = calls.find((call) => call.url.endsWith("/complete"));
  assert.equal(catalogue?.method, "GET");
  assert.deepEqual(JSON.parse(startedCall?.body ?? "{}"), {
    challengeId: "content_dev",
    mode: "ranked",
  });
  const answer = JSON.parse(answerCall?.body ?? "{}") as Record<string, unknown>;
  assert.equal(answer["answerId"], "pencil");
  assert.equal(answer["idempotencyKey"], answerCall?.headers["idempotency-key"]);
  const completion = JSON.parse(completeCall?.body ?? "{}") as Record<string, unknown>;
  assert.deepEqual(Object.keys(completion), ["idempotencyKey"]);
  assert.equal(completion["idempotencyKey"], completeCall?.headers["idempotency-key"]);
  assert.equal(
    calls.some((call) => /finalScore|score|points/.test(call.body)),
    false,
  );
  const fractional = createPlayerAuthClient(
    "http://127.0.0.1:9",
    script(calls, [
      json({ ok: true, data: { id: "guest-1", status: "active" } }),
      json({
        ok: true,
        data: {
          session: sessionBody("attempt-1", "completed", 0),
          award: { finalScore: 10.5 },
        },
      }),
    ]),
    store,
  );
  const rejected = await fractional.completeChallenge("attempt-1");
  assert.equal(rejected.ok, false);
});

test("signed-in play uses the bearer, and replay does not send a score", async () => {
  const calls: Recorded[] = [];
  const accounts = createMemoryAccountSessionStore();
  const client = createPlayerAuthClient(
    "http://127.0.0.1:9",
    script(calls, [
      json({
        ok: true,
        data: { accessToken: "player-token", expiresIn: 3600, tokenType: "Bearer" },
      }),
      json(
        {
          ok: true,
          data: { session: sessionBody("attempt-1", "in_progress", 0, 0), award: null },
        },
        201,
      ),
      json({
        ok: true,
        data: { session: sessionBody("attempt-1", "in_progress", 0, 1), award: null },
      }),
      json({
        ok: true,
        data: { session: sessionBody("attempt-1", "in_progress", 1, 1), award: null },
      }),
      json({
        ok: true,
        data: { session: sessionBody("attempt-1", "solved", 1, 1), award: null },
      }),
      json({
        ok: true,
        data: {
          session: sessionBody("attempt-1", "completed", 1, 1),
          award: { finalScore: 80, eligible: true },
        },
      }),
      json(
        {
          ok: true,
          data: { session: sessionBody("attempt-2", "in_progress", 0, 0), award: null },
        },
        201,
      ),
      json({
        ok: true,
        data: {
          session: sessionBody("attempt-2", "revealed", 0, 0),
          award: { finalScore: 0, eligible: false },
        },
      }),
    ]),
    createMemoryGuestSessionStore(),
    accounts,
  );
  const signedIn = await client.signIn({
    email: "player@example.com",
    password: "password-password",
  });
  assert.equal(signedIn.ok, true);
  const started = await client.startChallenge("content_lantern");
  assert.equal(started.ok && started.data.hintsUsed, 0);
  const hinted = await client.useChallengeHint("attempt-1");
  assert.equal(hinted.ok && hinted.data.hintsUsed, 1);
  const missed = await client.submitChallengeAnswer("attempt-1", "south");
  assert.equal(missed.ok && missed.data.phase, "in_progress");
  assert.equal(missed.ok && missed.data.incorrectCount, 1);
  const solved = await client.submitChallengeAnswer("attempt-1", "north");
  assert.equal(solved.ok && solved.data.phase, "solved");
  const completed = await client.completeChallenge("attempt-1");
  assert.equal(completed.ok && completed.data.points, 80);
  const replay = await client.startChallenge("content_lantern", "replay");
  assert.equal(replay.ok && replay.data.sessionId, "attempt-2");
  const revealed = await client.revealChallenge("attempt-2");
  assert.equal(revealed.ok && revealed.data.phase, "revealed");
  assert.equal(revealed.ok && revealed.data.points, 0);
  const playCalls = calls.filter((call) => call.url.includes("/challenge-sessions"));
  assert.equal(
    playCalls.every((call) => call.authorization === "Bearer player-token"),
    true,
  );
  assert.equal(
    playCalls.some((call) => call.authorization?.startsWith("Guest ") === true),
    false,
  );
  assert.equal(
    playCalls.some((call) => /finalScore|score|points/.test(call.body)),
    false,
  );
  const replayCall = playCalls.find((call) => call.body.includes("replay"));
  assert.equal(JSON.parse(replayCall?.body ?? "{}").mode, "replay");
  const hintCall = playCalls.find((call) => call.url.endsWith("/hints"));
  const hintBody = JSON.parse(hintCall?.body ?? "{}") as Record<string, unknown>;
  assert.deepEqual(Object.keys(hintBody), ["idempotencyKey"]);
  assert.equal(hintBody["idempotencyKey"], hintCall?.headers["idempotency-key"]);
  const restored = createPlayerAuthClient(
    "http://127.0.0.1:9",
    script(calls, []),
    createMemoryGuestSessionStore(),
    accounts,
  );
  assert.equal(restored.accessToken(), "player-token");
});

interface Recorded {
  url: string;
  method: string;
  authorization: string | null;
  body: string;
  headers: Record<string, string>;
}

function guestBody(secret: string, id: string) {
  return { ok: true, data: { credential: secret, session: { id } } };
}

function progressBody(points: number, completed: readonly string[]) {
  return {
    ok: true,
    data: {
      profile: { kind: "guest", status: "active" },
      progress: { seasonPoints: points, achievementIds: [], completedChallengeIds: completed },
    },
  };
}

function script(calls: Recorded[], responses: Response[]): typeof fetch {
  return (input, init) => {
    calls.push(record(input, init));
    const next = responses.shift();
    return Promise.resolve(
      next ??
        json({
          ok: false,
          error: { code: "unavailable", message: "Authentication is unavailable." },
        }),
    );
  };
}

function record(input: Parameters<typeof fetch>[0], init: Parameters<typeof fetch>[1]): Recorded {
  const headers = init?.headers;
  const bag: Record<string, string> = {};
  if (
    headers !== undefined &&
    headers !== null &&
    typeof headers === "object" &&
    !Array.isArray(headers)
  ) {
    for (const [key, value] of Object.entries(headers)) {
      if (typeof value === "string") {
        bag[key.toLowerCase()] = value;
      }
    }
  }
  return {
    url: String(input),
    method: init?.method ?? "GET",
    authorization: bag["authorization"] ?? null,
    body: typeof init?.body === "string" ? init.body : "",
    headers: bag,
  };
}

function sessionBody(id: string, phase: string, incorrectCount: number, hintsUsed = 0) {
  return { id, phase, incorrectCount, hintsUsed };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
