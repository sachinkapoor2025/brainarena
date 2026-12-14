import fs from "node:fs";

const allowedKeys = ["Stage", "EmailWorkerEnabled", "PushWorkerEnabled"];

export function parameterOverrides(file, stage) {
  const errors = [];
  if (stage !== "dev" && stage !== "prod") {
    errors.push("Stage must be dev or prod.");
  }
  let params;
  try {
    params = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    errors.push("Parameter file is not valid JSON.");
    return { errors, overrides: [] };
  }
  if (!Array.isArray(params)) {
    errors.push("Parameter file must be a list.");
    return { errors, overrides: [] };
  }
  const keys = params.map((entry) => entry?.ParameterKey);
  if (keys.length !== allowedKeys.length || new Set(keys).size !== keys.length) {
    errors.push("Parameter file must contain only Stage and the two worker flags.");
  }
  for (const key of keys) {
    if (!allowedKeys.includes(key)) {
      errors.push(`Parameter ${key} is not used by this deployment.`);
    }
  }
  const values = Object.fromEntries(
    params
      .filter((entry) => entry && typeof entry.ParameterKey === "string")
      .map((entry) => [entry.ParameterKey, entry.ParameterValue]),
  );
  if (values.Stage !== stage) {
    errors.push("Parameter file stage does not match the deployment stage.");
  }
  if (values.EmailWorkerEnabled !== "false" || values.PushWorkerEnabled !== "false") {
    errors.push("Email and push workers must stay disabled.");
  }
  for (const key of allowedKeys) {
    const value = values[key];
    if (typeof value !== "string" || !/^[A-Za-z0-9]+$/.test(value)) {
      errors.push(`Parameter ${key} has an unsupported value.`);
    }
  }
  return {
    errors,
    overrides: allowedKeys.map((key) => `${key}=${values[key]}`),
  };
}

function selfTest() {
  const dev = parameterOverrides("infrastructure/parameters/dev.json", "dev");
  const prod = parameterOverrides("infrastructure/parameters/prod.json", "prod");
  if (dev.errors.length > 0 || prod.errors.length > 0) {
    throw new Error("Parameter files were rejected.");
  }
  if (dev.overrides.join(" ") !== "Stage=dev EmailWorkerEnabled=false PushWorkerEnabled=false") {
    throw new Error("DEV overrides do not match dev.json.");
  }
  if (prod.overrides.join(" ") !== "Stage=prod EmailWorkerEnabled=false PushWorkerEnabled=false") {
    throw new Error("PROD overrides do not match prod.json.");
  }
  const swapped = parameterOverrides("infrastructure/parameters/dev.json", "prod");
  if (swapped.errors.length === 0) {
    throw new Error("A DEV file was accepted for PROD.");
  }
}

if (process.argv.includes("--self-test")) {
  selfTest();
} else if (process.argv[1] && process.argv[1].endsWith("sam-parameter-overrides.mjs")) {
  const result = parameterOverrides(process.argv[2], process.argv[3]);
  if (result.errors.length > 0) {
    for (const error of result.errors) {
      process.stderr.write(`${error}\n`);
    }
    process.exit(1);
  }
  process.stdout.write(`${result.overrides.join(" ")}\n`);
}
