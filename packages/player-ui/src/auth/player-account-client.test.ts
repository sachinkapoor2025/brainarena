import assert from "node:assert/strict";
import { test } from "node:test";
import { createPlayerAuthClient } from "./player-auth-client.ts";

const password = "horse-battery-staple";
const credential = "gst-secret-value";

test("profile creation retries the same request and keeps the access token", async () => {
  const calls: Recorded[] = [];
  const client = createPlayerAuthClient(
    "http://127.0.0.1:9",
    script(calls, [
      json({
        ok: true,
        data: { accessToken: "access-token-value", expiresIn: 3600, tokenType: "Bearer" },
      }),
      json(
        { ok: false, error: { code: "unavailable", message: "Authentication is unavailable." } },
        503,
      ),
      json({
        ok: true,
        data: profile("player-1"),
      }),
    ]),
  );
  await client.signIn({ email: "ada@example.com", password });
  const failed = await client.createProfile(profileInput());
  assert.equal(failed.ok, false);
  assert.equal(client.accessToken(), "access-token-value");
  const created = await client.createProfile(profileInput());
  assert.equal(created.ok, true);
  if (created.ok) {
    assert.equal(created.data.playerId, "player-1");
    assert.equal(created.data.countryCode, "IN");
  }
  const first = calls[1];
  const second = calls[2];
  assert.equal(first?.method, "POST");
  assert.equal(first?.url.endsWith("/players"), true);
  assert.equal(first?.authorization, "Bearer access-token-value");
  assert.equal(first?.headers["idempotency-key"], second?.headers["idempotency-key"]);
  const body = JSON.parse(first?.body ?? "{}") as Record<string, unknown>;
  assert.equal(body["displayName"], "Ada");
  assert.equal(body["ageCategory"], "15-17");
  assert.equal(body["countryCode"], "IN");
  assert.equal(body["guestSessionId"], null);
  assert.equal("playerId" in body, false);
  assert.equal("role" in body, false);
  assert.equal("sub" in body, false);
  assert.equal("email" in body, false);
  assert.equal(JSON.stringify(failed).includes(password), false);
  assert.equal(client.accessToken(), "access-token-value");
});

test("an existing profile is reused after a conflict", async () => {
  const calls: Recorded[] = [];
  const client = createPlayerAuthClient(
    "http://127.0.0.1:9",
    script(calls, [
      json({
        ok: true,
        data: { accessToken: "access-token-value", expiresIn: 60, tokenType: "Bearer" },
      }),
      json(
        {
          ok: false,
          error: {
            code: "conflict",
            message: "This Cognito identity already has a player profile.",
          },
        },
        409,
      ),
      json({ ok: true, data: profile("player-existing") }),
    ]),
  );
  await client.signIn({ email: "ada@example.com", password });
  const result = await client.createProfile(profileInput());
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.playerId, "player-existing");
  }
  assert.equal(calls[2]?.method, "GET");
  assert.equal(calls[2]?.url.endsWith("/players/me"), true);
  assert.equal(client.accessToken(), "access-token-value");
  assert.equal(JSON.stringify(result).includes("attacker"), false);
});

test("the guest credential stays in memory and merge does not send a player id", async () => {
  const calls: Recorded[] = [];
  const client = createPlayerAuthClient(
    "http://127.0.0.1:9",
    script(calls, [
      json({ ok: true, data: { credential, session: { id: "guest-1" } } }, 201),
      json({
        ok: true,
        data: { accessToken: "access-token-value", expiresIn: 60, tokenType: "Bearer" },
      }),
      json({ ok: true, data: { pointsApplied: 25, points: 25, achievementIds: ["badge"] } }),
      json({ ok: true, data: { pointsApplied: 0, points: 25, achievementIds: ["badge"] } }),
      json(
        { ok: false, error: { code: "session_expired", message: "The guest session is expired." } },
        401,
      ),
      json(
        {
          ok: false,
          error: {
            code: "conflict",
            message: "This guest session was merged into another account.",
          },
        },
        409,
      ),
    ]),
  );
  const guest = await client.createGuest();
  assert.equal(guest.ok, true);
  if (guest.ok) {
    assert.equal(guest.data.sessionId, "guest-1");
    assert.equal(JSON.stringify(guest).includes(credential), false);
  }
  assert.equal(client.guestCredential(), credential);
  const repeat = await client.createGuest();
  assert.equal(repeat.ok, true);
  assert.equal(calls.length, 1);
  await client.signIn({ email: "ada@example.com", password });
  const merged = await client.mergeGuest();
  assert.equal(merged.ok, true);
  const mergeCall = calls[2];
  assert.equal(mergeCall?.headers["guest-credential"], credential);
  assert.equal(mergeCall?.authorization, "Bearer access-token-value");
  const mergeBody = JSON.parse(mergeCall?.body ?? "{}") as Record<string, unknown>;
  assert.deepEqual(Object.keys(mergeBody), ["idempotencyKey"]);
  const again = await client.mergeGuest();
  assert.equal(again.ok, true);
  if (again.ok) {
    assert.equal(again.data.pointsApplied, 0);
  }
  assert.equal(calls[2]?.headers["idempotency-key"], calls[3]?.headers["idempotency-key"]);
  const expired = await client.mergeGuest();
  assert.equal(expired.ok, false);
  if (!expired.ok) {
    assert.equal(expired.code, "session_expired");
  }
  const mismatch = await client.mergeGuest();
  assert.equal(mismatch.ok, false);
  if (!mismatch.ok) {
    assert.equal(mismatch.code, "conflict");
    assert.equal(mismatch.message.includes(credential), false);
  }
  assert.equal(client.guestCredential(), credential);
  assert.equal(client.accessToken(), "access-token-value");
  await client.signOut();
  assert.equal(client.accessToken(), null);
  assert.equal(client.guestCredential(), credential);
});

test("a failed merge leaves the token and guest credential in place", async () => {
  const client = createPlayerAuthClient(
    "http://127.0.0.1:9",
    sequence([
      json({ ok: true, data: { credential, session: { id: "guest-1" } } }, 201),
      json({
        ok: true,
        data: { accessToken: "access-token-value", expiresIn: 60, tokenType: "Bearer" },
      }),
      Promise.reject(new Error(password)),
    ]),
  );
  await client.createGuest();
  await client.signIn({ email: "ada@example.com", password });
  const merged = await client.mergeGuest();
  assert.equal(merged.ok, false);
  if (!merged.ok) {
    assert.equal(merged.message, "Authentication is unavailable.");
    assert.equal(merged.message.includes(password), false);
    assert.equal(merged.message.includes(credential), false);
  }
  assert.equal(client.accessToken(), "access-token-value");
  assert.equal(client.guestCredential(), credential);
});

interface Recorded {
  url: string;
  method: string;
  authorization: string | null;
  body: string;
  headers: Record<string, string>;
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

function sequence(responses: Array<Response | Promise<Response>>): typeof fetch {
  return () => {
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

function profile(playerId: string) {
  return {
    playerId,
    displayName: "Ada",
    ageCategory: "15-17",
    countryCode: "IN",
    emailVerified: true,
    status: "active",
  };
}

function profileInput() {
  return {
    displayName: "Ada",
    ageCategory: "15-17" as const,
    countryCode: "in",
    guestSessionId: null,
  };
}
