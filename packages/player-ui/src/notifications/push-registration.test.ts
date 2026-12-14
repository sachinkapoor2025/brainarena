import assert from "node:assert/strict";
import { test } from "node:test";
import { settlePushRegistration } from "./push-registration.ts";
import type { PushRegistrationSource } from "./push-registration.ts";

const token = "ExponentPushToken[client-device]";

test("registration waits for an authenticated grant and can be retried", async () => {
  const calls: string[] = [];
  const source = fakeSource("granted", token);
  const signedOut = await settlePushRegistration({
    authenticated: false,
    source,
    register: async (body) => {
      calls.push(body.pushToken);
      return { ok: true };
    },
  });
  assert.equal(signedOut.status, "unauthenticated");
  assert.equal(calls.length, 0);
  const denied = await settlePushRegistration({
    authenticated: true,
    source: fakeSource("denied", token),
    register: async (body) => {
      calls.push(body.pushToken);
      return { ok: true };
    },
  });
  assert.equal(denied.status, "denied");
  const unsupported = await settlePushRegistration({
    authenticated: true,
    source: fakeSource("unsupported", null),
    register: async (body) => {
      calls.push(body.pushToken);
      return { ok: true };
    },
  });
  assert.equal(unsupported.status, "unsupported");
  assert.equal(calls.length, 0);
  const missing = await settlePushRegistration({
    authenticated: true,
    source: fakeSource("granted", null),
    register: async () => ({ ok: true }),
  });
  assert.equal(missing.status, "failed");
  const rejected = await settlePushRegistration({
    authenticated: true,
    source,
    register: async () => ({ ok: false, message: "The device was not stored." }),
  });
  assert.equal(rejected.status, "failed");
  if (rejected.status === "failed") {
    assert.equal(rejected.message, "The device was not stored.");
  }
  const registered = await settlePushRegistration({
    authenticated: true,
    source,
    register: async (body) => {
      calls.push(body.pushToken);
      return { ok: true };
    },
  });
  assert.equal(registered.status, "registered");
  assert.deepEqual(calls, [token]);
});

function fakeSource(
  permission: "granted" | "denied" | "unsupported",
  deviceToken: string | null,
): PushRegistrationSource {
  return {
    platform: "android",
    permission: () => Promise.resolve(permission),
    token: () => Promise.resolve(deviceToken),
  };
}
