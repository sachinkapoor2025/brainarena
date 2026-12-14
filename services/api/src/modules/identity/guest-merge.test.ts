import assert from "node:assert/strict";
import test from "node:test";
import { applyGuestMerge, classifyIdempotency, initialMergeState } from "./guest-merge.js";
import { guestSessionExpired, renewGuestToken } from "./session-policy.js";

const transfer = {
  sessionKind: "server-issued" as const,
  expired: false,
  idempotencyKey: "merge-key-1",
  points: 85,
  achievementIds: ["first-clear"],
};

test("a client-generated guest identity is not authoritative", () => {
  const result = applyGuestMerge(initialMergeState(), {
    ...transfer,
    sessionKind: "client-generated",
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, "client_identity_rejected");
    assert.equal(result.pointsApplied, 0);
    assert.equal(result.state.points, 0);
  }
});

test("an expired guest session blocks the merge", () => {
  const result = applyGuestMerge(initialMergeState(), { ...transfer, expired: true });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, "session_expired");
    assert.equal(result.state.status, "blocked_expired");
    assert.equal(result.pointsApplied, 0);
  }
});

test("retrying a guest merge does not duplicate points or achievements", () => {
  const first = applyGuestMerge(initialMergeState(), transfer);
  assert.equal(first.ok, true);
  if (!first.ok) {
    return;
  }
  assert.equal(first.pointsApplied, 85);
  const retry = applyGuestMerge(first.state, {
    ...transfer,
    idempotencyKey: "merge-key-2",
    points: 200,
    achievementIds: ["first-clear", "extra"],
  });
  assert.equal(retry.ok, true);
  if (!retry.ok) {
    return;
  }
  assert.equal(retry.state.status, "already_transferred");
  assert.equal(retry.pointsApplied, 0);
  assert.equal(retry.state.points, 85);
  assert.deepEqual(retry.state.achievementIds, ["first-clear"]);
  assert.equal(first.state.points + retry.pointsApplied, 85);
});

test("a failed merge can be retried once", () => {
  const failed = { ...initialMergeState(), status: "failed" as const };
  const result = applyGuestMerge(failed, transfer);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.state.status, "completed");
    assert.equal(result.pointsApplied, 85);
  }
});

test("the same idempotency key replays and a different body conflicts", () => {
  assert.equal(classifyIdempotency(null, "hash-a"), "new");
  assert.equal(classifyIdempotency({ requestHash: "hash-a" }, "hash-a"), "replay");
  assert.equal(classifyIdempotency({ requestHash: "hash-a" }, "hash-b"), "conflict");
});

test("guest token renewal stops after 30 days of inactivity", () => {
  const now = "2026-02-01T00:00:00.000Z";
  const active = {
    issuedAt: "2026-01-31T00:00:00.000Z",
    lastActivityAt: "2026-01-31T00:00:00.000Z",
    tokenExpiresAt: "2026-01-31T12:00:00.000Z",
  };
  assert.equal(guestSessionExpired(active, now), true);
  const renewed = renewGuestToken(active, now);
  if (renewed === null) {
    assert.fail("a recent guest session can renew its token");
  }
  assert.equal(renewed.tokenExpiresAt, "2026-02-02T00:00:00.000Z");
  const idle = { ...active, lastActivityAt: "2026-01-01T00:00:00.000Z" };
  assert.equal(renewGuestToken(idle, now), null);
  assert.equal(guestSessionExpired({ ...active, tokenExpiresAt: "not-a-date" }, now), true);
});
