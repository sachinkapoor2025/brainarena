import assert from "node:assert/strict";
import { test } from "node:test";
import {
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
  assert.equal(summary.completed, "mango");
  assert.equal(summary.achievements, "first-clear");
  assert.equal(JSON.stringify(summary).includes("999"), false);
  assert.equal(JSON.stringify(summary).includes("Ananya"), false);
  assert.equal(JSON.stringify(summary).includes("+85"), false);
  const empty = guestProgressSummary({
    profile: { kind: "guest", status: "active" },
    progress: { seasonPoints: 0, achievementIds: [], completedChallengeIds: [] },
  });
  assert.equal(empty.points, "0");
  assert.equal(empty.completed, "No challenges completed.");
  assert.equal(empty.achievements, "No achievements.");
  assert.equal(readGuestProgress({ progress: { seasonPoints: -1 } }), null);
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

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}
