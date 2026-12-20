import { equal } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const specPath = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../amplify.yml");

function applicationBlocks(source) {
  if (source.includes("\t")) {
    throw new Error("amplify.yml contains a tab.");
  }
  if (!source.startsWith("version: 1\napplications:\n")) {
    throw new Error("amplify.yml is missing the applications list.");
  }
  const parts = source.split("\n  - appRoot: ");
  const blocks = new Map();
  for (const part of parts.slice(1)) {
    const lineEnd = part.indexOf("\n");
    const appRoot = part.slice(0, lineEnd).trim();
    if (blocks.has(appRoot)) {
      throw new Error(`Duplicate appRoot ${appRoot}`);
    }
    blocks.set(appRoot, part);
  }
  return blocks;
}

test("the Amplify spec publishes player and admin from their own app roots", () => {
  const blocks = applicationBlocks(readFileSync(specPath, "utf8"));
  equal(blocks.size, 2);
  const player = blocks.get("apps/player-web");
  const admin = blocks.get("apps/admin-web");
  if (player === undefined || admin === undefined) {
    throw new Error("Both app roots must be present.");
  }
  equal(player.includes("cd ../.. && npx pnpm install"), true);
  equal(player.includes("npx pnpm --filter @brainarena/player-web... build"), true);
  equal(player.includes("baseDirectory: dist"), true);
  equal(player.includes("@brainarena/admin-web"), false);
  equal(player.includes("baseDirectory: .next"), false);
  equal(admin.includes("buildPath: /"), true);
  equal(admin.includes("npx pnpm install"), true);
  equal(admin.includes("cd ../.."), false);
  equal(admin.includes("node scripts/amplify-admin-write-origin.mjs"), true);
  equal(
    admin.indexOf("node scripts/amplify-admin-write-origin.mjs") <
      admin.indexOf("npx pnpm --filter @brainarena/admin-web... build"),
    true,
  );
  equal(admin.includes("npx pnpm --filter @brainarena/admin-web... build"), true);
  equal(admin.includes("node scripts/amplify-admin-link-next.mjs"), true);
  equal(admin.includes("NEXT_PUBLIC_BRAINARENA_ADMIN_PUBLIC_ORIGIN"), false);
  equal(admin.includes("baseDirectory: apps/admin-web/.next"), true);
  equal(admin.includes("@brainarena/player-web"), false);
  equal(admin.includes("baseDirectory: dist"), false);
  equal(player.includes("buildPath:"), false);
  equal(player.includes("amplify-admin-link-next"), false);
  equal(player.includes("amplify-admin-write-origin"), false);
});
