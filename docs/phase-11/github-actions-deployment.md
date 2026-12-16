# Phase 11 Step 3 — GitHub Actions deployment

`.github/workflows/ci.yml` is the only workflow. The `verify` job checks formatting, lint, types, tests, and the production build. The deploy jobs declare `needs: verify` and also require `needs.verify.result == 'success'`, so a failed or cancelled verify job does not deploy. Pull requests run `verify` only.

The approved account is `796174527529`. The region is `us-east-1`. The artifact bucket is the existing bucket `aws-sam-cli-managed-default-samclisourcebucket-icf7nqdtcs4r`. The workflow does not create a bucket, an OIDC provider, or an IAM user.

## DEV

A push to `dev` runs `verify`, then `deploy-dev`, and only then `host-dev`, for `github.sha`. The deploy job checks out that same commit. It deploys only `brainarena-dev`, using `infrastructure/parameters/dev.json`. It does not poll another workflow. A pull request into `dev` does not start `deploy-dev` or `host-dev`.

`verify` checks formatting, lint, types, tests, the workspace build, and `sam validate` plus `sam build`. It also runs `scripts/validate-deploy-workflow.mjs`. None of those steps receive AWS credentials.

`deploy-dev` deploys `brainarena-dev` and then checks that the stack is `CREATE_COMPLETE` or `UPDATE_COMPLETE` and that `GET https://m5v4hkflsi.execute-api.us-east-1.amazonaws.com/health` returns HTTP 200 with `ok: true`. The deploy script repeats the stack, health, table, and worker checks. A failed health check fails the job.

`host-dev` needs `deploy-dev` and requires `needs.deploy-dev.result == 'success'`. It starts Amplify `RELEASE` jobs for `brainarena-player` (`d1ol3nxdq7kgy`) and `brainarena-admin` (`d3484357ufz8ii`) on the `dev` branch only, waits for both jobs, and checks that each job built `github.sha` and that both public URLs serve the BrainArena applications. A failed player or admin job fails `host-dev`. This workflow does not start a `main` hosting release. The deployer uses `brainarena-github-deploy-hosting` for `amplify:StartJob`, `ListJobs`, `GetJob`, `GetApp`, and `GetBranch` on those two `dev` branches only.

The account has no GitHub OIDC provider and no GitHub Actions deployment role. The workflow keeps the existing `brainarena-github-deployer` access-key secrets. It does not create an OIDC provider or a new role. `brainarena-github-deploy-orchestration` allows `cloudformation:DescribeChangeSet` on the existing `brainarena-dev` and `brainarena-prod` stack resources, because SAM waits on the change set through the stack ARN. The same statement already allowed creating and executing those change sets.

## PROD

A merge or push to `main` runs `verify` first. After that job succeeds, `deploy-prod` is prepared for the same commit. The job is assigned the GitHub Environment `production`, so GitHub does not start the job, and does not configure AWS credentials, until a required reviewer approves it. It then deploys only `brainarena-prod`, using `infrastructure/parameters/prod.json`. Pull requests do not start this job. A push to `dev` does not request production approval, because the production job's condition is false and GitHub skips it before evaluating the environment.

Before the first merge to `main`, create the environment by hand:

1. Open **Settings**, then **Environments**, then **New environment**.
2. Name it `production`. The workflow uses that exact name.
3. Add required reviewers.
4. Limit deployment branches to `main`.

Do not create this environment from the workflow, and do not change the repository secrets. If the environment does not exist when a push to `main` arrives, GitHub can create it without reviewers and the deployment can start. Create the reviewers first.

A failed or cancelled CI run does not deploy. This repository change does not create or update `brainarena-prod`.

## Repository secrets

The workflow reads these existing repository secrets:

- `BRAINARENA_AWS_ACCESS_KEY_ID`
- `BRAINARENA_AWS_SECRET_ACCESS_KEY`

They belong to the IAM user `brainarena-github-deployer`. The YAML does not contain the key values. The region is written in the workflow as `us-east-1` and is not a secret.

