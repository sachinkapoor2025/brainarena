import assert from "node:assert/strict";
import { test } from "node:test";
import {
  accountProgressSummary,
  createMemoryAccountSessionStore,
  createMemoryGuestSessionStore,
  createPlayerAuthClient,
} from "./player-auth-client.ts";

const password = "horse-battery-staple";

test("the auth client stores an access token and clears it on sign-out", async () => {
  const calls: { url: string; authorization: string | null; body: string }[] = [];
  const client = createPlayerAuthClient(
    "http://127.0.0.1:9/",
    fakeFetch(calls, [
      { ok: true, data: { verificationRequired: true } },
      { ok: true, data: { confirmed: true } },
      {
        ok: true,
        data: { accessToken: "access-token-value", expiresIn: 3600, tokenType: "Bearer" },
      },
      { ok: true, data: { signedOut: true, refreshRevocation: "not_connected" } },
    ]),
  );
  const created = await client.signUp({ email: "ada@example.com", password });
  assert.deepEqual(created, { ok: true, data: { verificationRequired: true } });
  const confirmed = await client.confirm({ email: "ada@example.com", code: "123456" });
  assert.equal(confirmed.ok, true);
  assert.equal(client.accessToken(), null);
  const signed = await client.signIn({ email: "ada@example.com", password });
  assert.equal(signed.ok, true);
  assert.equal(client.accessToken(), "access-token-value");
  assert.equal(calls[2]?.authorization, null);
  assert.equal(calls[2]?.body.includes(password), true);
  const signedOut = await client.signOut();
  assert.equal(signedOut.ok, true);
  assert.equal(client.accessToken(), null);
  assert.equal(calls[3]?.authorization, "Bearer access-token-value");
  assert.equal(JSON.stringify(signedOut).includes(password), false);
  assert.equal(JSON.stringify(signedOut).includes("access-token-value"), false);
});

test("sign-out clears the local token when the request fails", async () => {
  const held = createPlayerAuthClient(
    "http://127.0.0.1:9",
    sequence([
      json({
        ok: true,
        data: { accessToken: "access-token-value", expiresIn: 60, tokenType: "Bearer" },
      }),
      Promise.reject(new Error(`provider ${password}`)),
    ]),
  );
  await held.signIn({ email: "ada@example.com", password });
  const signedOut = await held.signOut();
  assert.equal(signedOut.ok, false);
  if (!signedOut.ok) {
    assert.equal(signedOut.message, "Authentication is unavailable.");
    assert.equal(signedOut.message.includes(password), false);
  }
  assert.equal(held.accessToken(), null);
});

test("push registration is sent only for a signed-in player and can be retried", async () => {
  const calls: { url: string; authorization: string | null; body: string }[] = [];
  const client = createPlayerAuthClient(
    "http://127.0.0.1:9",
    fakeFetch(calls, [
      {
        ok: true,
        data: { accessToken: "access-token-value", expiresIn: 3600, tokenType: "Bearer" },
      },
      {
        ok: false,
        error: { code: "unavailable", message: "The device was not stored." },
      },
      {
        ok: true,
        data: { platform: "android", status: "active", updatedAt: "2026-06-01T12:00:00.000Z" },
      },
    ]),
  );
  const signedOut = await client.registerPushDevice({
    platform: "android",
    pushToken: "ExponentPushToken[device]",
  });
  assert.equal(signedOut.ok, false);
  assert.equal(calls.length, 0);
  await client.signIn({ email: "ada@example.com", password });
  const failed = await client.registerPushDevice({
    platform: "android",
    pushToken: "ExponentPushToken[device]",
  });
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.equal(failed.message, "The device was not stored.");
  }
  const registered = await client.registerPushDevice({
    platform: "web",
    pushToken: "ExponentPushToken[device]",
  });
  assert.equal(registered.ok, true);
  const first = calls[1];
  const second = calls[2];
  assert.equal(first?.url, "http://127.0.0.1:9/players/me/push-devices");
  assert.equal(first?.authorization, "Bearer access-token-value");
  assert.equal(first?.body.includes("playerId"), false);
  assert.equal(second?.body.includes("ExponentPushToken[device]"), true);
  assert.equal(first?.body === second?.body, false);
});

