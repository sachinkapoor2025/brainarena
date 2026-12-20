import fs from "node:fs";
import { register } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const artifact = path.resolve(process.argv[2] ?? "");
const handlerRelative = process.argv[3] ?? "dist/handlers/api.js";
if (process.argv[2] === undefined || process.argv[2].length === 0) {
  throw new Error("Pass the Lambda artifact directory.");
}

const artifactUrl = pathToFileURL(artifact).href.replace(/\/?$/, "/");
register("./verify-api-artifact-hook.mjs", import.meta.url, {
  data: { artifactUrl },
});

const probe = path.join(artifact, "dependency-probe.mjs");
const names = [
  "@aws-sdk/client-cognito-identity-provider",
  "@aws-sdk/client-dynamodb",
  "@aws-sdk/client-sqs",
  "@aws-sdk/lib-dynamodb",
  "@brainarena/game-engine",
  "@brainarena/shared-types",
  "@brainarena/shared-validation",
  "nodemailer",
  "zod",
];
fs.writeFileSync(probe, `${names.map((name) => `import ${JSON.stringify(name)};`).join("\n")}\n`);
try {
  const loaded = await import(pathToFileURL(path.join(artifact, handlerRelative)).href);
  if (typeof loaded.handler !== "function") {
    throw new Error("The packaged handler is not a function.");
  }
  await import(pathToFileURL(probe).href);
} finally {
  fs.rmSync(probe, { force: true });
}

process.stdout.write(
  "Packaged handler loaded from the artifact. Runtime dependencies resolved inside it.\n",
);
