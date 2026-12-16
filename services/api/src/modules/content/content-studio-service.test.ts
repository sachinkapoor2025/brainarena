import assert from "node:assert/strict";
import test from "node:test";
import type { AdminRole } from "@brainarena/shared-types";
import { createMemoryAdapters } from "../../adapters/memory.js";
import type { Clock, IdSource } from "../clock.js";
import { createContentStudioService, type ContentActor } from "./content-studio-service.js";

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

function actor(subject: string, role: AdminRole): ContentActor {
  return { subject, role };
}

function harness() {
  const adapters = createMemoryAdapters();
  const service = createContentStudioService({
    content: adapters.content,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids: ids(),
  });
  return { adapters, service };
}

const draft = {
  zone: "mystery",
  title: "The Missing Mango Cake",
  answerId: "mei-lin",
  idempotencyKey: "content-create-1",
};

test("content studio creates, edits, submits, reviews, and publishes without trusting the client", async () => {
  const { adapters, service } = harness();
  const manager = actor("author-1", "content_manager");
  const reviewer = actor("review-1", "reviewer");
  const operations = actor("ops-1", "operations_manager");
  const chief = actor("super-1", "super_admin");
  const otherManager = actor("author-2", "content_manager");

  assert.equal((await service.create(operations, draft)).ok, false);
  assert.equal((await service.create(reviewer, draft)).ok, false);
  const supplied = await service.create(manager, {
    ...draft,
    role: "super_admin",
    authorId: "other",
  });
  assert.equal(supplied.ok, false);
  if (!supplied.ok) {
    assert.equal(supplied.code, "client_identity_rejected");
  }
  const stamped = await service.create(manager, { ...draft, publishedAt: clock.nowIso() });
  assert.equal(stamped.ok, false);
  if (!stamped.ok) {
    assert.equal(stamped.code, "client_clock_rejected");
  }
  const invalid = await service.create(manager, { ...draft, title: "  ", answerId: "bad id" });
  assert.equal(invalid.ok, false);
  if (!invalid.ok) {
    assert.equal(invalid.code, "validation_error");
  }

  const created = await service.create(manager, draft);
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  assert.equal(created.data.version.authorId, "author-1");
  assert.equal(created.data.version.status, "draft");
  assert.equal(created.data.revision, 1);
  const replay = await service.create(manager, draft);
  assert.equal(replay.ok && replay.data.version.id, created.data.version.id);
  assert.equal((await adapters.audit.list()).length, 1);
  const conflict = await service.create(manager, { ...draft, title: "Different title" });
  assert.equal(conflict.ok, false);
  if (!conflict.ok) {
    assert.equal(conflict.code, "conflict");
  }

  const otherEdit = await service.save(otherManager, created.data.version.id, {
    zone: "funny",
    title: "Taken",
    answerId: "other",
    revision: 1,
  });
  assert.equal(otherEdit.ok, false);
  const saved = await service.save(manager, created.data.version.id, {
    zone: "mystery",
    title: "The Missing Mango Cake",
    answerId: "mei-lin",
    revision: 1,
  });
  assert.equal(saved.ok && saved.data.version.title, "The Missing Mango Cake");
  assert.equal(saved.ok && saved.data.revision, 2);

  assert.equal((await service.publish(manager, created.data.version.id, publishBody(2))).ok, false);
  assert.equal(
    (await service.publish(reviewer, created.data.version.id, publishBody(2))).ok,
    false,
  );
  assert.equal(
    (await service.publish(operations, created.data.version.id, publishBody(2))).ok,
    false,
  );
  const earlyPublish = await service.publish(chief, created.data.version.id, publishBody(2));
  assert.equal(earlyPublish.ok, false);
  if (!earlyPublish.ok) {
    assert.equal(earlyPublish.code, "invalid_transition");
  }

  const submitted = await service.submit(manager, created.data.version.id, { revision: 2 });
  assert.equal(submitted.ok && submitted.data.version.status, "submitted");
  const editedAfterSubmit = await service.save(manager, created.data.version.id, {
    zone: "mystery",
    title: "Changed after submit",
    answerId: "mei-lin",
    revision: 3,
  });
  assert.equal(editedAfterSubmit.ok, false);

  const selfApprove = await service.approve(manager, created.data.version.id, { revision: 3 });
  assert.equal(selfApprove.ok, false);
  if (!selfApprove.ok) {
    assert.equal(selfApprove.code, "forbidden");
  }
  const selfChief = await service.create(chief, {
    ...draft,
    title: "Super draft",
    idempotencyKey: "content-create-2",
  });
  assert.equal(selfChief.ok, true);
  if (!selfChief.ok) {
    return;
  }
  const chiefSubmitted = await service.submit(chief, selfChief.data.version.id, { revision: 1 });
  assert.equal(chiefSubmitted.ok, true);
  const chiefSelf = await service.approve(chief, selfChief.data.version.id, { revision: 2 });
  assert.equal(chiefSelf.ok, false);
  if (!chiefSelf.ok) {
    assert.equal(chiefSelf.message, "You cannot approve your own content.");
  }

  const missingReason = await service.reject(reviewer, created.data.version.id, { revision: 3 });
  assert.equal(missingReason.ok, false);
  if (!missingReason.ok) {
    assert.equal(missingReason.code, "validation_error");
  }
  const rejected = await service.reject(reviewer, created.data.version.id, {
    revision: 3,
    reason: "The alibi does not match the timeline.",
  });
  assert.equal(rejected.ok, true);
  if (!rejected.ok) {
    return;
  }
  assert.equal(rejected.data.version.status, "submitted");
  assert.equal(rejected.data.version.review?.decision, "rejected");
  assert.equal(rejected.data.version.review?.reviewerId, "review-1");
  const authorRead = await service.get(manager, created.data.version.id);
  assert.equal(authorRead.ok && authorRead.data.version.answerId, "mei-lin");
  const reviewerRead = await service.get(reviewer, created.data.version.id);
  assert.equal(reviewerRead.ok && reviewerRead.data.version.answerId, "mei-lin");
  const peerRead = await service.get(otherManager, created.data.version.id);
  assert.equal(peerRead.ok && JSON.stringify(peerRead.data).includes("mei-lin"), false);
  const operationsRead = await service.get(operations, created.data.version.id);
  assert.equal(operationsRead.ok && operationsRead.data.version.title, "The Missing Mango Cake");
  assert.equal(operationsRead.ok && JSON.stringify(operationsRead.data).includes("mei-lin"), false);
  const rejectedList = await service.list(operations, { status: "submitted", q: "mango" }, {});
  assert.equal(rejectedList.ok && rejectedList.data.items[0]?.status, "submitted");
  assert.equal(rejectedList.ok && rejectedList.data.items[0]?.reviewDecision, "rejected");
  assert.equal(
    rejectedList.ok && JSON.stringify(rejectedList.data.items[0]).includes("mei-lin"),
    false,
  );
  const afterReject = await service.approve(reviewer, created.data.version.id, { revision: 4 });
  assert.equal(afterReject.ok, false);
  if (!afterReject.ok) {
    assert.equal(afterReject.code, "invalid_transition");
  }

  const second = await service.create(manager, {
    ...draft,
    title: "Second case",
    idempotencyKey: "content-create-3",
  });
  assert.equal(second.ok, true);
  if (!second.ok) {
    return;
  }
  assert.equal((await service.submit(manager, second.data.version.id, { revision: 1 })).ok, true);
  const approved = await service.approve(reviewer, second.data.version.id, {
    revision: 2,
    reason: "The contradiction is clear.",
  });
  assert.equal(approved.ok && approved.data.version.status, "approved");
  const published = await service.publish(chief, second.data.version.id, publishBody(3));
  assert.equal(published.ok && published.data.version.status, "published");
  const again = await service.publish(chief, second.data.version.id, publishBody(3));
  assert.equal(again.ok && again.data.version.status, "published");
  const live = await adapters.catalogue.findPublished(second.data.version.id);
  assert.equal(live?.version, 1);
  assert.equal(live?.title, "Second case");
  assert.equal(JSON.stringify(live).includes("mei-lin"), false);
  assert.equal(await adapters.catalogue.correctAnswerId(second.data.version.id), "mei-lin");
  const preserved = await service.save(chief, second.data.version.id, {
    zone: "puzzle",
    title: "Silent change",
    answerId: "other",
    revision: published.ok ? published.data.revision : 0,
  });
  assert.equal(preserved.ok, false);
  const stored = await adapters.content.find(second.data.version.id, 1);
  assert.equal(stored?.version.title, "Second case");
  assert.equal(stored?.version.status, "published");
  const listed = await service.list(
    operations,
    { status: "published", zone: "mystery", q: "second" },
    {},
  );
  assert.equal(listed.ok && listed.data.items.length, 1);
  assert.equal(listed.ok && JSON.stringify(listed.data.items[0]).includes("mei-lin"), false);
  assert.equal(listed.ok && listed.data.viewer.role, "operations_manager");

  const opened = await service.openVersion(manager, second.data.version.id, {
    zone: "mystery",
    title: "Second case revised",
    answerId: "mei-lin",
    revision: published.ok ? published.data.revision : 0,
    idempotencyKey: "content-version-1",
  });
  assert.equal(opened.ok && opened.data.version.version, 2);
  assert.equal(opened.ok && opened.data.version.status, "draft");
  const history = await service.versions(reviewer, second.data.version.id);
  assert.equal(history.ok && history.data.length, 2);
  assert.equal(history.ok && history.data[0]?.version.title, "Second case");
  assert.equal(history.ok && history.data[0]?.version.answerId, "mei-lin");
  const hiddenHistory = await service.versions(operations, second.data.version.id);
  assert.equal(hiddenHistory.ok && hiddenHistory.data.length, 2);
  assert.equal(hiddenHistory.ok && JSON.stringify(hiddenHistory.data).includes("mei-lin"), false);
  assert.equal((await adapters.catalogue.findPublished(second.data.version.id))?.version, 1);
  const empty = await service.list(manager, {}, {});
  assert.equal(empty.ok && empty.data.items.length >= 3, true);
});

