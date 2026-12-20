import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const requested = process.argv[2];
const entry = process.argv[3] ?? "api";
const packages = {
  api: {
    destination: path.join(repoRoot, "infrastructure", "build", "api"),
    handler: "dist/handlers/api.js",
    exclude: ["handlers/email-worker.js", "handlers/push-worker.js"],
  },
  email: {
    destination: path.join(repoRoot, "infrastructure", "build", "email-worker"),
    handler: "dist/handlers/email-worker.js",
    exclude: ["handlers/api.js", "handlers/push-worker.js"],
  },
  push: {
    destination: path.join(repoRoot, "infrastructure", "build", "push-worker"),
    handler: "dist/handlers/push-worker.js",
    exclude: ["handlers/api.js", "handlers/email-worker.js"],
  },
};
const selected = packages[entry];
if (selected === undefined) {
  throw new Error("Package entry must be api, email, or push.");
}
const destination = path.resolve(
  requested !== undefined && requested.length > 0 ? requested : selected.destination,
);
const scratch = path.join(repoRoot, "infrastructure", `.api-deploy-${entry}`);
const excludedEntries = new Set([
  path.join("main.js"),
  path.join("server.js"),
  ...selected.exclude.map((relative) => path.join(...relative.split("/"))),
]);

const compileOutputs = [
  "services/api/dist",
  "packages/game-engine/dist",
  "packages/shared-types/dist",
  "packages/shared-validation/dist",
];

const directDependencies = {
  "@aws-sdk/client-cognito-identity-provider": "3.1189.0",
  "@aws-sdk/client-dynamodb": "3.1189.0",
  "@aws-sdk/client-s3": "3.1189.0",
  "@aws-sdk/client-sqs": "3.1189.0",
  "@aws-sdk/lib-dynamodb": "3.1189.0",
  "@aws-sdk/s3-request-presigner": "3.1189.0",
  "@brainarena/game-engine": "0.0.0",
  "@brainarena/shared-types": "0.0.0",
  "@brainarena/shared-validation": "0.0.0",
  nodemailer: "6.10.1",
  sharp: "0.35.6",
};

const lock = acquirePackageLock(path.join(repoRoot, "infrastructure", ".package-api.lock"));
try {
  packageEntry();
} finally {
  releasePackageLock(lock);
}

function packageEntry() {
  assertSafeDestination(destination);
  for (const relative of compileOutputs) {
    fs.rmSync(path.join(repoRoot, relative), { recursive: true, force: true });
  }
  fs.rmSync(scratch, { recursive: true, force: true });
  fs.rmSync(destination, { recursive: true, force: true });

  pnpm(["--filter", "@brainarena/api", "build"]);
  pnpm([
    "--filter",
    "@brainarena/api",
    "deploy",
    "--prod",
    "--ignore-scripts",
    "--node-linker=hoisted",
    scratch,
  ]);

  fs.mkdirSync(destination, { recursive: true });
  fs.writeFileSync(
    path.join(destination, "package.json"),
    `${JSON.stringify(
      {
        name: "@brainarena/api",
        version: "0.0.0",
        private: true,
        type: "module",
        dependencies: directDependencies,
      },
      null,
      2,
    )}\n`,
  );
  copyRuntimeJavaScript(path.join(scratch, "dist"), path.join(destination, "dist"));
  copyProductionModules(path.join(scratch, "node_modules"), path.join(destination, "node_modules"));
  normalizeInstalledManifests(path.join(destination, "node_modules"));
  finalizeWorkspacePackages(path.join(destination, "node_modules", "@brainarena"));
  fs.rmSync(scratch, { recursive: true, force: true });

  const required = [
    selected.handler,
    "node_modules/@aws-sdk/client-cognito-identity-provider/package.json",
    "node_modules/@aws-sdk/client-dynamodb/package.json",
    "node_modules/@aws-sdk/client-s3/package.json",
    "node_modules/@aws-sdk/s3-request-presigner/package.json",
    "node_modules/@aws-sdk/client-sqs/package.json",
    "node_modules/sharp/package.json",
    "node_modules/@aws-sdk/lib-dynamodb/package.json",
    "node_modules/nodemailer/package.json",
    "node_modules/zod/package.json",
    "node_modules/@brainarena/game-engine/dist/index.js",
    "node_modules/@brainarena/shared-types/dist/index.js",
    "node_modules/@brainarena/shared-validation/dist/index.js",
  ];
  for (const relative of required) {
    if (!fs.existsSync(path.join(destination, relative))) {
      throw new Error(`The ${entry} artifact is missing ${relative}.`);
    }
  }
  for (const relative of selected.exclude) {
    if (fs.existsSync(path.join(destination, "dist", ...relative.split("/")))) {
      throw new Error(`The ${entry} artifact includes ${relative}.`);
    }
  }

  const summary = inspectArtifact(destination);
  process.stdout.write(
    `Packaged ${entry} Lambda at ${destination} (${summary.files} files, ${summary.bytes} bytes).\n`,
  );
}

