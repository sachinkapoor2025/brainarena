import assert from "node:assert/strict";
import test from "node:test";
import { VISUAL_MAX_BYTES } from "@brainarena/shared-types";
import { MemoryMediaStore } from "./memory-media-store.js";

test("published image variants are immutable and stay off the upload path", async () => {
  const store = new MemoryMediaStore();
  const prepared = await store.prepareUpload({
    contentId: "content-1",
    contentType: "image/png",
    sizeBytes: 1200,
  });
  assert.equal(prepared.ok, true);
  if (!prepared.ok) {
    return;
  }
  assert.equal(prepared.data.uploadKey.startsWith("uploads/content-1/"), true);
  assert.equal(prepared.data.expiresInSeconds, 120);
  const source = landscapePng(1600, 900);
  store.put(prepared.data.uploadKey, source, "image/png");
  const asset = {
    id: prepared.data.assetId,
    uploadKey: prepared.data.uploadKey,
    alt: "An old explorer's study holds several objects on a wooden desk.",
  };
  const published = await store.publishVariants({
    contentId: "content-1",
    version: 1,
    asset,
    source,
  });
  assert.equal(published.ok, true);
  if (!published.ok) {
    return;
  }
  assert.equal(published.data.phoneKey.startsWith("published/content-1/v1/"), true);
  assert.equal(published.data.desktopKey.endsWith("/desktop.webp"), true);
  assert.equal(published.data.phoneUrl.includes("/published/"), true);
  assert.equal(published.data.phoneUrl.toLocaleLowerCase().includes("speaker"), false);
  const phone = store.objects.get(published.data.phoneKey);
  assert.ok(phone);
  const firstPhone = Buffer.from(phone.bytes);
  const again = await store.publishVariants({
    contentId: "content-1",
    version: 1,
    asset,
    source: landscapePng(1800, 1000),
  });
  assert.equal(again.ok, true);
  assert.equal(store.objects.get(published.data.phoneKey)?.bytes.equals(firstPhone), true);
  const foreign = await store.publishVariants({
    contentId: "content-1",
    version: 1,
    asset: { ...asset, uploadKey: published.data.phoneKey },
    source,
  });
  assert.equal(foreign.ok, false);
  const oversized = await store.prepareUpload({
    contentId: "content-1",
    contentType: "image/png",
    sizeBytes: VISUAL_MAX_BYTES + 1,
  });
  assert.equal(oversized.ok, false);
});

function landscapePng(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}