function publishBody(revision: number) {
  return { revision, idempotencyKey: "content-publish-1" };
}

const pattern = {
  mechanic: "choice" as const,
  zone: "puzzle" as const,
  title: "The Missing Pattern",
  prompt: "Which number completes the sequence? 2, 6, 12, 20, 30, ?",
  options: [
    { id: "thirty-six", label: "36" },
    { id: "forty", label: "40" },
    { id: "forty-two", label: "42" },
    { id: "forty-eight", label: "48" },
  ],
  answerId: "forty-two",
  explanation: "The differences are 4, 6, 8, 10 and then 12.",
  hints: ["The gap grows by two each time.", "The first gap is 4."],
};

test("choice drafts reject empty, duplicate, and unknown options and legacy drafts stay unchanged", async () => {
  const { service, adapters } = harness();
  const manager = actor("author-1", "content_manager");
  const reviewer = actor("review-1", "reviewer");
  const chief = actor("super-1", "super_admin");
  const operations = actor("ops-1", "operations_manager");
  const empty = await service.create(manager, {
    ...pattern,
    options: [{ id: "only", label: "Only" }],
    answerId: "only",
    idempotencyKey: "choice-empty",
  });
  assert.equal(empty.ok, false);
  const duplicate = await service.create(manager, {
    ...pattern,
    options: [
      { id: "same", label: "One" },
      { id: "same", label: "Two" },
    ],
    answerId: "same",
    idempotencyKey: "choice-duplicate",
  });
  assert.equal(duplicate.ok, false);
  const missing = await service.create(manager, {
    ...pattern,
    answerId: "not-listed",
    idempotencyKey: "choice-missing",
  });
  assert.equal(missing.ok, false);
  const blank = await service.create(manager, {
    ...pattern,
    options: [
      { id: "one", label: "   " },
      { id: "two", label: "Two" },
    ],
    answerId: "two",
    idempotencyKey: "choice-blank",
  });
  assert.equal(blank.ok, false);
  const mixed = await service.create(manager, {
    zone: "mystery",
    title: "Legacy with a prompt",
    answerId: "pencil",
    prompt: "This does not belong on a legacy draft.",
    idempotencyKey: "choice-mixed",
  });
  assert.equal(mixed.ok, false);
  const legacy = await service.create(manager, {
    zone: "puzzle",
    title: "One word",
    answerId: "north",
    idempotencyKey: "choice-legacy",
  });
  assert.equal(legacy.ok && legacy.data.version.mechanic, undefined);
  const created = await service.create(manager, { ...pattern, idempotencyKey: "choice-create" });
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  assert.equal((await service.submit(manager, created.data.version.id, { revision: 1 })).ok, true);
  assert.equal(
    (
      await service.approve(reviewer, created.data.version.id, {
        revision: 2,
        reason: "The gaps are clear.",
      })
    ).ok,
    true,
  );
  const published = await service.publish(chief, created.data.version.id, {
    revision: 3,
    idempotencyKey: "choice-publish",
  });
  assert.equal(published.ok, true);
  const live = await adapters.catalogue.findPublished(created.data.version.id);
  const encoded = JSON.stringify(live);
  assert.equal(live?.choice?.prompt, pattern.prompt);
  assert.equal(live?.choice?.options.length, 4);
  assert.equal(live?.choice?.hintCount, 2);
  assert.equal(encoded.includes('"answerId"'), false);
  assert.equal(encoded.includes(pattern.explanation), false);
  assert.equal(encoded.includes("The gap grows"), false);
  assert.equal(await adapters.catalogue.correctAnswerId(created.data.version.id), "forty-two");
  const hidden = await service.get(operations, created.data.version.id);
  assert.equal(hidden.ok && hidden.data.version.answerId, undefined);
  assert.equal(hidden.ok && hidden.data.version.explanation, undefined);
  assert.equal(hidden.ok && hidden.data.version.prompt, pattern.prompt);
});

