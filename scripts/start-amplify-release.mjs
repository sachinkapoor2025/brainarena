import { spawnSync } from "node:child_process";

const region = "us-east-1";
const account = "796174527529";
const releases = [
  {
    appId: "d1ol3nxdq7kgy",
    name: "brainarena-player",
    url: "https://dev.d1ol3nxdq7kgy.amplifyapp.com",
  },
  {
    appId: "d3484357ufz8ii",
    name: "brainarena-admin",
    url: "https://dev.d3484357ufz8ii.amplifyapp.com",
  },
];

export function assertHostingConfig(env) {
  const errors = [];
  if (env.AMPLIFY_BRANCH !== "dev") {
    errors.push("Amplify releases from this workflow run only for the dev branch.");
  }
  if (env.AWS_REGION !== region || env.AWS_DEFAULT_REGION !== region) {
    errors.push("Region must be us-east-1.");
  }
  if (env.EXPECTED_ACCOUNT !== account) {
    errors.push("Expected account does not match the approved account.");
  }
  if (!/^[0-9a-f]{40}$/.test(env.GITHUB_SHA ?? "")) {
    errors.push("Commit id must be the full Git commit.");
  }
  return errors;
}

export function assertLiveSite(name, html) {
  if (html.includes("complete your first deployment")) {
    throw new Error(`${name} is still the Amplify welcome page.`);
  }
  const title = html.match(/<title>([^<]*)<\/title>/i)?.[1] ?? "";
  if (!title.includes("BrainArena")) {
    throw new Error(`${name} did not serve the BrainArena application.`);
  }
}

function run(args) {
  const result = spawnSync("aws", args, { encoding: "utf8" });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || "AWS command failed.").trim());
  }
  return (result.stdout || "").trim();
}