test("an unverified sign-in does not keep a token", async () => {
  const client = createPlayerAuthClient(
    "http://127.0.0.1:9",
    fakeFetch(
      [],
      [
        {
          ok: false,
          error: {
            code: "verification_required",
            message: "Verify the email address before signing in.",
          },
        },
      ],
    ),
  );
  const result = await client.signIn({ email: "ada@example.com", password });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, "verification_required");
    assert.equal(result.message.includes(password), false);
  }
  assert.equal(client.accessToken(), null);
});

test("a refreshed client restores the access token and reads server progress", async () => {
  const account = createMemoryAccountSessionStore();
  const calls: { url: string; authorization: string | null; body: string }[] = [];
  const signed = createPlayerAuthClient(
    "http://127.0.0.1:9",
    fakeFetch(calls, [
      {
        ok: true,
        data: { accessToken: "access-token-value", expiresIn: 3600, tokenType: "Bearer" },
      },
    ]),
    createMemoryGuestSessionStore(),
    account,
  );
  await signed.signIn({ email: "ada@example.com", password });
  const restored = createPlayerAuthClient(
    "http://127.0.0.1:9",
    fakeFetch(calls, [
      {
        ok: true,
        data: {
          recorded: true,
          overall: { points: 100, completedCount: 1, mastery: "unconfigured" },
          achievementIds: ["first-clear"],
        },
      },
      {
        ok: true,
        data: {
          items: [
            {
              definitionId: "first-clear",
              playerId: "player-1",
              awardedAt: "2026-06-01T00:00:00.000Z",
              source: "server",
            },
          ],
        },
      },
    ]),
    createMemoryGuestSessionStore(),
    account,
  );
  assert.equal(restored.accessToken(), "access-token-value");
  const progress = await restored.readAccountProgress();
  assert.equal(progress.ok, true);
  if (progress.ok) {
    assert.equal(progress.data.points, 100);
    assert.deepEqual(progress.data.achievementIds, ["first-clear"]);
    assert.equal(accountProgressSummary(progress.data).points, "100");
    assert.equal(JSON.stringify(progress).includes("player-1"), false);
  }
  assert.equal(calls.at(-2)?.authorization, "Bearer access-token-value");
  assert.equal(calls.at(-1)?.url.endsWith("/players/me/achievements"), true);
  assert.equal(
    calls.some((call) => call.body.includes("finalScore")),
    false,
  );
  const rejected = createPlayerAuthClient(
    "http://127.0.0.1:9",
    () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            ok: false,
            error: { code: "unauthenticated", message: "The access token is not valid." },
          }),
          { status: 401, headers: { "content-type": "application/json" } },
        ),
      ),
    createMemoryGuestSessionStore(),
    account,
  );
  const failed = await rejected.readAccountProgress();
  assert.equal(failed.ok, false);
  assert.equal(rejected.accessToken(), null);
  assert.equal(account.read(), null);
});

function fakeFetch(
  calls: { url: string; authorization: string | null; body: string }[],
  responses: unknown[],
): typeof fetch {
  return (input, init) => {
    calls.push({
      url: String(input),
      authorization: header(init?.headers, "authorization"),
      body: typeof init?.body === "string" ? init.body : "",
    });
    const next = responses.shift();
    return Promise.resolve(
      json(
        next ?? {
          ok: false,
          error: { code: "unavailable", message: "Authentication is unavailable." },
        },
      ),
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

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: isRecord(body) && body["ok"] === false ? 400 : 200,
    headers: { "content-type": "application/json" },
  });
}

function header(headers: unknown, name: string): string | null {
  if (!isRecord(headers)) {
    return null;
  }
  const value = headers[name] ?? headers[name.toLowerCase()];
  return typeof value === "string" ? value : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
