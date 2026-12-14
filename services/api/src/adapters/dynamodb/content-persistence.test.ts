import assert from "node:assert/strict";
import test from "node:test";
import { createContentStudioService } from "../../modules/content/content-studio-service.js";
import { createDynamoAdapters } from "./repositories.js";
import { createMemoryDynamoPort } from "./memory-port.js";

test("published content versions stay immutable in the DynamoDB port", async () => {
  const adapters = createDynamoAdapters({
    port: createMemoryDynamoPort(),
    tableName: "brainarena-test-app",
  });
  let sequence = 0;
  const service = createContentStudioService({
    content: adapters.content,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock: { nowIso: () => "2026-06-01T00:00:00.000Z" },
    ids: {
      next(prefix: string) {
        sequence += 1;
        return `${prefix}-${String(sequence)}`;
      },
    },
  });
  const manager = { subject: "author-1", role: "content_manager" as const };
  const reviewer = { subject: "review-1", role: "reviewer" as const };
  const chief = { subject: "super-1", role: "super_admin" as const };
  const created = await service.create(manager, {
    zone: "what-if",
    title: "Original title",
    answerId: "answer-1",
    idempotencyKey: "dynamo-content-1",
  });
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  assert.equal((await service.submit(manager, created.data.version.id, { revision: 1 })).ok, true);
  assert.equal(
    (await service.approve(reviewer, created.data.version.id, { revision: 2, reason: "Ready." }))
      .ok,
    true,
  );
  const published = await service.publish(chief, created.data.version.id, {
    revision: 3,
    idempotencyKey: "dynamo-publish-1",
  });
  assert.equal(published.ok && published.data.version.status, "published");
  const changed = await service.save(chief, created.data.version.id, {
    zone: "what-if",
    title: "Changed title",
    answerId: "answer-2",
    revision: published.ok ? published.data.revision : 0,
  });
  assert.equal(changed.ok, false);
  const stored = await adapters.content.find(created.data.version.id, 1);
  assert.equal(stored?.version.title, "Original title");
  assert.equal(stored?.version.answerId, "answer-1");
  const live = await adapters.catalogue.findPublished(created.data.version.id);
  assert.equal(live?.title, "Original title");
  assert.equal(live?.version, 1);
  assert.equal(await adapters.catalogue.correctAnswerId(created.data.version.id), "answer-1");
  const opened = await service.openVersion(manager, created.data.version.id, {
    zone: "what-if",
    title: "Next title",
    answerId: "answer-2",
    revision: published.ok ? published.data.revision : 0,
    idempotencyKey: "dynamo-version-1",
  });
  assert.equal(opened.ok && opened.data.version.version, 2);
  assert.equal(
    (await adapters.content.find(created.data.version.id, 1))?.version.title,
    "Original title",
  );
  assert.equal((await adapters.catalogue.findPublished(created.data.version.id))?.version, 1);
});