function acquirePackageLock(lockPath) {
  const deadline = Date.now() + 180_000;
  for (;;) {
    try {
      return { fd: fs.openSync(lockPath, "wx"), path: lockPath };
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (code !== "EEXIST") {
        throw error;
      }
      try {
        if (Date.now() - fs.statSync(lockPath).mtimeMs > 180_000) {
          fs.rmSync(lockPath, { force: true });
        }
      } catch {
        // Another package process removed the lock.
      }
      if (Date.now() > deadline) {
        throw new Error("Timed out waiting for the packaging lock.");
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }
}

function releasePackageLock(lock) {
  fs.closeSync(lock.fd);
  fs.rmSync(lock.path, { force: true });
}

function pnpm(args) {
  const result = spawnSync(resolvePnpm(), args, { cwd: repoRoot, stdio: "inherit" });
  if (result.error !== undefined) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function resolvePnpm() {
  if (process.platform !== "win32") {
    return "pnpm";
  }
  const where = spawnSync("where.exe", ["pnpm"], { encoding: "utf8" });
  const listed = (where.stdout ?? "").split(/\r?\n/).map((line) => line.trim());
  for (const found of listed) {
    if (found.length === 0) {
      continue;
    }
    const executable = path.join(path.dirname(found), "node_modules", "pnpm", "pnpm.exe");
    if (fs.existsSync(executable)) {
      return executable;
    }
  }
  const appData = process.env.APPDATA;
  if (appData !== undefined) {
    const executable = path.join(appData, "npm", "node_modules", "pnpm", "pnpm.exe");
    if (fs.existsSync(executable)) {
      return executable;
    }
  }
  throw new Error("pnpm was not found.");
}

function assertSafeDestination(directory) {
  const root = path.parse(directory).root;
  if (directory === repoRoot || directory === root) {
    throw new Error("Refusing to write the Lambda artifact over the repository root.");
  }
}

function copyRuntimeJavaScript(fromDist, toDist) {
  if (!fs.existsSync(fromDist)) {
    throw new Error("The API build did not produce dist.");
  }
  fs.mkdirSync(toDist, { recursive: true });
  copyTree(fromDist, toDist, (relative, entry) => {
    if (entry.isDirectory()) {
      return true;
    }
    if (!entry.name.endsWith(".js") || entry.name.endsWith(".test.js")) {
      return false;
    }
    return !excludedEntries.has(relative);
  });
}

function copyProductionModules(fromModules, toModules) {
  if (!fs.existsSync(fromModules)) {
    throw new Error("pnpm deploy did not produce node_modules.");
  }
  fs.mkdirSync(toModules, { recursive: true });
  copyTree(fromModules, toModules, (relative, entry) => {
    const top = relative.split(path.sep)[0];
    if (top === ".pnpm" || top === ".bin" || top === ".modules.yaml" || top.startsWith(".pnpm")) {
      return false;
    }
    if (entry.isDirectory()) {
      return true;
    }
    return isRuntimeFile(entry.name);
  });
}

function copyTree(from, to, include) {
  function walk(relative) {
    const source = path.join(from, relative);
    for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
      const child = relative.length === 0 ? entry.name : path.join(relative, entry.name);
      if (!include(child, entry)) {
        continue;
      }
      const target = path.join(to, child);
      if (entry.isDirectory()) {
        fs.mkdirSync(target, { recursive: true });
        walk(child);
        continue;
      }
      if (entry.isSymbolicLink()) {
        throw new Error(`Refusing to copy a symlink into the Lambda artifact: ${child}`);
      }
      fs.copyFileSync(path.join(source, entry.name), target);
    }
  }
  walk("");
}

function isRuntimeFile(name) {
  if (name.endsWith(".map") || name.endsWith(".d.ts") || name.endsWith(".tsbuildinfo")) {
    return false;
  }
  if (name.endsWith(".test.js") || name === ".env" || name.startsWith(".env.")) {
    return false;
  }
  return !name.endsWith(".pem");
}

function finalizeWorkspacePackages(directory) {
  if (!fs.existsSync(directory)) {
    throw new Error("Workspace packages were not installed into the Lambda artifact.");
  }
  for (const name of fs.readdirSync(directory)) {
    const manifestPath = path.join(directory, name, "package.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    delete manifest.devDependencies;
    delete manifest.scripts;
    const exported = manifest.exports?.["."];
    if (exported !== undefined && typeof exported === "object") {
      manifest.exports["."] = { default: exported.default ?? "./dist/index.js" };
    }
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }
}

function normalizeInstalledManifests(directory) {
  function walk(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (entry.name !== "package.json") {
        continue;
      }
      const manifest = JSON.parse(fs.readFileSync(full, "utf8"));
      let changed = false;
      for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
        const specs = manifest[field];
        if (specs === undefined) {
          continue;
        }
        for (const [name, spec] of Object.entries(specs)) {
          if (typeof spec !== "string" || !usesWorkspaceProtocol(spec)) {
            continue;
          }
          specs[name] = installedVersion(directory, name);
          changed = true;
        }
      }
      if (changed) {
        fs.writeFileSync(full, `${JSON.stringify(manifest, null, 2)}\n`);
      }
    }
  }
  walk(directory);
}

function installedVersion(modules, name) {
  const manifestPath = path.join(modules, name, "package.json");
  if (!fs.existsSync(manifestPath)) {
    return "0.0.0";
  }
  const version = JSON.parse(fs.readFileSync(manifestPath, "utf8")).version;
  return typeof version === "string" && version.length > 0 ? version : "0.0.0";
}

function usesWorkspaceProtocol(spec) {
  return (
    spec.startsWith("workspace:") ||
    spec.startsWith("catalog:") ||
    spec.startsWith("file:") ||
    spec.includes("file:///")
  );
}

function inspectArtifact(directory) {
  let bytes = 0;
  let files = 0;
  function walk(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error(`Symlink is not allowed in the Lambda artifact: ${full}`);
      }
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (entry.name === ".env" || entry.name.startsWith(".env.") || entry.name.endsWith(".pem")) {
        throw new Error(
          `Local environment file is not allowed in the Lambda artifact: ${entry.name}`,
        );
      }
      if (entry.name === "package.json") {
        const manifest = fs.readFileSync(full, "utf8");
        if (
          manifest.includes("workspace:") ||
          manifest.includes("catalog:") ||
          manifest.includes("file:///")
        ) {
          throw new Error("Workspace dependency protocol remains in the Lambda artifact.");
        }
      }
      bytes += fs.statSync(full).size;
      files += 1;
    }
  }
  walk(directory);
  return { bytes, files };
}