const growth = {
  mechanic: "sequence" as const,
  zone: "puzzle" as const,
  title: "The Right Order",
  prompt: "Arrange these events in the correct order to show how a seed grows into a plant.",
  instructions: "Move each event until the story reads from first to last.",
  items: [
    { id: "produces", label: "A plant produces seeds." },
    { id: "planted", label: "A seed is planted in soil." },
    { id: "water", label: "The seed absorbs water." },
    { id: "root", label: "A root begins to grow." },
    { id: "shoot", label: "A shoot emerges." },
    { id: "leaves", label: "Leaves develop." },
  ],
  order: ["planted", "water", "root", "shoot", "leaves", "produces"],
  explanation:
    "A planted seed takes up water, sends down a root, then lifts a shoot. Leaves open after the shoot, and the grown plant makes the next seeds.",
  hints: ["Water enters before a root can push into the soil."],
};

test("sequence drafts reject a broken order and the public challenge hides that order", async () => {
  const { service, adapters } = harness();
  const manager = actor("author-1", "content_manager");
  const reviewer = actor("review-1", "reviewer");
  const chief = actor("super-1", "super_admin");
  const operations = actor("ops-1", "operations_manager");
  const oneItem = await service.create(manager, {
    ...growth,
    items: [{ id: "only", label: "Only one" }],
    order: ["only"],
    idempotencyKey: "sequence-one",
  });
  assert.equal(oneItem.ok, false);
  const duplicate = await service.create(manager, {
    ...growth,
    items: [
      { id: "same", label: "First" },
      { id: "same", label: "Second" },
    ],
    order: ["same", "same"],
    idempotencyKey: "sequence-duplicate",
  });
  assert.equal(duplicate.ok, false);
  const blank = await service.create(manager, {
    ...growth,
    items: [
      { id: "one", label: "   " },
      { id: "two", label: "Two" },
    ],
    order: ["one", "two"],
    idempotencyKey: "sequence-blank",
  });
  assert.equal(blank.ok, false);
  const unknown = await service.create(manager, {
    ...growth,
    order: ["planted", "water", "root", "shoot", "leaves", "missing"],
    idempotencyKey: "sequence-unknown",
  });
  assert.equal(unknown.ok, false);
  const missing = await service.create(manager, {
    ...growth,
    order: ["planted", "water", "root", "shoot", "leaves"],
    idempotencyKey: "sequence-missing",
  });
  assert.equal(missing.ok, false);
  const repeated = await service.create(manager, {
    ...growth,
    order: ["planted", "planted", "root", "shoot", "leaves", "produces"],
    idempotencyKey: "sequence-repeated",
  });
  assert.equal(repeated.ok, false);
  const withAnswer = await service.create(manager, {
    ...growth,
    answerId: "planted",
    idempotencyKey: "sequence-answer",
  });
  assert.equal(withAnswer.ok, false);
  const legacy = await service.create(manager, {
    zone: "puzzle",
    title: "One word",
    answerId: "north",
    idempotencyKey: "sequence-legacy",
  });
  assert.equal(legacy.ok && legacy.data.version.mechanic, undefined);
  assert.equal(legacy.ok && legacy.data.version.order, undefined);
  const created = await service.create(manager, { ...growth, idempotencyKey: "sequence-create" });
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  assert.deepEqual(created.data.version.order, growth.order);
  assert.equal((await service.submit(manager, created.data.version.id, { revision: 1 })).ok, true);
  assert.equal(
    (
      await service.approve(reviewer, created.data.version.id, {
        revision: 2,
        reason: "The growth order is ready.",
      })
    ).ok,
    true,
  );
  const published = await service.publish(chief, created.data.version.id, {
    revision: 3,
    idempotencyKey: "sequence-publish",
  });
  assert.equal(published.ok, true);
  const live = await adapters.catalogue.findPublished(created.data.version.id);
  const encoded = JSON.stringify(live);
  const publicIds = live?.sequence?.items.map((item) => item.id);
  assert.equal(live?.sequence?.prompt, growth.prompt);
  assert.equal(live?.sequence?.items.length, 6);
  assert.equal(live?.sequence?.hintCount, 1);
  assert.notDeepEqual(publicIds, growth.order);
  assert.equal(encoded.includes('"order"'), false);
  assert.equal(encoded.includes('"answerId"'), false);
  assert.equal(encoded.includes(growth.explanation), false);
  assert.equal(encoded.includes(growth.hints[0] ?? ""), false);
  const hidden = await service.get(operations, created.data.version.id);
  assert.equal(hidden.ok && hidden.data.version.order, undefined);
  assert.equal(hidden.ok && hidden.data.version.explanation, undefined);
  assert.notDeepEqual(
    hidden.ok ? hidden.data.version.items?.map((item) => item.id) : undefined,
    growth.order,
  );
});

