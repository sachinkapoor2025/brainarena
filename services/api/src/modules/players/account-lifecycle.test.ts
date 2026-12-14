import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultPrivacy,
  newRegisteredAccount,
  transitionAccount,
  type AccountEvent,
} from "./account-lifecycle.js";

const later = "2026-12-25T00:00:00.000Z";

function apply(events: readonly AccountEvent[]) {
  let state = newRegisteredAccount();
  for (const event of events) {
    const next = transitionAccount(state, event);
    assert.equal(next.ok, true);
    if (next.ok) {
      state = next.state;
    }
  }
  return state;
}

test("registration waits for email verification before the account is active", () => {
  const created = newRegisteredAccount();
  assert.equal(created.status, "pending_verification");
  const active = apply([{ type: "verify_email" }]);
  assert.equal(active.status, "active");
  assert.equal(
    transitionAccount(created, { type: "request_deletion", graceEndsAt: later }).ok,
    false,
  );
});

test("players aged 15 to 17 start with public visibility off", () => {
  assert.equal(defaultPrivacy("15-17").worldLeaderboardVisibility, false);
  assert.equal(defaultPrivacy("15-17").showRegisteredCountry, false);
  assert.equal(defaultPrivacy("18+").worldLeaderboardVisibility, true);
});

test("deletion waits for the server grace deadline and a retry does not move it", () => {
  const grace = "2026-12-25T00:00:00.000Z";
  const state = apply([{ type: "verify_email" }, { type: "request_deletion", graceEndsAt: grace }]);
  assert.equal(state.status, "deletion_grace");
  const retry = transitionAccount(state, {
    type: "request_deletion",
    graceEndsAt: "2027-01-01T00:00:00.000Z",
  });
  assert.equal(retry.ok, true);
  if (retry.ok) {
    assert.equal(retry.state.graceEndsAt, grace);
  }
  const early = transitionAccount(state, {
    type: "finalize_deletion",
    at: "2026-12-24T23:59:59.000Z",
  });
  assert.deepEqual(early, { ok: false, code: "grace_period_open" });
  const done = transitionAccount(state, { type: "finalize_deletion", at: grace });
  assert.equal(done.ok, true);
  if (done.ok) {
    assert.equal(done.state.status, "deleted");
    assert.equal(done.state.publicProfileVisible, false);
    assert.equal(done.state.sessionsRevoked, true);
  }
  assert.equal(transitionAccount(done.ok ? done.state : state, { type: "verify_email" }).ok, false);
});

test("cancellation during the grace period restores the account", () => {
  const state = apply([
    { type: "verify_email" },
    { type: "request_deletion", graceEndsAt: "2026-12-25T00:00:00.000Z" },
    { type: "cancel_deletion" },
  ]);
  assert.equal(state.status, "active");
  assert.equal(state.graceEndsAt, null);
  assert.equal(state.sessionsRevoked, false);
  const again = transitionAccount(state, { type: "cancel_deletion" });
  assert.equal(again.ok, true);
  if (again.ok) {
    assert.equal(again.state.status, "active");
  }
});

test("restriction and suspension return to active only through their own events", () => {
  const restricted = apply([{ type: "verify_email" }, { type: "restrict" }]);
  assert.equal(restricted.status, "restricted");
  const suspended = transitionAccount(restricted, { type: "suspend" });
  assert.equal(suspended.ok && suspended.state.status, "suspended");
  if (!suspended.ok) {
    return;
  }
  const restored = transitionAccount(suspended.state, { type: "reinstate" });
  assert.equal(restored.ok && restored.state.status, "active");
});
