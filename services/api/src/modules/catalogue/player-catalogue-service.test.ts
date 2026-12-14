import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryDynamoPort } from "../../adapters/dynamodb/memory-port.js";
import { createDynamoAdapters } from "../../adapters/dynamodb/repositories.js";
import { createMemoryAdapters } from "../../adapters/memory.js";
import type { Clock, IdSource } from "../clock.js";
import { createChallengeAttemptService } from "../attempts/challenge-attempt-service.js";
import { createContentStudioService } from "../content/content-studio-service.js";
import { createGameManagementService } from "../games/game-management-service.js";
import { createGuestSessionService } from "../identity/guest-session-service.js";
import { createPlayerCatalogueService } from "./player-catalogue-service.js";

const clock: Clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };

function ids(): IdSource {
  let sequence = 0;
  return {
    next(prefix: string) {
      sequence += 1;
      return `${prefix}-${String(sequence)}`;
    },
  };
}

test("the player catalogue lists only the live published version and hides the answer", async () => {
  const adapters = createMemoryAdapters();
  const studio = createContentStudioService({
    content: adapters.content,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids: ids(),
  });
  const catalogue = createPlayerCatalogueService({
    content: adapters.content,
    catalogue: adapters.catalogue,
  });
  const games = createGameManagementService({
    content: adapters.content,
    catalogue: adapters.catalogue,
    ledger: adapters.ledger,
    clock,
  });
  const manager = { subject: "author-1", role: "content_manager" as const };
  const reviewer = { subject: "review-1", role: "reviewer" as const };
  const chief = { subject: "super-1", role: "super_admin" as const };
  const draft = {
    zone: "mystery" as const,
    title: "Second case",
    answerId: "mei-lin",
    idempotencyKey: "catalogue-create-1",
  };
  const created = await studio.create(manager, draft);
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  const id = created.data.version.id;
  assert.equal((await studio.submit(manager, id, { revision: 1 })).ok, true);
  const self = await studio.approve(manager, id, { revision: 2 });
  assert.equal(self.ok, false);
  if (!self.ok) {
    assert.equal(self.code, "forbidden");
  }
  const early = await studio.publish(chief, id, {
    revision: 2,
    idempotencyKey: "catalogue-publish-early",
  });
  assert.equal(early.ok, false);
  if (!early.ok) {
    assert.equal(early.code, "invalid_transition");
  }
  const hidden = await catalogue.list({}, {});
  assert.equal(hidden.ok && hidden.data.items.length, 0);
  assert.equal((await studio.approve(reviewer, id, { revision: 2 })).ok, true);
  const published = await studio.publish(chief, id, {
    revision: 3,
    idempotencyKey: "catalogue-publish-1",
  });
  assert.equal(published.ok, true);
  const listed = await catalogue.list({}, { limit: 1 });
  assert.equal(listed.ok && listed.data.items.length, 1);
  assert.equal(listed.ok && listed.data.items[0]?.version, 1);
  assert.equal(listed.ok && listed.data.items[0]?.title, "Second case");
  assert.equal(listed.ok && JSON.stringify(listed.data).includes("mei-lin"), false);
  assert.equal(listed.ok && JSON.stringify(listed.data).includes("author-1"), false);
  const opened = await studio.openVersion(manager, id, {
    zone: "funny",
    title: "Second case revised",
    answerId: "other-answer",
    revision: published.ok ? published.data.revision : 0,
    idempotencyKey: "catalogue-version-2",
  });
  assert.equal(opened.ok && opened.data.version.status, "draft");
  const still = await catalogue.list({ zone: "mystery" }, {});
  assert.equal(still.ok && still.data.items.length, 1);
  assert.equal(still.ok && still.data.items[0]?.version, 1);
  assert.equal(still.ok && still.data.items[0]?.zone, "mystery");
  assert.equal(still.ok && still.data.items[0]?.title, "Second case");
  const otherZone = await catalogue.list({ zone: "funny" }, {});
  assert.equal(otherZone.ok && otherZone.data.items.length, 0);
  const daily = games.dailySchedule();
  assert.equal(daily.ok && daily.data.challengeId, null);
  assert.equal(daily.ok && daily.data.available, false);
  const status = await catalogue.list({ status: "draft" }, {});
  assert.equal(status.ok, false);
  if (!status.ok) {
    assert.equal(status.code, "validation_error");
  }
  const scored = await catalogue.list({ answerId: "mei-lin" }, {});
  assert.equal(scored.ok, false);
  if (!scored.ok) {
    assert.equal(scored.code, "client_score_rejected");
  }
});