function sleep(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function listRecent(app) {
  const listed = JSON.parse(
    run([
      "amplify",
      "list-jobs",
      "--app-id",
      app.appId,
      "--branch-name",
      "dev",
      "--max-items",
      "8",
      "--region",
      region,
      "--output",
      "json",
    ]),
  );
  return listed.jobSummaries ?? [];
}

function waitForIdle(app) {
  const deadline = Date.now() + 30 * 60 * 1000;
  while (Date.now() < deadline) {
    const active = listRecent(app).filter(
      (job) => job.status === "RUNNING" || job.status === "PENDING",
    );
    if (active.length === 0) {
      return;
    }
    process.stdout.write(`${app.name} is waiting for in-progress job ${active[0].jobId}.\n`);
    sleep(15000);
  }
  throw new Error(`${app.name} still has a running Amplify job.`);
}

function startJob(app, commitId) {
  return run([
    "amplify",
    "start-job",
    "--app-id",
    app.appId,
    "--branch-name",
    "dev",
    "--job-type",
    "RELEASE",
    "--commit-id",
    commitId,
    "--region",
    region,
    "--output",
    "text",
    "--query",
    "jobSummary.jobId",
  ]);
}

function startRelease(app, commitId) {
  try {
    return startJob(app, commitId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/pending|running|already/i.test(message)) {
      throw error;
    }
    process.stdout.write(
      `${app.name} already has a job in progress. The workflow will start its own release after that job finishes.\n`,
    );
    waitForIdle(app);
    return startJob(app, commitId);
  }
}

function readJob(app, jobId) {
  return JSON.parse(
    run([
      "amplify",
      "get-job",
      "--app-id",
      app.appId,
      "--branch-name",
      "dev",
      "--job-id",
      jobId,
      "--region",
      region,
      "--output",
      "json",
      "--query",
      "job.{status:summary.status,commit:summary.commitId,steps:steps[].{name:stepName,status:status,logUrl:logUrl}}",
    ]),
  );
}

async function printBuildErrors(app, job) {
  const build = (job.steps ?? []).find((step) => step.name === "BUILD" && step.logUrl);
  if (!build) {
    return;
  }
  const response = await fetch(build.logUrl);
  const text = await response.text();
  const lines = text
    .split("\n")
    .filter((line) => /ERROR|CustomerError|Command failed/i.test(line))
    .slice(-20)
    .map((line) => line.replace(/https?:\/\/\S+/g, "[redacted-url]"));
  for (const line of lines) {
    process.stdout.write(`${app.name} ${line}\n`);
  }
}

async function waitForJob(app, jobId, commitId) {
  const deadline = Date.now() + 30 * 60 * 1000;
  while (Date.now() < deadline) {
    const job = readJob(app, jobId);
    process.stdout.write(
      `${app.name} job ${jobId} ${job.status} commit ${job.commit ?? "unknown"}\n`,
    );
    if (job.status === "SUCCEED") {
      if (job.commit !== commitId) {
        throw new Error(`${app.name} job ${jobId} built ${job.commit}, not ${commitId}.`);
      }
      const failedStep = (job.steps ?? []).find((step) => step.status !== "SUCCEED");
      if (failedStep) {
        throw new Error(`${app.name} job ${jobId} has ${failedStep.name} ${failedStep.status}.`);
      }
      return;
    }
    if (job.status === "FAILED" || job.status === "CANCELLED") {
      await printBuildErrors(app, job);
      throw new Error(`${app.name} release ${jobId} ${job.status}.`);
    }
    sleep(15000);
  }
  throw new Error(`${app.name} release ${jobId} did not finish within 30 minutes.`);
}

async function assertDeployedSite(app) {
  const response = await fetch(app.url, { redirect: "follow" });
  const html = await response.text();
  if (!response.ok) {
    throw new Error(`${app.name} returned HTTP ${response.status}.`);
  }
  assertLiveSite(app.name, html);
  process.stdout.write(`${app.name} ${app.url} is serving the BrainArena application.\n`);
}

async function releaseOne(app, commitId) {
  const described = JSON.parse(
    run([
      "amplify",
      "get-app",
      "--app-id",
      app.appId,
      "--region",
      region,
      "--output",
      "json",
      "--query",
      "app.{name:name,repository:repository}",
    ]),
  );
  if (described.name !== app.name) {
    throw new Error(`${app.appId} is not ${app.name}.`);
  }
  if (!described.repository) {
    throw new Error(`${app.name} has no GitHub repository connection.`);
  }
  const jobId = startRelease(app, commitId);
  process.stdout.write(`${app.name} release ${jobId} started for ${commitId}.\n`);
  await waitForJob(app, jobId, commitId);
  await assertDeployedSite(app);
}

function selfTest() {
  const valid = assertHostingConfig({
    AMPLIFY_BRANCH: "dev",
    AWS_REGION: region,
    AWS_DEFAULT_REGION: region,
    EXPECTED_ACCOUNT: account,
    GITHUB_SHA: "1698e0871f8aa6b460a0c586029b124ce5fb3a13",
  });
  const rejected = assertHostingConfig({
    AMPLIFY_BRANCH: "main",
    AWS_REGION: "us-west-2",
    AWS_DEFAULT_REGION: "us-west-2",
    EXPECTED_ACCOUNT: "000000000000",
    GITHUB_SHA: "short",
  });
  if (valid.length !== 0 || rejected.length !== 4) {
    throw new Error("Hosting config self-test failed.");
  }
  assertLiveSite("brainarena-player", "<title>BrainArena Web</title>");
  assertLiveSite("brainarena-admin", "<title>Operational Dashboard · BrainArena Admin</title>");
  let rejectedSite = false;
  try {
    assertLiveSite(
      "brainarena-player",
      "<title>Welcome</title><p>complete your first deployment</p>",
    );
  } catch {
    rejectedSite = true;
  }
  if (!rejectedSite) {
    throw new Error("The Amplify welcome page was accepted.");
  }
  process.stdout.write("Amplify release checks passed.\n");
}

async function main() {
  const env = {
    AMPLIFY_BRANCH: "dev",
    AWS_REGION: process.env.AWS_REGION,
    AWS_DEFAULT_REGION: process.env.AWS_DEFAULT_REGION,
    EXPECTED_ACCOUNT: process.env.EXPECTED_ACCOUNT,
    GITHUB_SHA: process.env.GITHUB_SHA,
  };
  const errors = assertHostingConfig(env);
  if (errors.length > 0) {
    throw new Error(errors.join(" "));
  }
  const caller = run(["sts", "get-caller-identity", "--query", "Account", "--output", "text"]);
  if (caller !== account) {
    throw new Error("AWS credentials are not in the approved account.");
  }
  const failures = [];
  for (const app of releases) {
    try {
      await releaseOne(app, env.GITHUB_SHA);
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (failures.length > 0) {
    throw new Error(failures.join("\n"));
  }
}

try {
  if (process.argv.includes("--self-test")) {
    selfTest();
  } else {
    await main();
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
