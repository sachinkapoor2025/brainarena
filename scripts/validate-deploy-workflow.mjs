import { spawnSync } from "node:child_process";
import fs from "node:fs";

const workflow = fs.readFileSync(".github/workflows/ci.yml", "utf8");
const deployScript = fs.readFileSync("scripts/deploy-sam-stack.mjs", "utf8");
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

function jobBody(name) {
  const marker = `\n  ${name}:`;
  const start = workflow.indexOf(marker);
  if (start < 0) {
    errors.push(`Missing job ${name}`);
    return "";
  }
  const rest = workflow.slice(start + marker.length);
  const next = rest.search(/\n  [a-z0-9-]+:\n/);
  return next === -1 ? rest : rest.slice(0, next);
}

if (fs.existsSync(".github/workflows/deploy.yml")) {
  errors.push("Unexpected .github/workflows/deploy.yml");
}
if (fs.existsSync("scripts/wait-for-workflow.mjs")) {
  errors.push("Unexpected scripts/wait-for-workflow.mjs");
}

const verify = jobBody("verify");
const deployDev = jobBody("deploy-dev");
const deployProd = jobBody("deploy-prod");
const hostDev = jobBody("host-dev");
const credentialAction =
  "aws-actions/configure-aws-credentials@dc15517bef6b1d2dbba9c6871a971c61ecfbc08e";

requireText(workflow, "name: Pipeline");
requireText(workflow, "pull_request:");
requireText(workflow, "push:");
requireText(workflow, "contents: read");
requireText(workflow, "branches:\n      - dev\n      - main");
requireText(verify, "pnpm format:check");
requireText(verify, "pnpm lint");
requireText(verify, "pnpm typecheck");
requireText(verify, "pnpm test");
requireText(verify, "pnpm build");
requireText(verify, "node scripts/validate-deploy-workflow.mjs");
requireText(verify, "sam validate --lint --template-file infrastructure/template.yaml");
requireText(verify, "sam build --template-file infrastructure/template.yaml");
requireText(verify, "ref: ${{ github.sha }}");
rejectText(verify, "BRAINARENA_AWS_");
rejectText(verify, "configure-aws-credentials");
rejectText(verify, "environment:");
rejectText(verify, "sam deploy");

requireText(deployDev, "needs: verify");
requireText(deployDev, "github.event_name == 'push'");
requireText(deployDev, "github.ref == 'refs/heads/dev'");
requireText(deployDev, "needs.verify.result == 'success'");
requireText(deployDev, "group: deploy-brainarena-dev");
requireText(deployDev, "cancel-in-progress: false");
requireText(deployDev, "STACK_NAME: brainarena-dev");
requireText(deployDev, "infrastructure/parameters/dev.json");
requireText(deployDev, "ref: ${{ github.sha }}");
requireText(deployDev, "https://m5v4hkflsi.execute-api.us-east-1.amazonaws.com/health");
requireText(deployDev, "UPDATE_COMPLETE");
requireText(deployDev, credentialAction);
rejectText(deployDev, "environment:");
rejectText(deployDev, "refs/heads/main");

requireText(deployProd, "needs: verify");
requireText(deployProd, "github.event_name == 'push'");
requireText(deployProd, "github.ref == 'refs/heads/main'");
requireText(deployProd, "needs.verify.result == 'success'");
requireText(deployProd, "environment: production");
requireText(deployProd, "group: deploy-brainarena-prod");
requireText(deployProd, "cancel-in-progress: false");
requireText(deployProd, "STACK_NAME: brainarena-prod");
requireText(deployProd, "infrastructure/parameters/prod.json");
requireText(deployProd, "ref: ${{ github.sha }}");
requireText(deployProd, credentialAction);
rejectText(deployProd, "m5v4hkflsi");
rejectText(deployProd, "start-amplify-release");
if (deployProd.indexOf("environment: production") > deployProd.indexOf("steps:")) {
  errors.push("production environment is not declared before the job steps");
}

requireText(hostDev, "needs:\n      - verify\n      - deploy-dev");
requireText(hostDev, "github.event_name == 'push'");
requireText(hostDev, "github.ref == 'refs/heads/dev'");
requireText(hostDev, "needs.verify.result == 'success'");
requireText(hostDev, "needs.deploy-dev.result == 'success'");
requireText(hostDev, "group: host-brainarena-dev");
requireText(hostDev, "cancel-in-progress: false");
requireText(hostDev, "ref: ${{ github.sha }}");
requireText(hostDev, credentialAction);
requireText(hostDev, "node scripts/start-amplify-release.mjs");
rejectText(hostDev, "environment:");
rejectText(hostDev, "refs/heads/main");
rejectText(hostDev, "sam deploy");

for (const [label, job] of [
  ["deploy-dev", deployDev],
  ["deploy-prod", deployProd],
]) {
  const buildAt = job.indexOf("sam build --template-file infrastructure/template.yaml");
  const credentialsAt = job.indexOf(credentialAction);
  if (buildAt < 0 || credentialsAt < 0 || credentialsAt < buildAt) {
    errors.push(`${label} configures AWS credentials before the SAM build`);
  }
}

requireText(workflow, "aws-sam-cli-managed-default-samclisourcebucket-icf7nqdtcs4r");
requireText(workflow, "aws-region: us-east-1");
requireText(workflow, "secrets.BRAINARENA_AWS_ACCESS_KEY_ID");
requireText(workflow, "secrets.BRAINARENA_AWS_SECRET_ACCESS_KEY");
requireText(workflow, "aws-actions/setup-sam@341eee193f458fa5aae5d52c94b0c5cf3a1c5a52");
requireText(workflow, "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1");
requireText(workflow, "actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce");
requireText(workflow, "pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115");
requireText(deployScript, "--no-execute-changeset");
requireText(deployScript, "CAPABILITY_NAMED_IAM");
requireText(deployScript, "--s3-bucket");
rejectText(deployScript, "--resolve-s3");
rejectText(deployScript, "--no-confirm-changeset");
rejectText(workflow, "wait-for-workflow");
rejectText(workflow, "workflow_dispatch");
rejectText(workflow, "pull_request_target");
rejectText(workflow, "workflow_run");
rejectText(workflow, "--resolve-s3");
rejectText(workflow, "--no-confirm-changeset");
rejectText(workflow, "AKIA");
rejectText(workflow, "AdministratorAccess");
rejectText(workflow, "ACTIONS_STEP_DEBUG");
rejectText(workflow, "id-token:");
rejectText(workflow, "actions: write");

const hostingScript = fs.readFileSync("scripts/start-amplify-release.mjs", "utf8");
requireText(hostingScript, "d1ol3nxdq7kgy");
requireText(hostingScript, "d3484357ufz8ii");
requireText(hostingScript, "https://dev.d1ol3nxdq7kgy.amplifyapp.com");
requireText(hostingScript, "https://dev.d3484357ufz8ii.amplifyapp.com");
requireText(hostingScript, "complete your first deployment");
rejectText(hostingScript, "d1j6yix20haedw");
rejectText(hostingScript, "d3ofe1qwclszdy");

const scripts = [
  "scripts/sam-parameter-overrides.mjs",
  "scripts/inspect-cloudformation-changeset.mjs",
  "scripts/deploy-sam-stack.mjs",
  "scripts/start-amplify-release.mjs",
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