const transmission = {
  mechanic: "staged" as const,
  zone: "mystery" as const,
  title: "The Final Transmission",
  prompt:
    "A damaged research station has sent a three-part emergency transmission. Solve each stage to reconstruct the message and restore communication.",
  stages: [
    {
      id: "signal",
      prompt: "Which signal is most likely to indicate that the station's power system is failing?",
      options: [
        { id: "steady", label: "A steady green status light." },
        { id: "warnings", label: "Repeated red power warnings." },
        { id: "temperature", label: "A normal temperature reading." },
      ],
      answerId: "warnings",
      hint: "A failing power system repeats its alarm instead of showing a calm status.",
    },
    {
      id: "connection",
      prompt:
        "The station's backup communication link is offline. What should the operator check first?",
      options: [
        { id: "supply", label: "The backup power supply." },
        { id: "inventory", label: "The cafeteria inventory." },
        { id: "paint", label: "The exterior paint condition." },
      ],
      answerId: "supply",
      hint: "A backup link needs its own power before anything else on the station matters.",
    },
    {
      id: "confirm",
      prompt:
        "The connection has been restored. What confirms that the message was successfully transmitted?",
      options: [
        { id: "acknowledgement", label: "A transmission acknowledgement." },
        { id: "light", label: "A brighter room light." },
        { id: "room", label: "A lower room temperature." },
      ],
      answerId: "acknowledgement",
      hint: "The station answers a successful send with an acknowledgement.",
    },
  ],
  explanation:
    "Red power warnings show the station is losing power. The backup link comes back only after its power supply is checked. An acknowledgement is the proof that the emergency message left the station.",
};

