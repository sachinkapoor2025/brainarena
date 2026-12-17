import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryAdapters } from "../../adapters/memory.js";
import type { Clock, IdSource } from "../clock.js";
import { createContentStudioService } from "../content/content-studio-service.js";
import { PersistenceConflictError } from "../persistence-error.js";
import { publishedObjectKey } from "./media-keys.js";
import { MemoryMediaStore } from "./memory-media-store.js";

const artifact = {
  mechanic: "visual" as const,
  category: "odd-one-out" as const,
  zone: "mystery" as const,
  title: "The Missing Artifact",
  prompt: "Which object does not belong?",
  options: [
    { id: "compass", label: "A vintage compass." },
    { id: "speaker", label: "A modern wireless Bluetooth speaker." },
  ],
  answerId: "speaker",
  explanation: "The wireless speaker is a modern electronic device and is out of place.",
  hints: ["Look for the modern object."],
};

const alt = "An old explorer's study holds several objects on a wooden desk.";

test("a failed catalogue commit deletes only variants created by that publication", async () => {
  const { studio, media, adapters } = harness();
  const commitPublish = adapters.content.commitPublish.bind(adapters.content);
  adapters.content.commitPublish = async () => {
    throw new PersistenceConflictError("conditional_failed");
  };
  const id = await prepare(studio, media);
  const keys = await publishedKeys(adapters, id);
  const published = await studio.publish({ subject: "super-1", role: "super_admin" }, id, {
    revision: 4,
    idempotencyKey: "cleanup-publish",
  });
  assert.equal(published.ok, false);
  if (!published.ok) {
    assert.equal(published.message, "The content could not be saved.");
  }
  assert.equal(media.objects.has(keys.phone), false);
  assert.equal(media.objects.has(keys.desktop), false);
  assert.equal(media.objects.has(keys.upload), true);
  adapters.content.commitPublish = commitPublish;
  const retry = await studio.publish({ subject: "super-1", role: "super_admin" }, id, {
    revision: 4,
    idempotencyKey: "cleanup-publish-retry",
  });
  assert.equal(retry.ok, true);
  assert.equal(media.objects.has(keys.phone), true);
  assert.equal(media.objects.has(keys.desktop), true);
});

test("a failed catalogue commit keeps variants that already existed", async () => {
  const { studio, media, adapters } = harness();
  const id = await prepare(studio, media);
  const keys = await publishedKeys(adapters, id);
  const priorPhone = Buffer.from("prior-phone");
  const priorDesktop = Buffer.from("prior-desktop");
  media.put(keys.phone, priorPhone, "image/webp");
  media.put(keys.desktop, priorDesktop, "image/webp");
  adapters.content.commitPublish = async () => {
    throw new PersistenceConflictError("conditional_failed");
  };
  const published = await studio.publish({ subject: "super-1", role: "super_admin" }, id, {
    revision: 4,
    idempotencyKey: "cleanup-existing",
  });
  assert.equal(published.ok, false);
  if (!published.ok) {
    assert.equal(published.message, "The content could not be saved.");
  }
  assert.equal(media.objects.get(keys.phone)?.bytes.equals(priorPhone), true);
  assert.equal(media.objects.get(keys.desktop)?.bytes.equals(priorDesktop), true);
});

function harness() {
  const adapters = createMemoryAdapters();
  const media = new MemoryMediaStore();
  const clock: Clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };
  let sequence = 0;
  const ids: IdSource = {
    next(prefix: string) {
      sequence += 1;
      return `${prefix}-${String(sequence)}`;
    },
  };
  const studio = createContentStudioService({
    content: adapters.content,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
    media,
  });
  return { adapters, media, studio };
}

async function prepare(
  studio: ReturnType<typeof createContentStudioService>,
  media: MemoryMediaStore,
): Promise<string> {
  const author = { subject: "author-1", role: "content_manager" as const };
  const created = await studio.create(author, { ...artifact, idempotencyKey: "cleanup-create" });
  assert.equal(created.ok, true);
  if (!created.ok) {
    throw new Error("draft was not created");
  }
  const id = created.data.version.id;
  const prepared = await studio.receiveAsset(author, id, {
    contentType: "image/png",
    sizeBytes: 32,
  });
  assert.equal(prepared.ok, true);
  if (!prepared.ok) {
    throw new Error("upload was not prepared");
  }
  const assetId = preparedAssetId(prepared.data);
  const uploadKey = `uploads/${id}/${assetId}/source`;
  media.put(uploadKey, landscapePng(1600, 900), "image/png");
  assert.equal(
    (
      await studio.receiveAsset(author, id, {
        assetId,
        alt,
        revision: 1,
      })
    ).ok,
    true,
  );
  assert.equal((await studio.submit(author, id, { revision: 2 })).ok, true);
  assert.equal(
    (
      await studio.approve({ subject: "review-1", role: "reviewer" }, id, {
        revision: 3,
        reason: "The scene is ready.",
      })
    ).ok,
    true,
  );
  return id;
}

async function publishedKeys(
  adapters: ReturnType<typeof createMemoryAdapters>,
  id: string,
): Promise<{ phone: string; desktop: string; upload: string }> {
  const latest = await adapters.content.findLatest(id);
  const asset = latest?.version.asset;
  if (latest === null || asset === undefined) {
    throw new Error("draft has no image");
  }
  const phone = publishedObjectKey(id, latest.version.version, asset.id, "phone");
  const desktop = publishedObjectKey(id, latest.version.version, asset.id, "desktop");
  if (phone === null || desktop === null) {
    throw new Error("published path is not valid");
  }
  return { phone, desktop, upload: asset.uploadKey };
}

function preparedAssetId(value: unknown): string {
  if (
    typeof value === "object" &&
    value !== null &&
    "assetId" in value &&
    typeof value.assetId === "string"
  ) {
    return value.assetId;
  }
  throw new Error("upload was not prepared");
}

function landscapePng(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}
