import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const allowedKeys = [
  "Stage",
  "EmailWorkerEnabled",
  "PushWorkerEnabled",
  "MediaEdgePhase",
  "MediaOriginAccessControlId",
  "MediaDistributionDomainName",
];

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
    errors.push("Parameter file keys do not match this deployment.");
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
  for (const key of ["Stage", "EmailWorkerEnabled", "PushWorkerEnabled"]) {
    const value = values[key];
    if (typeof value !== "string" || !/^[A-Za-z0-9]+$/.test(value)) {
      errors.push(`Parameter ${key} has an unsupported value.`);
    }
  }
  if (values.MediaEdgePhase !== "bucket" && values.MediaEdgePhase !== "active") {
    errors.push("Media edge import is an administrator change set, not a GitHub deployment.");
  }
  if (values.MediaEdgePhase === "bucket") {
    if (values.MediaOriginAccessControlId !== "" || values.MediaDistributionDomainName !== "") {
      errors.push("The bucket-only phase cannot select CloudFront resources.");
    }
  }
  if (values.MediaEdgePhase === "active") {
    if (!/^E[A-Z0-9]+$/.test(values.MediaOriginAccessControlId ?? "")) {
      errors.push("The active media edge requires an origin access control ID.");
    }
    if (!/^[a-z0-9.-]+\.cloudfront\.net$/.test(values.MediaDistributionDomainName ?? "")) {
      errors.push("The active media edge requires the distribution domain.");
    }
  }
  return {
    errors,
    overrides: allowedKeys.flatMap((key) => {
      const value = values[key];
      if (
        value === "" &&
        (key === "MediaOriginAccessControlId" || key === "MediaDistributionDomainName")
      ) {
        return [];
      }
      return [`${key}=${value}`];
    }),
  };
}

function selfTest() {
  const dev = parameterOverrides("infrastructure/parameters/dev.json", "dev");
  const prod = parameterOverrides("infrastructure/parameters/prod.json", "prod");
  if (dev.errors.length > 0 || prod.errors.length > 0) {
    throw new Error("Parameter files were rejected.");
  }
  const devFile = JSON.parse(fs.readFileSync("infrastructure/parameters/dev.json", "utf8"));
  const devValues = Object.fromEntries(
    devFile.map((entry) => [entry.ParameterKey, entry.ParameterValue]),
  );
  if (devValues.MediaEdgePhase !== "active") {
    throw new Error("DEV media phase is not active.");
  }
  if (devValues.MediaOriginAccessControlId !== "EXTWPQOEW96DY") {
    throw new Error("DEV origin access control ID is not the approved value.");
  }
  if (devValues.MediaDistributionDomainName !== "d2xlep08612gzl.cloudfront.net") {
    throw new Error("DEV distribution domain is not the approved value.");
  }
  const activeOverrides =
    "EmailWorkerEnabled=false PushWorkerEnabled=false MediaEdgePhase=active MediaOriginAccessControlId=EXTWPQOEW96DY MediaDistributionDomainName=d2xlep08612gzl.cloudfront.net";
  if (dev.overrides.join(" ") !== `Stage=dev ${activeOverrides}`) {
    throw new Error("DEV overrides do not match dev.json.");
  }
  if (
    !dev.overrides.includes("Stage=dev") ||
    !dev.overrides.includes("EmailWorkerEnabled=false") ||
    !dev.overrides.includes("PushWorkerEnabled=false") ||
    !dev.overrides.includes("MediaEdgePhase=active") ||
    !dev.overrides.includes("MediaOriginAccessControlId=EXTWPQOEW96DY") ||
    !dev.overrides.includes("MediaDistributionDomainName=d2xlep08612gzl.cloudfront.net")
  ) {
    throw new Error("DEV overrides dropped a required parameter.");
  }
  const prodFile = JSON.parse(fs.readFileSync("infrastructure/parameters/prod.json", "utf8"));
  const prodValues = Object.fromEntries(
    prodFile.map((entry) => [entry.ParameterKey, entry.ParameterValue]),
  );
  if (prodValues.MediaEdgePhase !== "bucket") {
    throw new Error("PROD media phase is not bucket-only.");
  }
  if (
    prodValues.MediaOriginAccessControlId !== "" ||
    prodValues.MediaDistributionDomainName !== ""
  ) {
    throw new Error("PROD media identifiers are not empty.");
  }
  const bucketOverrides = "EmailWorkerEnabled=false PushWorkerEnabled=false MediaEdgePhase=bucket";
  if (prod.overrides.join(" ") !== `Stage=prod ${bucketOverrides}`) {
    throw new Error("PROD overrides do not match prod.json.");
  }
  if (prod.overrides.some((item) => item.startsWith("MediaOriginAccessControlId="))) {
    throw new Error("Empty PROD origin access control ID was not omitted.");
  }
  if (prod.overrides.some((item) => item.startsWith("MediaDistributionDomainName="))) {
    throw new Error("Empty PROD distribution domain was not omitted.");
  }
  const importFile = path.join(os.tmpdir(), "brainarena-media-edge-phase.json");
  fs.writeFileSync(
    importFile,
    JSON.stringify([
      { ParameterKey: "Stage", ParameterValue: "dev" },
      { ParameterKey: "EmailWorkerEnabled", ParameterValue: "false" },
      { ParameterKey: "PushWorkerEnabled", ParameterValue: "false" },
      { ParameterKey: "MediaEdgePhase", ParameterValue: "import" },
      { ParameterKey: "MediaOriginAccessControlId", ParameterValue: "E1EXAMPLE" },
      { ParameterKey: "MediaDistributionDomainName", ParameterValue: "" },
    ]),
  );
  const imported = parameterOverrides(importFile, "dev");
  if (imported.errors.length === 0) {
    throw new Error("The import phase was accepted for GitHub deployment.");
  }
  if (!imported.overrides.includes("MediaOriginAccessControlId=E1EXAMPLE")) {
    throw new Error("A supplied origin access control ID was omitted.");
  }
  if (imported.overrides.some((item) => item.startsWith("MediaDistributionDomainName="))) {
    throw new Error("Empty distribution domain was not omitted.");
  }
  fs.writeFileSync(
    importFile,
    JSON.stringify([
      { ParameterKey: "Stage", ParameterValue: "dev" },
      { ParameterKey: "EmailWorkerEnabled", ParameterValue: "false" },
      { ParameterKey: "PushWorkerEnabled", ParameterValue: "false" },
      { ParameterKey: "MediaEdgePhase", ParameterValue: "active" },
      { ParameterKey: "MediaOriginAccessControlId", ParameterValue: "E1EXAMPLE" },
      {
        ParameterKey: "MediaDistributionDomainName",
        ParameterValue: "d111111abcdef8.cloudfront.net",
      },
    ]),
  );
  const active = parameterOverrides(importFile, "dev");
  if (active.errors.length !== 0) {
    throw new Error("The active media edge was rejected.");
  }
  if (
    active.overrides.join(" ") !==
    "Stage=dev EmailWorkerEnabled=false PushWorkerEnabled=false MediaEdgePhase=active MediaOriginAccessControlId=E1EXAMPLE MediaDistributionDomainName=d111111abcdef8.cloudfront.net"
  ) {
    throw new Error("Active overrides did not keep the supplied media identifiers.");
  }
  fs.unlinkSync(importFile);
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
