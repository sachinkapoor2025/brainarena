import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { VISUAL_DESKTOP_WIDTH, VISUAL_PHONE_WIDTH } from "@brainarena/shared-types";
import { renderPublishedVariants } from "./render-webp.js";

test("publication renders phone and desktop WebP variants without the source comment", async () => {
  const source = await sharp({
    create: { width: 1800, height: 1000, channels: 3, background: { r: 40, g: 50, b: 60 } },
  })
    .png()
    .toBuffer();
  const rendered = await renderPublishedVariants(source);
  assert.equal(rendered.phone.width, VISUAL_PHONE_WIDTH);
  assert.equal(rendered.desktop.width, VISUAL_DESKTOP_WIDTH);
  assert.equal(rendered.phone.bytes.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(rendered.phone.bytes.subarray(8, 12).toString("ascii"), "WEBP");
  assert.equal(rendered.desktop.bytes.includes(Buffer.from("EXIF")), false);
  assert.ok(rendered.phone.bytes.length < source.length);
});
