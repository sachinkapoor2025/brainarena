const workflowFile = ".github/workflows/ci.yml";

export function decideWorkflowRuns(runs, sha, branch) {
  const matching = runs.filter(
    (run) => run.head_sha === sha && run.head_branch === branch && run.event === "push",
  );
  if (matching.some((run) => run.status === "completed" && run.conclusion === "success")) {
    return "ready";
  }
  if (matching.length === 0 || matching.some((run) => run.status !== "completed")) {
    return "wait";
  }
  return "fail";
}

async function waitForWorkflow() {
  const token = process.env.GITHUB_TOKEN;
  const repository = process.env.GITHUB_REPOSITORY;
  const sha = process.env.GITHUB_SHA;
  const branch = process.env.CI_BRANCH;
  if (!token || !repository || !sha || (branch !== "dev" && branch !== "main")) {
    throw new Error("CI wait is missing the commit, branch, or GitHub token.");
  }
  const api = process.env.GITHUB_API_URL ?? "https://api.github.com";
  const deadline = Date.now() + 35 * 60 * 1000;
  let decision = "wait";
  while (Date.now() < deadline) {
    const url = new URL(
      `${api}/repos/${repository}/actions/workflows/${encodeURIComponent(workflowFile)}/runs`,
    );
    url.searchParams.set("head_sha", sha);
    url.searchParams.set("event", "push");
    url.searchParams.set("branch", branch);
    url.searchParams.set("per_page", "20");
    const response = await fetch(url, {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "User-Agent": "brainarena-deploy",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (!response.ok) {
      throw new Error(`CI status request failed with HTTP ${response.status}.`);
    }
    const body = await response.json();
    decision = decideWorkflowRuns(body.workflow_runs ?? [], sha, branch);
    if (decision === "ready") {
      process.stdout.write(`CI succeeded for ${sha} on ${branch}.\n`);
      return;
    }
    if (decision === "fail") {
      throw new Error(`CI did not succeed for ${sha} on ${branch}.`);
    }
    process.stdout.write("Waiting for CI on this commit.\n");
    await new Promise((resolve) => setTimeout(resolve, 20000));
  }
  throw new Error("CI did not finish within 35 minutes.");
}

function selfTest() {
  const sha = "abc";
  const running = [{ head_sha: sha, head_branch: "dev", event: "push", status: "in_progress" }];
  if (decideWorkflowRuns(running, sha, "dev") !== "wait") {
    throw new Error("A running CI check was not left in progress.");
  }
  const succeeded = [
    {
      head_sha: sha,
      head_branch: "dev",
      event: "push",
      status: "completed",
      conclusion: "success",
    },
  ];
  if (decideWorkflowRuns(succeeded, sha, "dev") !== "ready") {
    throw new Error("A successful CI check was not accepted.");
  }
  const failed = [
    {
      head_sha: sha,
      head_branch: "dev",
      event: "push",
      status: "completed",
      conclusion: "failure",
    },
  ];
  if (decideWorkflowRuns(failed, sha, "dev") !== "fail") {
    throw new Error("A failed CI check was not rejected.");
  }
  const pullRequest = [
    {
      head_sha: sha,
      head_branch: "dev",
      event: "pull_request",
      status: "completed",
      conclusion: "success",
    },
  ];
  if (decideWorkflowRuns(pullRequest, sha, "dev") !== "wait") {
    throw new Error("A pull request CI check was treated as a deploy gate.");
  }
}

if (process.argv.includes("--self-test")) {
  selfTest();
} else {
  waitForWorkflow().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  });
}