test("staged drafts reject a broken stage list and the public challenge hides the answers", async () => {
  const { service, adapters } = harness();
  const manager = actor("author-1", "content_manager");
  const reviewer = actor("review-1", "reviewer");
  const chief = actor("super-1", "super_admin");
  const operations = actor("ops-1", "operations_manager");
  const short = await service.create(manager, {
    ...transmission,
    stages: transmission.stages.slice(0, 2),
    idempotencyKey: "staged-short",
  });
  assert.equal(short.ok, false);
  const duplicateStage = await service.create(manager, {
    ...transmission,
    stages: transmission.stages.map((stage) => ({ ...stage, id: "signal" })),
    idempotencyKey: "staged-duplicate-stage",
  });
  assert.equal(duplicateStage.ok, false);
  const duplicateOption = await service.create(manager, {
    ...transmission,
    stages: transmission.stages.map((stage) => ({
      ...stage,
      options: stage.options.map((option) => ({ ...option, id: "shared" })),
      answerId: "shared",
    })),
    idempotencyKey: "staged-duplicate-option",
  });
  assert.equal(duplicateOption.ok, false);
  const unknown = await service.create(manager, {
    ...transmission,
    stages: transmission.stages.map((stage, index) =>
      index === 0 ? { ...stage, answerId: "missing" } : stage,
    ),
    idempotencyKey: "staged-unknown",
  });
  assert.equal(unknown.ok, false);
  const withAnswer = await service.create(manager, {
    ...transmission,
    answerId: "warnings",
    idempotencyKey: "staged-answer",
  });
  assert.equal(withAnswer.ok, false);
  const created = await service.create(manager, {
    ...transmission,
    idempotencyKey: "staged-create",
  });
  assert.equal(created.ok, true);
  if (!created.ok) {
    return;
  }
  assert.equal(created.data.version.stages?.[0]?.answerId, "warnings");
  assert.equal((await service.submit(manager, created.data.version.id, { revision: 1 })).ok, true);
  assert.equal(
    (
      await service.approve(reviewer, created.data.version.id, {
        revision: 2,
        reason: "The transmission is ready.",
      })
    ).ok,
    true,
  );
  const published = await service.publish(chief, created.data.version.id, {
    revision: 3,
    idempotencyKey: "staged-publish",
  });
  assert.equal(published.ok, true);
  const live = await adapters.catalogue.findPublished(created.data.version.id);
  const encoded = JSON.stringify(live);
  assert.equal(live?.staged?.prompt, transmission.prompt);
  assert.equal(live?.staged?.stageCount, 3);
  assert.equal(live?.staged?.hintCount, 2);
  assert.equal(encoded.includes('"answerId"'), false);
  assert.equal(encoded.includes("warnings"), false);
  assert.equal(encoded.includes(transmission.explanation), false);
  assert.equal(encoded.includes(transmission.stages[0]?.hint ?? ""), false);
  const hidden = await service.get(operations, created.data.version.id);
  assert.equal(hidden.ok && hidden.data.version.stages?.[0]?.answerId, undefined);
  assert.equal(hidden.ok && hidden.data.version.explanation, undefined);
  assert.equal(
    hidden.ok && hidden.data.version.stages?.[0]?.prompt,
    transmission.stages[0]?.prompt,
  );
});
