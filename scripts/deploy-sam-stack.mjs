import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inspectChangeSet } from "./inspect-cloudformation-changeset.mjs";
import { parameterOverrides } from "./sam-parameter-overrides.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const region = "us-east-1";
const account = "796174527529";
const bucket = "aws-sam-cli-managed-default-samclisourcebucket-icf7nqdtcs4r";
const targets = {
  "brainarena-dev": {
    stage: "dev",
    parameterFile: "infrastructure/parameters/dev.json",
  },
  "brainarena-prod": {
    stage: "prod",
    parameterFile: "infrastructure/parameters/prod.json",
  },
};

export function assertDeploymentConfig(env) {
  const errors = [];
  const target = targets[env.STACK_NAME];
  if (!target) {
    errors.push("Stack name is not a BrainArena deployment target.");
    return errors;
  }
  if (env.STAGE !== target.stage) {
    errors.push("Stage does not match the stack.");
  }
  if (env.PARAMETER_FILE !== target.parameterFile) {
    errors.push("Parameter file does not match the stack.");
  }
  if (env.AWS_REGION !== region || env.AWS_DEFAULT_REGION !== region) {
    errors.push("Region must be us-east-1.");
  }
  if (env.SAM_ARTIFACT_BUCKET !== bucket) {
    errors.push("Artifact bucket does not match the existing SAM bucket.");
  }
  if (env.EXPECTED_ACCOUNT !== account) {
    errors.push("Expected account does not match the approved account.");
  }
  return errors;
}

export function parseSamDeployLog(text, stackName) {
  if (text.includes(`brainarena-${stackName === "brainarena-dev" ? "prod" : "dev"}`)) {
    throw new Error("SAM output names the other stage.");
  }
  if (/no changes to deploy|no updates are to be performed/i.test(text)) {
    return { empty: true };
  }
  const matches = text.match(
    new RegExp(
      `arn:aws:cloudformation:${region}:${account}:changeSet\\/samcli-deploy[0-9]+\\/[0-9a-f-]+`,
      "g",
    ),
  );
  if (!matches || matches.length !== 1) {
    throw new Error("SAM did not report one samcli-deploy change set.");
  }
  return { empty: false, arn: matches[0] };
}

function run(command, args, { echo = true, combine = false } = {}) {
  const result = spawnSync(command, args, {
    cwd: repoRoot,
    encoding: "utf8",
    env: process.env,
  });
  if (echo) {
    process.stdout.write(result.stdout ?? "");
    process.stderr.write(result.stderr ?? "");
  }
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    const error = new Error(`${command} exited ${result.status}`);
    error.output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
    throw error;
  }
  const stdout = result.stdout ?? "";
  return combine ? `${stdout}${result.stderr ?? ""}` : stdout;
}

function aws(args, options) {
  return run("aws", [...args, "--region", region, "--output", "json"], options);
}

function awsText(args) {
  const result = spawnSync("aws", [...args, "--region", region, "--output", "text"], {
    cwd: repoRoot,
    encoding: "utf8",
    env: process.env,
  });
  if (result.status !== 0) {
    process.stderr.write(result.stderr ?? "");
    return null;
  }
  return (result.stdout ?? "").trim();
}

function verifyCaller() {
  const identity = JSON.parse(aws(["sts", "get-caller-identity", "--query", "Account"]));
  const caller = typeof identity === "string" ? identity : "";
  if (caller !== account) {
    throw new Error("AWS account does not match 796174527529.");
  }
  process.stdout.write("AWS account matches 796174527529.\n");
}

function collectChangeSet(stackName, arn) {
  let token;
  let merged;
  do {
    const args = [
      "cloudformation",
      "describe-change-set",
      "--stack-name",
      stackName,
      "--change-set-name",
      arn,
      "--no-paginate",
    ];
    if (token) {
      args.push("--starting-token", token);
    }
    const page = JSON.parse(aws(args, { echo: false }));
    if (!merged) {
      merged = page;
    } else {
      merged.Changes.push(...(page.Changes ?? []));
    }
    token = page.NextToken;
  } while (token);
  delete merged.NextToken;
  return merged;
}

function deleteChangeSet(stackName, arn) {
  const result = spawnSync(
    "aws",
    [
      "cloudformation",
      "delete-change-set",
      "--stack-name",
      stackName,
      "--change-set-name",
      arn,
      "--region",
      region,
    ],
    { cwd: repoRoot, encoding: "utf8", env: process.env },
  );
  if (result.status !== 0) {
    process.stderr.write("The rejected change set could not be deleted. It was not executed.\n");
  }
}

function assertApiUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.port || url.search) {
    throw new Error("API URL is not the public execute-api endpoint.");
  }
  if (!/^[a-z0-9]+\.execute-api\.us-east-1\.amazonaws\.com$/.test(url.hostname)) {
    throw new Error("API URL is not in us-east-1.");
  }
  return url.origin;
}

async function waitForExecution(stackName, arn) {
  const deadline = Date.now() + 45 * 60 * 1000;
  while (Date.now() < deadline) {
    const execution = JSON.parse(
      aws(
        [
          "cloudformation",
          "describe-change-set",
          "--stack-name",
          stackName,
          "--change-set-name",
          arn,
          "--query",
          "ExecutionStatus",
        ],
        { echo: false },
      ),
    );
    const stackStatus = awsText([
      "cloudformation",
      "describe-stacks",
      "--stack-name",
      stackName,
      "--query",
      "Stacks[0].StackStatus",
    ]);
    if (
      execution === "EXECUTE_COMPLETE" &&
      (stackStatus === "CREATE_COMPLETE" || stackStatus === "UPDATE_COMPLETE")
    ) {
      return;
    }
    const executionStarted = execution !== "AVAILABLE";
    if (
      execution === "EXECUTE_FAILED" ||
      execution === "OBSOLETE" ||
      execution === "UNAVAILABLE" ||
      (executionStarted &&
        ((stackStatus ?? "").includes("ROLLBACK") || (stackStatus ?? "").includes("FAILED")))
    ) {
      throw new Error(
        `Deployment stopped at change set ${execution} and stack ${stackStatus ?? "unavailable"}.`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 15000));
  }
  throw new Error("Deployment did not finish within 45 minutes.");
}

async function verifyDeployment(stackName, stage) {
  const status = awsText([
    "cloudformation",
    "describe-stacks",
    "--stack-name",
    stackName,
    "--query",
    "Stacks[0].StackStatus",
  ]);
  if (status !== "CREATE_COMPLETE" && status !== "UPDATE_COMPLETE") {
    throw new Error(`Stack status is ${status ?? "unavailable"}.`);
  }
  const apiUrl = assertApiUrl(
    awsText([
      "cloudformation",
      "describe-stacks",
      "--stack-name",
      stackName,
      "--query",
      "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue",
    ]),
  );
  const health = await fetch(`${apiUrl}/health`, { signal: AbortSignal.timeout(20000) });
  const body = await health.text();
  if (!health.ok) {
    throw new Error(`Health check returned HTTP ${health.status}.`);
  }
  const parsed = JSON.parse(body);
  if (parsed.ok !== true) {
    throw new Error("Health check did not report ok.");
  }
  process.stdout.write(`${body}\n`);
  const table = awsText([
    "dynamodb",
    "describe-table",
    "--table-name",
    `brainarena-${stage}-app`,
    "--query",
    "Table.TableStatus",
  ]);
  if (table !== "ACTIVE") {
    throw new Error(`Table status is ${table ?? "unavailable"}.`);
  }
  for (const worker of ["email", "push"]) {
    const flagName =
      worker === "email" ? "BRAINARENA_EMAIL_WORKER_ENABLED" : "BRAINARENA_PUSH_WORKER_ENABLED";
    const flag = awsText([
      "lambda",
      "get-function-configuration",
      "--function-name",
      `brainarena-${stage}-${worker}-worker`,
      "--query",
      `Environment.Variables.${flagName}`,
    ]);
    if (flag !== "false") {
      throw new Error(`${worker} worker is not disabled.`);
    }
    const mappings = JSON.parse(
      aws(
        [
          "lambda",
          "list-event-source-mappings",
          "--function-name",
          `brainarena-${stage}-${worker}-worker`,
        ],
        { echo: false },
      ),
    );
    const states = (mappings.EventSourceMappings ?? []).map((mapping) => mapping.State);
    if (states.length === 0 || states.some((state) => state !== "Disabled")) {
      throw new Error(`${worker} event source is not disabled.`);
    }
  }
  process.stdout.write(`Verified ${stackName}: ${status}, table ACTIVE, workers disabled.\n`);
}

