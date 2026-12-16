import assert from "node:assert/strict";
import test from "node:test";
import { VISUAL_MAX_BYTES } from "@brainarena/shared-types";
import { inspectImage } from "./image-bytes.js";

test("image inspection accepts a real landscape file and rejects a mismatched or oversized file", () => {
  const png = landscapePng(1600, 900);
  const inspected = inspectImage(png, "image/png");
  assert.equal(inspected.ok, true);
  if (inspected.ok) {
    assert.equal(inspected.image.width, 1600);
    assert.equal(inspected.image.height, 900);
    assert.equal(inspected.image.contentType, "image/png");
  }
  assert.equal(inspectImage(png, "image/jpeg").ok, false);
  assert.equal(inspectImage(Buffer.from("not an image"), "image/png").ok, false);
  assert.equal(inspectImage(Buffer.alloc(VISUAL_MAX_BYTES + 1, 1), "image/png").ok, false);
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
