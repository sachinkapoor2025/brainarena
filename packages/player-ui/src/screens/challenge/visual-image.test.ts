import assert from "node:assert/strict";
import { test } from "node:test";
import { selectVisualUrl } from "./visual-image.ts";

test("the player chooses the phone image below 960 and the desktop image at 960", () => {
  const input = {
    phoneUrl: "https://media.example/published/content/v1/asset/phone.webp",
    desktopUrl: "https://media.example/published/content/v1/asset/desktop.webp",
  };
  assert.equal(selectVisualUrl({ ...input, viewportWidth: 390 }), input.phoneUrl);
  assert.equal(selectVisualUrl({ ...input, viewportWidth: 0 }), input.phoneUrl);
  assert.equal(selectVisualUrl({ ...input, viewportWidth: 960 }), input.desktopUrl);
  assert.equal(selectVisualUrl({ ...input, viewportWidth: 1920 }), input.desktopUrl);
});
