import { equal, match, throws } from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  adminEnvProductionRelativePath,
  adminPublicOriginEnv,
  readRequiredHttpsOrigin,
  writeAdminPublicOriginEnvFile,
} from "./amplify-admin-write-origin.mjs";

const scriptPath = fileURLToPath(new URL("./amplify-admin-write-origin.mjs", import.meta.url));
const specPath = fileURLToPath(new URL("../amplify.yml", import.meta.url));
const hostedOrigin = "https://admin.example";

function createWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ba-admin-origin-"));
  fs.writeFileSync(path.join(root, "pnpm-workspace.yaml"), "packages:\n  - apps/*\n");
  fs.mkdirSync(path.join(root, "apps", "admin-web"), { recursive: true });
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  fs.copyFileSync(scriptPath, path.join(root, "scripts", "amplify-admin-write-origin.mjs"));
  fs.copyFileSync(
    fileURLToPath(new URL("./amplify-admin-link-next.mjs", import.meta.url)),
    path.join(root, "scripts", "amplify-admin-link-next.mjs"),
  );
  return root;
}

function runWriter(root, env) {
  return spawnSync(
    process.execPath,
    [path.join(root, "scripts", "amplify-admin-write-origin.mjs")],
    {
      cwd: root,
      encoding: "utf8",
      env,
    },
  );
}

function adminBuildCommands(source) {
  const marker = "  - appRoot: apps/admin-web\n";
  const start = source.indexOf(marker);
  if (start < 0) {
    throw new Error("amplify.yml is missing the admin app root.");
  }
  const rest = source.slice(start + marker.length);
  const next = rest.search(/\n  - appRoot: /);
  return next === -1 ? rest : rest.slice(0, next);
}

test("the Amplify admin build writes the origin before the Next.js build", () => {
  const spec = fs.readFileSync(specPath, "utf8");
  const admin = adminBuildCommands(spec);
  const writeAt = admin.indexOf("node scripts/amplify-admin-write-origin.mjs");
  const buildAt = admin.indexOf("npx pnpm --filter @brainarena/admin-web... build");
  equal(writeAt >= 0, true);
  equal(buildAt >= 0, true);
  equal(writeAt < buildAt, true);
  equal(
    fs
      .readFileSync(scriptPath, "utf8")
      .includes('path.join("apps", "admin-web", ".env.production")'),
    true,
  );
  equal(spec.includes("NEXT_PUBLIC_BRAINARENA_ADMIN_PUBLIC_ORIGIN"), false);
  equal(spec.includes("d3484357ufz8ii"), false);
  equal(spec.includes("amplifyapp.com"), false);
  equal(fs.readFileSync(scriptPath, "utf8").includes("d3484357ufz8ii"), false);
  equal(fs.readFileSync(scriptPath, "utf8").includes("amplifyapp.com"), false);
});

test("a valid HTTPS origin is written alone to the admin production env file", () => {
  const root = createWorkspace();
  const destination = writeAdminPublicOriginEnvFile(root, `${hostedOrigin}/`);
  equal(destination, path.join(root, adminEnvProductionRelativePath));
  equal(fs.readFileSync(destination, "utf8"), `${adminPublicOriginEnv}=${hostedOrigin}\n`);
});

test("missing or empty origin fails the build", () => {
  equal(readRequiredHttpsOrigin(undefined).ok, false);
  equal(readRequiredHttpsOrigin("").reason, "missing");
  equal(readRequiredHttpsOrigin("   ").reason, "missing");
  const root = createWorkspace();
  throws(() => writeAdminPublicOriginEnvFile(root, undefined), /missing or empty/);
  throws(() => writeAdminPublicOriginEnvFile(root, ""), /missing or empty/);
  const missing = runWriter(root, { ...process.env, [adminPublicOriginEnv]: "" });
  equal(missing.status, 1);
  equal(fs.existsSync(path.join(root, adminEnvProductionRelativePath)), false);
  match(missing.stderr, /missing or empty/);
  equal(missing.stdout.includes(hostedOrigin), false);
  equal(missing.stderr.includes(hostedOrigin), false);
});

test("invalid or non-HTTPS origins fail the build", () => {
  const invalid = [
    "http://admin.example",
    "https://admin.example/login",
    "https://admin.example?x=1",
    "https://user:secret@admin.example",
    "not-a-url",
    "https://",
  ];
  const root = createWorkspace();
  for (const value of invalid) {
    equal(readRequiredHttpsOrigin(value).ok, false);
    throws(() => writeAdminPublicOriginEnvFile(root, value), /valid HTTPS origin/);
  }
  const failed = runWriter(root, {
    ...process.env,
    [adminPublicOriginEnv]: "http://admin.example",
  });
  equal(failed.status, 1);
  equal(fs.existsSync(path.join(root, adminEnvProductionRelativePath)), false);
  match(failed.stderr, /valid HTTPS origin/);
  equal(failed.stderr.includes("http://admin.example"), false);
});

test("the writer does not copy other environment variables or print the origin", () => {
  const root = createWorkspace();
  const result = runWriter(root, {
    ...process.env,
    [adminPublicOriginEnv]: hostedOrigin,
    NEXT_PUBLIC_API_BASE_URL: "https://api.example",
    BRAINARENA_ADMIN_ACCESS_TOKEN: "shared-dev-token",
    AWS_SECRET_ACCESS_KEY: "should-not-be-written",
  });
  equal(result.status, 0);
  const written = fs.readFileSync(path.join(root, adminEnvProductionRelativePath), "utf8");
  equal(written, `${adminPublicOriginEnv}=${hostedOrigin}\n`);
  equal(written.includes("NEXT_PUBLIC_API_BASE_URL"), false);
  equal(written.includes("BRAINARENA_ADMIN_ACCESS_TOKEN"), false);
  equal(written.includes("AWS_SECRET_ACCESS_KEY"), false);
  equal(result.stdout.includes(hostedOrigin), false);
  equal(result.stderr.includes(hostedOrigin), false);
});