## Commands

From the repository root, after `pnpm install --frozen-lockfile`:

```text
sam validate --lint --template-file infrastructure/template.yaml
sam build --template-file infrastructure/template.yaml
```

SAM CLI `1.169.0` is installed in the runner. The build uses `services/api/Makefile`, so the runner needs `make`, Node from `.nvmrc`, and pnpm `12.29.0`.

The parameter file supplies the only overrides. For DEV that is `Stage=dev`, `EmailWorkerEnabled=false`, and `PushWorkerEnabled=false`. PROD uses `Stage=prod` and the same two `false` flags. SMTP and push provider parameters are not passed.

```text
sam deploy --template-file .aws-sam/build/template.yaml --stack-name brainarena-dev --region us-east-1 --capabilities CAPABILITY_NAMED_IAM --s3-bucket aws-sam-cli-managed-default-samclisourcebucket-icf7nqdtcs4r --no-execute-changeset --no-fail-on-empty-changeset --parameter-overrides Stage=dev EmailWorkerEnabled=false PushWorkerEnabled=false
```

PROD uses the same command with `--stack-name brainarena-prod` and `Stage=prod`. The workflow does not pass `--resolve-s3` or `--no-confirm-changeset`. `--no-execute-changeset` only prepares the change set.

`scripts/inspect-cloudformation-changeset.mjs` then rejects the change set unless all of these hold:

- The stack name and stack id match the job target.
- The stage is the job stage, and both worker flags are `false`.
- Provider parameters stay empty. Masked values are not printed.
- Every change is an add or a modify of a resource type already used by this application: API Gateway HTTP API and stage, CloudFront distribution, function, and origin access control, CloudWatch alarms and dashboard, Cognito user pool and client, DynamoDB table, IAM managed policy and role, Lambda function, permission, and event source mapping, log group, S3 bucket and bucket policy, and SQS queue.
- Nothing is deleted or replaced.
- A DEV change set does not name `brainarena-prod`, and a PROD change set does not name `brainarena-dev`.

When the check passes, the workflow runs `aws cloudformation execute-change-set` for that change set. It polls the change set until execution is complete and the stack is `CREATE_COMPLETE` or `UPDATE_COMPLETE`. A stack waiter alone can return before the new update has started, so the workflow does not use `aws cloudformation wait`. When the check fails, it deletes the unexecuted change set and stops. A rejected first PROD change set also removes the `REVIEW_IN_PROGRESS` stack CloudFormation created for that change set. That is not a deployment.

After a successful deploy, or when SAM reports no changes, the workflow checks the stack status, `GET /health`, the table status, and that both worker flags and both event source mappings are disabled.

## Rollback and a failed deployment

The workflow does not delete a stack that already finished creating. CloudFormation rolls back a failed update. The job then fails, and the stack returns to the last complete template. A failed first create rolls the new stack back and then deletes it, except for resources whose deletion policy is `Retain`. PROD retains the table and the player pool. DEV does not.

Leaving both worker flags at `false` is the way to stop delivery. The workflow does not turn them on. Messages already in a queue remain until they expire: 4 days on a work queue and 14 days on a dead-letter queue.

To redeploy a known commit, push that commit to `dev` for DEV, or merge it to `main` and approve the `production` environment for PROD. Do not rerun a failed job with Actions debug logging enabled.

## Deployment logs

Open the job in the Actions tab. The log shows the stack name, the change-set decision, the stack status, and the public `/health` JSON. It does not show the secret access key. The credentials action masks that value.

Do not enable step debug on a deployment run. Debug logging can print more of the runner environment. Do not copy a log into a pull request or a chat if it contains an unmasked key. A normal log should show the account check and resource names only.

The `verify` job has no AWS credentials and does not deploy. `deploy-dev` and `deploy-prod` are the only jobs that configure AWS credentials, and each one does that after `sam build`. Production credentials are inside `deploy-prod`, so they stay unavailable until the `production` environment approves the job. The workflow token can read the repository contents and nothing else.
