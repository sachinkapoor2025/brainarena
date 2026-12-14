import assert from "node:assert/strict";
import test from "node:test";
import { newAppeal, transitionAppeal, transitionReport } from "./appeal.js";

const submittedAt = "2026-01-01T00:00:00.000Z";
const dueAt = "2026-01-04T00:00:00.000Z";
const server = { source: "server", at: submittedAt };

test("an appeal SLA is 72 hours from the server clock", () => {
  const submitted = transitionAppeal(newAppeal(), {
    type: "submit",
    clock: server,
    explanation: "The decision used the wrong case.",
  });
  assert.equal(submitted.ok, true);
  if (!submitted.ok) {
    return;
  }
  assert.equal(submitted.state.status, "submitted");
  assert.equal(submitted.state.submittedAt, submittedAt);
  assert.equal(submitted.state.slaDueAt, dueAt);
  assert.equal(submitted.state.outcome, null);
  const review = transitionAppeal(submitted.state, { type: "start_review", clock: server });
  assert.equal(review.ok && review.state.status, "under_review");
  if (!review.ok) {
    return;
  }
  const resolved = transitionAppeal(review.state, {
    type: "resolve",
    clock: { source: "server", at: dueAt },
  });
  assert.deepEqual(resolved, { ok: false, code: "policy_unconfigured" });
  assert.equal(review.state.status, "under_review");
  assert.equal(review.state.outcome, null);
  assert.equal(review.state.resolvedAt, null);
});

test("a client clock cannot start the appeal SLA", () => {
  const rejected = transitionAppeal(newAppeal(), {
    type: "submit",
    clock: { source: "client", at: submittedAt },
    explanation: "Please review this.",
  });
  assert.deepEqual(rejected, { ok: false, code: "client_clock_rejected" });
});

test("one appeal is stored and a second submission is rejected", () => {
  const first = transitionAppeal(newAppeal(), {
    type: "submit",
    clock: server,
    explanation: "One appeal.",
  });
  assert.equal(first.ok, true);
  if (!first.ok) {
    return;
  }
  const second = transitionAppeal(first.state, {
    type: "submit",
    clock: server,
    explanation: "Another appeal.",
  });
  assert.deepEqual(second, { ok: false, code: "appeal_exists" });
  assert.equal(transitionAppeal(newAppeal(), { type: "resolve", clock: server }).ok, false);
});

test("reports move through review before an action or dismissal", () => {
  assert.equal(transitionReport("submitted", "act").ok, false);
  const review = transitionReport("submitted", "review");
  assert.equal(review.ok, true);
  if (!review.ok) {
    return;
  }
  assert.equal(review.status, "under_review");
  const dismissed = transitionReport(review.status, "dismiss");
  const acted = transitionReport(review.status, "act");
  assert.equal(dismissed.ok && dismissed.status, "dismissed");
  assert.equal(acted.ok && acted.status, "actioned");
});
