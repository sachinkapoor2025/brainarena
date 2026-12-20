import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryAdapters } from "../../adapters/memory.js";
import { disconnectedCognitoRefreshSessionPort } from "../../auth/cognito-refresh-revocation.js";
import { createMemoryPlayerDirectory, type PlayerDirectory } from "../../auth/player-directory.js";
import { systemClock } from "../clock.js";
import { createDeviceSessionService } from "../players/device-session-service.js";
import { createPlayerAuthService } from "./player-auth-service.js";

const password = "horse-battery-staple";
const replacement = "horse-battery-stable";

test("registration, verification, sign-in, and recovery stay on the directory", async () => {
  const directory = createMemoryPlayerDirectory({
    issue(input) {
      return { accessToken: `token-${input.subject}`, expiresIn: 3600 };
    },
  });
  const auth = service(directory);
  const invalid = await auth.signUp({ email: "not-an-email", password });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert.equal(invalid.code, "validation_error");
    assert.equal(invalid.message.includes(password), false);
  }
  const created = await auth.signUp({ email: "Ada@Example.com", password });
  assert.deepEqual(created, { ok: true, data: { verificationRequired: true } });
  const named = await auth.signUp({
    email: "nitin@example.com",
    password,
    name: "Nitin Bhatt",
  });
  assert.deepEqual(named, created);
  const roleRejected = await auth.signUp({
    email: "role@example.com",
    password,
    role: "super_admin",
  });
  assert.equal(roleRejected.ok, false);
  const duplicate = await auth.signUp({ email: "ada@example.com", password: replacement });
  assert.deepEqual(duplicate, created);
  const early = await auth.signIn({ email: "ada@example.com", password });
  assert.equal(early.ok, false);
  if (!early.ok) {
    assert.equal(early.code, "verification_required");
    assert.equal(JSON.stringify(early).includes("accessToken"), false);
  }
  const wrongCode = await auth.confirm({ email: "ada@example.com", code: "000000" });
  assert.equal(wrongCode.ok, false);
  const code = directory.testing.confirmationCode("ada@example.com");
  assert.ok(code !== null);
  const confirmed = await auth.confirm({ email: "ada@example.com", code });
  assert.deepEqual(confirmed, { ok: true, data: { confirmed: true } });
  const unknown = await auth.signIn({ email: "missing@example.com", password });
  const mismatch = await auth.signIn({ email: "ada@example.com", password: replacement });
  assert.equal(unknown.ok, false);
  assert.equal(mismatch.ok, false);
  if (!unknown.ok && !mismatch.ok) {
    assert.equal(unknown.message, mismatch.message);
    assert.equal(unknown.code, "unauthenticated");
  }
  const signed = await auth.signIn({ email: "ada@example.com", password });
  assert.equal(signed.ok, true);
  if (signed.ok) {
    assert.equal(signed.data.tokenType, "Bearer");
    assert.equal(signed.data.accessToken.startsWith("token-mem_"), true);
    assert.equal(JSON.stringify(signed).includes(password), false);
  }
  const forgot = await auth.forgotPassword({ email: "missing@example.com" });
  const known = await auth.forgotPassword({ email: "ada@example.com" });
  assert.deepEqual(forgot, { ok: true, data: { accepted: true } });
  assert.deepEqual(known, forgot);
  const badRecovery = await auth.confirmForgotPassword({
    email: "ada@example.com",
    code: "000000",
    password: replacement,
  });
  assert.equal(badRecovery.ok, false);
  if (!badRecovery.ok) {
    assert.equal(badRecovery.message, "The code is not valid.");
    assert.equal(JSON.stringify(badRecovery).includes(replacement), false);
  }
  const recovery = directory.testing.recoveryCode("ada@example.com");
  assert.ok(recovery !== null);
  const reset = await auth.confirmForgotPassword({
    email: "ada@example.com",
    code: recovery,
    password: replacement,
  });
  assert.deepEqual(reset, { ok: true, data: { confirmed: true } });
  const oldPassword = await auth.signIn({ email: "ada@example.com", password });
  const newPassword = await auth.signIn({ email: "ada@example.com", password: replacement });
  assert.equal(oldPassword.ok, false);
  assert.equal(newPassword.ok, true);
  assert.equal(JSON.stringify(directory).includes(password), false);
  assert.equal(JSON.stringify(directory).includes(replacement), false);
  assert.equal(JSON.stringify(directory).includes(recovery), false);
});

test("a missing directory fails closed and does not echo the password", async () => {
  const auth = service(null);
  const signed = await auth.signIn({ email: "ada@example.com", password });
  assert.equal(signed.ok, false);
  if (!signed.ok) {
    assert.equal(signed.code, "policy_unconfigured");
    assert.equal(signed.message, "Authentication is not configured.");
    assert.equal(signed.message.includes(password), false);
  }
});

test("sign-out clears a missing application session without a refresh connection", async () => {
  const directory = createMemoryPlayerDirectory({
    issue() {
      return { accessToken: "token", expiresIn: 60 };
    },
  });
  let remote = 0;
  const auth = service({
    ...directory,
    async globalSignOut() {
      remote += 1;
      return { ok: false, code: "unavailable" };
    },
  });
  const signedOut = await auth.signOut({
    identity: { subject: "subject-1", emailVerified: true, originJti: "origin-1" },
    accessToken: "token",
  });
  assert.deepEqual(signedOut, {
    ok: true,
    data: { signedOut: true, refreshRevocation: "not_connected" },
  });
  assert.equal(remote, 1);
  assert.equal(JSON.stringify(signedOut).includes("token"), false);
});

function service(directory: PlayerDirectory | null) {
  const adapters = createMemoryAdapters();
  return createPlayerAuthService({
    directory,
    deviceSessions: createDeviceSessionService({
      players: adapters.players,
      devices: adapters.devices,
      audit: adapters.audit,
      clock: systemClock,
      cognito: disconnectedCognitoRefreshSessionPort(),
    }),
  });
}