test("a catalogue page point-gets only that page and a cursor cannot change the filter", async () => {
  const adapters = createMemoryAdapters();
  let pages = 0;
  let reads = 0;
  const studio = createContentStudioService({
    content: adapters.content,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids: ids(),
  });
  const catalogue = createPlayerCatalogueService({
    content: {
      ...adapters.content,
      async list() {
        throw new Error("The player catalogue must not drain the list.");
      },
      async listPage(page) {
        pages += 1;
        return adapters.content.listPage(page);
      },
    },
    catalogue: {
      async findPublished(id) {
        reads += 1;
        return adapters.catalogue.findPublished(id);
      },
      async correctAnswerId() {
        throw new Error("The player catalogue must not read an answer key.");
      },
    },
  });
  const manager = { subject: "author-1", role: "content_manager" as const };
  const reviewer = { subject: "review-1", role: "reviewer" as const };
  const chief = { subject: "super-1", role: "super_admin" as const };
  const draft = await studio.create(manager, {
    zone: "puzzle",
    title: "Hidden draft",
    answerId: "private-draft",
    idempotencyKey: "page-draft",
  });
  assert.equal(draft.ok, true);
  const created = await studio.create(manager, {
    zone: "mystery",
    title: "Visible case",
    answerId: "private-live",
    idempotencyKey: "page-live",
  });
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  const id = created.data.version.id;
  assert.equal((await studio.submit(manager, id, { revision: 1 })).ok, true);
  assert.equal((await studio.approve(reviewer, id, { revision: 2, reason: "Clear." })).ok, true);
  assert.equal(
    (
      await studio.publish(chief, id, {
        revision: 3,
        idempotencyKey: "page-publish",
      })
    ).ok,
    true,
  );
  const first = await catalogue.list({}, { limit: 1 });
  assert.equal(first.ok && first.data.items.length, 0);
  assert.equal(first.ok && first.data.continuation, "more");
  assert.equal(first.ok && first.data.nextCursor !== null, true);
  assert.equal(pages, 1);
  assert.equal(reads, 1);
  assert.equal(first.ok && JSON.stringify(first.data).includes("private-draft"), false);
  assert.equal(first.ok && JSON.stringify(first.data).includes("Hidden draft"), false);
  const cursor = first.ok ? first.data.nextCursor : null;
  const swapped = await catalogue.list({ zone: "mystery" }, { limit: 1, cursor });
  assert.equal(swapped.ok, false);
  if (!swapped.ok) {
    assert.equal(swapped.code, "validation_error");
  }
  assert.equal(pages, 1);
  const second = await catalogue.list({}, { limit: 1, cursor });
  assert.equal(second.ok && second.data.items.length, 1);
  assert.equal(second.ok && second.data.items[0]?.title, "Visible case");
  assert.equal(second.ok && second.data.continuation, "end");
  assert.equal(second.ok && second.data.nextCursor, null);
  assert.equal(pages, 2);
  assert.equal(reads, 2);
  assert.equal(second.ok && JSON.stringify(second.data).includes("private-live"), false);
  assert.equal(second.ok && JSON.stringify(second.data).includes("author-1"), false);
  const forged = await catalogue.list({}, { limit: 1, cursor: "not-a-page" });
  assert.equal(forged.ok, false);
  if (!forged.ok) {
    assert.equal(forged.code, "validation_error");
  }
});