async function deploy() {
  if (process.env.BRAINARENA_DEPLOY_CONFIRM !== "execute") {
    throw new Error("Refusing to deploy without the workflow execution latch.");
  }
  const configErrors = assertDeploymentConfig(process.env);
  if (configErrors.length > 0) {
    throw new Error(configErrors.join(" "));
  }
  const stackName = process.env.STACK_NAME;
  const stage = process.env.STAGE;
  const builtTemplate = path.join(repoRoot, ".aws-sam", "build", "template.yaml");
  if (!fs.existsSync(builtTemplate)) {
    throw new Error("SAM build output is missing.");
  }
  verifyCaller();
  const overrides = parameterOverrides(path.join(repoRoot, process.env.PARAMETER_FILE), stage);
  if (overrides.errors.length > 0) {
    throw new Error(overrides.errors.join(" "));
  }
  let deployLog;
  try {
    deployLog = run(
      "sam",
      [
        "deploy",
        "--template-file",
        ".aws-sam/build/template.yaml",
        "--stack-name",
        stackName,
        "--region",
        region,
        "--capabilities",
        "CAPABILITY_NAMED_IAM",
        "--s3-bucket",
        bucket,
        "--no-execute-changeset",
        "--no-fail-on-empty-changeset",
        "--parameter-overrides",
        ...overrides.overrides,
      ],
      { combine: true },
    );
  } catch (error) {
    const output = error instanceof Error ? (error.output ?? "") : "";
    if (!/no changes to deploy|no updates are to be performed/i.test(output)) {
      throw error;
    }
    process.stdout.write(output);
    deployLog = output;
  }
  const parsed = parseSamDeployLog(deployLog, stackName);
  if (!parsed.empty) {
    const document = collectChangeSet(stackName, parsed.arn);
    const errors = inspectChangeSet(document, { stackName, stage });
    if (errors.length > 0) {
      deleteChangeSet(stackName, parsed.arn);
      throw new Error(errors.join(" "));
    }
    process.stdout.write(`Change set accepted for ${stackName}.\n`);
    run("aws", [
      "cloudformation",
      "execute-change-set",
      "--stack-name",
      stackName,
      "--change-set-name",
      parsed.arn,
      "--region",
      region,
    ]);
    await waitForExecution(stackName, parsed.arn);
  }
  await verifyDeployment(stackName, stage);
}

function selfTest() {
  const valid = assertDeploymentConfig({
    STACK_NAME: "brainarena-dev",
    STAGE: "dev",
    PARAMETER_FILE: "infrastructure/parameters/dev.json",
    AWS_REGION: region,
    AWS_DEFAULT_REGION: region,
    SAM_ARTIFACT_BUCKET: bucket,
    EXPECTED_ACCOUNT: account,
  });
  if (valid.length > 0) {
    throw new Error("The DEV deployment configuration was rejected.");
  }
  const wrongBucket = assertDeploymentConfig({
    STACK_NAME: "brainarena-dev",
    STAGE: "dev",
    PARAMETER_FILE: "infrastructure/parameters/dev.json",
    AWS_REGION: region,
    AWS_DEFAULT_REGION: region,
    SAM_ARTIFACT_BUCKET: "other-bucket",
    EXPECTED_ACCOUNT: account,
  });
  if (wrongBucket.length === 0) {
    throw new Error("A different artifact bucket was accepted.");
  }
  const empty = parseSamDeployLog(
    "No changes to deploy. Stack brainarena-dev is up to date\n",
    "brainarena-dev",
  );
  if (!empty.empty) {
    throw new Error("An empty change set was not recognized.");
  }
  const arn = `arn:aws:cloudformation:${region}:${account}:changeSet/samcli-deploy1797224044/0ebcd141-56bc-45c4-a4c3-16e0add3400d`;
  const noUpdates = parseSamDeployLog(
    `Status: FAILED. Reason: No updates are to be performed. ${arn}\n`,
    "brainarena-dev",
  );
  if (!noUpdates.empty) {
    throw new Error("A no-update change set was treated as a deployment.");
  }
  const created = parseSamDeployLog(`Changeset created successfully. ${arn}\n`, "brainarena-dev");
  if (created.arn !== arn) {
    throw new Error("The change set ARN was not read.");
  }
  let rejected = false;
  try {
    parseSamDeployLog(
      `Changeset created successfully. ${arn}\nbrainarena-prod-api\n`,
      "brainarena-dev",
    );
  } catch {
    rejected = true;
  }
  if (!rejected) {
    throw new Error("A DEV log naming PROD was accepted.");
  }
}

if (process.argv.includes("--self-test")) {
  selfTest();
} else {
  deploy().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    const output = (error instanceof Error ? (error.output ?? "") : "").slice(-4000);
    const lines = `${message}\n${output}`
      .replace(/https?:\/\/\S+/g, "[redacted-url]")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const interesting = lines.filter((line) =>
      /error|failed|no updates|no changes|exited|unavailable|disabled|Health|ChangeSet/i.test(line),
    );
    const shown = (interesting.length > 0 ? interesting : lines.slice(-12)).slice(0, 12);
    process.stderr.write(`${shown.join("\n")}\n`);
    for (const line of shown) {
      process.stdout.write(`::error::${line}\n`);
    }
    process.exit(1);
  });
}
