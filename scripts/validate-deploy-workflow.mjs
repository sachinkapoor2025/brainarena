import { spawnSync } from "node:child_process";
import fs from "node:fs";

const workflow = fs.readFileSync(".github/workflows/deploy.yml", "utf8");
const deployScript = fs.readFileSync("scripts/deploy-sam-stack.mjs", "utf8");
const ci = fs.readFileSync(".github/workflows/ci.yml", "utf8");
const errors = [];

function requireText(text, value) {
  if (!text.includes(value)) {
    errors.push(`Missing ${value}`);
  }
}

function rejectText(text, value) {
  if (text.includes(value)) {
    errors.push(`Unexpected ${value}`);
  }
}

requireText(workflow, "branches:\n      - dev\n      - main");
requireText(workflow, "github.ref == 'refs/heads/dev'");
requireText(workflow, "github.ref == 'refs/heads/main'");
requireText(workflow, "environment: production");
requireText(ci, "pull_request:");
requireText(ci, "- dev");
requireText(ci, "- main");
requireText(workflow, "STACK_NAME: brainarena-dev");
requireText(workflow, "STACK_NAME: brainarena-prod");
requireText(workflow, "infrastructure/parameters/dev.json");
requireText(workflow, "infrastructure/parameters/prod.json");
requireText(workflow, "aws-sam-cli-managed-default-samclisourcebucket-icf7nqdtcs4r");
requireText(workflow, "aws-region: us-east-1");
requireText(workflow, "secrets.BRAINARENA_AWS_ACCESS_KEY_ID");
requireText(workflow, "secrets.BRAINARENA_AWS_SECRET_ACCESS_KEY");
requireText(
  workflow,
  "aws-actions/configure-aws-credentials@dc15517bef6b1d2dbba9c6871a971c61ecfbc08e",
);
requireText(workflow, "aws-actions/setup-sam@341eee193f458fa5aae5d52c94b0c5cf3a1c5a52");
requireText(deployScript, "--no-execute-changeset");
requireText(deployScript, "CAPABILITY_NAMED_IAM");
requireText(deployScript, "--s3-bucket");
rejectText(deployScript, "--resolve-s3");
rejectText(deployScript, "--no-confirm-changeset");
requireText(workflow, "actions: read");
requireText(workflow, "contents: read");
requireText(workflow, "scripts/wait-for-workflow.mjs");
requireText(ci, "name: CI");
rejectText(workflow, "pull_request");
rejectText(workflow, "workflow_dispatch");
rejectText(workflow, "pull_request_target");
rejectText(workflow, "--resolve-s3");
rejectText(workflow, "--no-confirm-changeset");
rejectText(workflow, "AKIA");
rejectText(workflow, "AdministratorAccess");
rejectText(ci, "BRAINARENA_AWS_");
rejectText(ci, "sam deploy");
rejectText(ci, "pull_request_target");

const scripts = [
  "scripts/sam-parameter-overrides.mjs",
  "scripts/inspect-cloudformation-changeset.mjs",
  "scripts/wait-for-workflow.mjs",
  "scripts/deploy-sam-stack.mjs",
];
for (const script of scripts) {
  const check = spawnSync(process.execPath, ["--check", script], { encoding: "utf8" });
  if (check.status !== 0) {
    errors.push(`${script} failed syntax check`);
  }
  const test = spawnSync(process.execPath, [script, "--self-test"], { encoding: "utf8" });
  if (test.status !== 0) {
    errors.push(`${script} self-test failed`);
    process.stderr.write(test.stderr ?? "");
  }
}

if (errors.length > 0) {
  for (const error of errors) {
    process.stderr.write(`${error}\n`);
  }
  process.exit(1);
}
process.stdout.write("Deployment workflow checks passed.\n");