test("the mango preview id cannot open a ranked attempt or read an answer", async () => {
  const adapters = createMemoryAdapters();
  const guests = createGuestSessionService({
    guests: adapters.guests,
    players: adapters.players,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids: ids(),
  });
  const attempts = createChallengeAttemptService({
    guests,
    players: adapters.players,
    catalogue: adapters.catalogue,
    content: adapters.content,
    sessions: adapters.sessions,
    ledger: adapters.ledger,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids: ids(),
  });
  const guest = await guests.create("preview-guest");
  assert.equal(guest.ok, true);
  if (!guest.ok) {
    return;
  }
  const actor = { kind: "guest" as const, credential: guest.data.credential };
  const previewId = "the-missing-mango-cake";
  const read = await attempts.published(actor, previewId);
  assert.equal(read.ok, false);
  if (!read.ok) {
    assert.equal(read.code, "not_found");
  }
  const started = await attempts.start({
    actor,
    challengeId: previewId,
    mode: "ranked",
    idempotencyKey: "preview-start",
    untrusted: { challengeId: previewId, mode: "ranked" },
  });
  assert.equal(started.ok, false);
  if (!started.ok) {
    assert.equal(started.code, "not_found");
  }
  assert.equal(await adapters.ledger.findAward("guest:unused", previewId, 1), null);
  assert.equal(await adapters.sessions.findById("attempt-1"), null);
  const catalogue = createPlayerCatalogueService({
    content: adapters.content,
    catalogue: adapters.catalogue,
  });
  const listed = await catalogue.list({}, {});
  assert.equal(listed.ok && listed.data.items.length, 0);
  assert.equal(listed.ok && listed.data.continuation, "end");
  assert.equal(listed.ok && JSON.stringify(listed.data).includes("mei-lin"), false);
  assert.equal(listed.ok && JSON.stringify(listed.data).includes(previewId), false);
});

test("the published catalogue page is one DynamoDB query and one point get", async () => {
  const raw = createMemoryDynamoPort();
  let gets = 0;
  let recorded: { pk: string; skPrefix: string | null; limit: number }[] = [];
  const adapters = createDynamoAdapters({
    port: {
      get(input) {
        gets += 1;
        return raw.get(input);
      },
      put(input) {
        return raw.put(input);
      },
      query(input) {
        recorded.push({ pk: input.pk, skPrefix: input.skPrefix, limit: input.limit });
        return raw.query(input);
      },
      transactWrite(input) {
        return raw.transactWrite(input);
      },
    },
    tableName: "brainarena-test-app",
    suffix: () => "s1",
  });
  const studio = createContentStudioService({
    content: adapters.content,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids: ids(),
  });
  const manager = { subject: "author-1", role: "content_manager" as const };
  const reviewer = { subject: "review-1", role: "reviewer" as const };
  const chief = { subject: "super-1", role: "super_admin" as const };
  const created = await studio.create(manager, {
    zone: "mystery",
    title: "Listed case",
    answerId: "stored-answer",
    idempotencyKey: "dynamo-page-create",
  });
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  const id = created.data.version.id;
  assert.equal((await studio.submit(manager, id, { revision: 1 })).ok, true);
  assert.equal((await studio.approve(reviewer, id, { revision: 2, reason: "Ready." })).ok, true);
  assert.equal(
    (await studio.publish(chief, id, { revision: 3, idempotencyKey: "dynamo-page-publish" })).ok,
    true,
  );
  recorded = [];
  gets = 0;
  const catalogue = createPlayerCatalogueService({
    content: adapters.content,
    catalogue: adapters.catalogue,
  });
  const listed = await catalogue.list({}, { limit: 1 });
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0]?.pk, "CONTENT#LIST");
  assert.equal(recorded[0]?.skPrefix, "ITEM#");
  assert.equal(recorded[0]?.limit, 1);
  assert.equal(gets, 1);
  assert.equal(listed.ok && listed.data.items.length, 1);
  assert.equal(listed.ok && listed.data.continuation, "end");
  assert.equal(listed.ok && JSON.stringify(listed.data).includes("stored-answer"), false);
  assert.equal("scan" in raw, false);
});
