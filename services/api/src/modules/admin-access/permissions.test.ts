import assert from "node:assert/strict";
import test from "node:test";
import { authorizeAdmin } from "./permissions.js";

test("a client-supplied role is never authorized", () => {
  const decision = authorizeAdmin({
    role: "super_admin",
    roleSource: "client",
    capability: "publish",
    actorId: "admin-1",
  });
  assert.deepEqual(decision, { allowed: false, code: "client_role_rejected" });
});

test("content managers author and submit, and only Super Admin publishes", () => {
  const draft = authorizeAdmin({
    role: "content_manager",
    roleSource: "server",
    capability: "draft_content",
    actorId: "cm-1",
  });
  const approve = authorizeAdmin({
    role: "content_manager",
    roleSource: "server",
    capability: "approve_content",
    actorId: "cm-1",
    resourceAuthorId: "author-2",
  });
  const publish = authorizeAdmin({
    role: "content_manager",
    roleSource: "server",
    capability: "publish",
    actorId: "cm-1",
  });
  const superPublish = authorizeAdmin({
    role: "super_admin",
    roleSource: "server",
    capability: "publish",
    actorId: "sa-1",
  });
  assert.equal(draft.allowed, true);
  assert.equal(approve.allowed, false);
  assert.equal(publish.allowed, false);
  assert.equal(superPublish.allowed, true);
});

test("nobody approves their own content and reviewers cannot recover the DLQ", () => {
  const own = authorizeAdmin({
    role: "reviewer",
    roleSource: "server",
    capability: "approve_content",
    actorId: "rev-1",
    resourceAuthorId: "rev-1",
  });
  const other = authorizeAdmin({
    role: "reviewer",
    roleSource: "server",
    capability: "approve_content",
    actorId: "rev-1",
    resourceAuthorId: "author-2",
  });
  const dlq = authorizeAdmin({
    role: "reviewer",
    roleSource: "server",
    capability: "dlq_override",
    actorId: "rev-1",
  });
  assert.equal(own.allowed, false);
  assert.equal(other.allowed, true);
  assert.equal(dlq.allowed, false);
});

test("an operations manager cannot decide an appeal of their own action", () => {
  const own = authorizeAdmin({
    role: "operations_manager",
    roleSource: "server",
    capability: "decide_appeal",
    actorId: "ops-1",
    appealOriginActorId: "ops-1",
  });
  const other = authorizeAdmin({
    role: "operations_manager",
    roleSource: "server",
    capability: "decide_appeal",
    actorId: "ops-2",
    appealOriginActorId: "ops-1",
  });
  const mastery = authorizeAdmin({
    role: "operations_manager",
    roleSource: "server",
    capability: "recalculate_mastery",
    actorId: "ops-1",
  });
  const view = authorizeAdmin({
    role: "reviewer",
    roleSource: "server",
    capability: "view_moderation",
    actorId: "rev-1",
  });
  const act = authorizeAdmin({
    role: "reviewer",
    roleSource: "server",
    capability: "moderate",
    actorId: "rev-1",
  });
  assert.equal(own.allowed, false);
  assert.equal(other.allowed, true);
  assert.equal(mastery.allowed, true);
  assert.equal(view.allowed, true);
  assert.equal(act.allowed, false);
});
