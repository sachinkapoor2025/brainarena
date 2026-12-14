# Phase 10 Step 1 — AWS infrastructure readiness audit

Inspection and documentation only. The approved architecture is unchanged. No AWS resource was created, updated, or deleted by this audit.

The product region was undecided when this audit was written. The later decision, `us-east-1` for DEV and PROD, and the API Lambda foundation are recorded in [api-lambda.md](api-lambda.md). The CLI profile default recorded below was not that decision. The current deployment plan is in [final-deployment-readiness.md](final-deployment-readiness.md).

## 1. Repository infrastructure inventory

### Template and parameters

`infrastructure/template.yaml` is a SAM template with the `AWS::Serverless-2016-10-31` transform. At the time of this audit it defined one DynamoDB table and one IAM managed policy. It did not define a function, an API, a queue, a user pool, a log group, an alarm, or a budget. The API resources added afterward are described in [api-lambda.md](api-lambda.md). The queue and worker resources added in Step 5 are described in [communications-infrastructure.md](communications-infrastructure.md).

| Resource | Name pattern | Notes |
| --- | --- | --- |
| `AppTable` | `brainarena-<Stage>-app` | On-demand billing. Partition key `pk` (S), sort key `sk` (S). No global secondary index. TTL attribute `ttl`. Point-in-time recovery on. SSE on. Deletion protection on only when `Stage` is `prod`. Step 9 removed the optional `TableName` override. |
| `AppTablePolicy` | `brainarena-<Stage>-app-table` | At audit time this allowed `GetItem`, `PutItem`, `UpdateItem`, `Query`, `TransactWriteItems`, `TransactGetItems`, and `ConditionCheckItem` on the table and on `index/*`, and it was not attached to a role. Step 6 limited it to the operations the repositories call. See [dynamodb-infrastructure.md](dynamodb-infrastructure.md). |

`Stage` allows `dev` or `prod`. The template description says the stack region is chosen at deploy time. The parameter files set that stage and leave the workers disabled. Neither file contains a table-name override, a region, an account id, or a secret. There is no `samconfig.toml`.

`sam validate --lint` accepted `infrastructure/template.yaml`. That check did not deploy the template.

### Application code that AWS would run

At the time of this audit the API process was `services/api/src/main.ts`, started as a Node HTTP server, with no Lambda adapter for API Gateway. That adapter is now described in [api-lambda.md](api-lambda.md). The local server remains the development entry.

Two handlers are shaped for Lambda and are separate from `main.ts`:

| Entry | File | Fails closed unless |
| --- | --- | --- |
| Email worker | `services/api/src/handlers/email-worker.ts` | `BRAINARENA_PERSISTENCE=dynamodb`, a valid region and table name, and complete SMTP settings. |
| Push worker | `services/api/src/handlers/push-worker.ts` | The same DynamoDB settings and at least one complete push-provider setting. |

At audit time there was no SAM function. The API function and the two workers were added in later steps. The API package depends on the DynamoDB and SQS SDK clients and on Nodemailer. Amazon SES is not used.

### DynamoDB

One application table is the approved model. Repositories use point gets, prefix queries, and transactions. There is no scan and no delete method. No global secondary index is defined, on purpose: subject and guest-credential lookups are their own items, read with a consistent `GetItem`.

TTL is written only on guest session items and device-session items, as housekeeping. Business expiry uses the server clock. Email claims (`JOB#<idempotency key>` / `STATE`), push claims (`JOB#<idempotency key>` / `PUSH`), idempotency rows, players, awards, and audit rows have no TTL. Deleting those on a timer would let a retry repeat a merge, an award, a deletion request, or a welcome email.

The security publication intent is `PLAYER#<id>` / `NOTICE#<hash>`. It is not an inbox and not a new table.

### Cognito

Player sign-up, confirmation, sign-in, password recovery, and sign-out call `PlayerDirectory` only when `BRAINARENA_COGNITO_REGION`, `BRAINARENA_COGNITO_USER_POOL_ID`, and `BRAINARENA_COGNITO_APP_CLIENT_ID` are valid together. Otherwise those routes return `503` `policy_unconfigured`. The in-memory directory is a test double and is not selected by `main.ts`.

The app client must allow `USER_PASSWORD_AUTH`. No client secret is sent. The access-token verifier checks the issuer, the app client id, and the signature against that pool's JWKS. Admin roles are read only from `cognito:groups` on a verified access token: `super_admin`, `content_manager`, `reviewer`, and `operations_manager`. More than one of those groups is unauthorized. A client-supplied role is ignored. Admin sign-in in the web shell does not authenticate. Sign-out revokes the application session for `origin_jti`. Refresh-token revocation is not connected.

The code reads one pool and one app client. It cannot verify a second app client with the current environment variables.

### Email and push queues

Enqueue uses an injected SQS port. A queue URL is accepted only when it matches `https://sqs.<region>.amazonaws.com/<account>/<name>` and may end in `.fifo`. The region must be `BRAINARENA_AWS_REGION`. Email message group is `email`. Push message group is `push`. The FIFO deduplication id is the job idempotency key. A non-FIFO URL still sends. The template now defines FIFO queues and does not deploy them. See [communications-infrastructure.md](communications-infrastructure.md).

Step 5 gives each worker queue a redrive policy to its own dead-letter queue, a visibility timeout longer than the 120-second claim lease plus one send attempt, and a receive limit for messages that stay in `batchItemFailures`. A live claim, a transient provider or SMTP error, and a failure row that could not be written stay retryable. A `sent` or `failed` claim is not sent again. Provider or SMTP acceptance and the `sent` write are separate, so delivery is at-least-once, not exactly-once. There is no admin redrive route. `/operations` does not read queue depth or delivery claims.

### Web applications and workflows

Player web is an Expo web app. It reads `EXPO_PUBLIC_BRAINARENA_API_BASE_URL` and `EXPO_PUBLIC_BRAINARENA_PUSH_WEB_PUBLIC_KEY`. Admin web is Next.js. It reads `NEXT_PUBLIC_API_BASE_URL` and `NEXT_PUBLIC_BRAINARENA_ENVIRONMENT` (`DEV` or `PROD` only). `BRAINARENA_ADMIN_ACCESS_TOKEN` is forwarded only when that environment is exact `DEV`.

There is no `amplify.yml`, no Amplify app definition, no `eas.json`, and no `.github/workflows` directory. Phase 11 is the planned place for GitHub Actions. Custom domains are explicitly later and are not chosen.

`services/api/.env.example` documents Cognito placeholders and leaves deletion grace unset. It does not list queue, SMTP, or push-provider variables. At audit time, `apps/player-web/.env.example` and `apps/player-mobile/.env.example` set `EXPO_PUBLIC_API_BASE_URL` while the apps read `EXPO_PUBLIC_BRAINARENA_API_BASE_URL`. Step 2 corrected the example files to the application name. The application variable was not renamed.

## 2. AWS CLI and identity verification

Checked on this machine. No configuration file was written. No credential, access key, or session token is recorded here.

| Check | Result |
| --- | --- |
| AWS CLI | `aws-cli/2.36.24` |
| SAM CLI | `1.169.0` |
| `sts get-caller-identity` | Succeeded |
| Account | `796174527529` |
| Principal | Assumed role `AWSReservedSSO_AdministratorAccess_34a9613e80846402` |
| CLI configured region | `us-east-1` (`aws configure get region` and `default.region`) |
| `AWS_REGION` and `AWS_DEFAULT_REGION` | Unset in the shell used for the check |
| `AWS_PROFILE` | Unset |

`us-east-1` is the CLI profile default only. `infrastructure/parameters/` does not select it. `services/api/.env.example` uses `us-east-1` as a placeholder and says those values do not identify a real pool.

## 3. Permissions and access gaps

The caller is an SSO administrator role. Read-only calls in `us-east-1` were allowed for DynamoDB `list-tables`, CloudFormation `list-stacks`, SQS `list-queues`, Cognito `list-user-pools`, Lambda `list-functions`, Amplify `list-apps`, CloudWatch Logs `describe-log-groups`, and Budgets `describe-budgets`. No `AccessDenied` result was returned for those calls.

That role can create the planned resources. It is not a least-privilege deploy or runtime role. The table policy in the template is the approved data-plane policy, and it is not attached to this SSO role. A later deploy should not use `AdministratorAccess` as a Lambda execution role.

In `us-east-1`, no BrainArena-named DynamoDB table, CloudFormation stack, SQS queue prefix, Lambda function, Cognito user pool (first page of 60), Amplify app (first page of 25), or `/aws/lambda/brainarena` log group was returned. This was not a scan of every region. Other names returned by those list calls are outside this project and are not recorded here. `describe-budgets` was allowed and returned no budget name on the first page.

No permission is missing for an administrator to deploy later. At audit time the region was still open. The approved region is now `us-east-1` for DEV and PROD. A deploy is still not approved. The API role is defined in [api-lambda.md](api-lambda.md) and has not been created in AWS.

## 4. Existing infrastructure readiness

| Planned piece | Ready now | Evidence |
| --- | --- | --- |
| SAM template for the application table | Yes, as a definition | `sam validate --lint` succeeded. The template is not deployed. |
| DEV and PROD table names | Yes, from `Stage` | `brainarena-dev-app` and `brainarena-prod-app`. The name is not a parameter. Prod deletion protection is conditional. |
| DynamoDB access patterns, keys, TTL | Yes, in application code | One table, no GSI, no scan, no delete. TTL only for guest and device housekeeping. |
| Least-privilege table policy | Defined, not attached | Matches the operations the repositories use. |
| API Gateway HTTP API | Defined in Step 2, not deployed | See [api-lambda.md](api-lambda.md). |
| Lambda functions | API, email worker, and push worker defined, not deployed | Packaging is in [lambda-packaging.md](lambda-packaging.md) and [communications-infrastructure.md](communications-infrastructure.md). |
| Lambda execution roles | API role defined in Step 2, not deployed | Least privilege for the application table and that function's log group. No role was created in AWS. |
| Cognito user pool and app client | Defined in Step 4, not deployed | See [cognito-user-pool.md](cognito-user-pool.md). Auth routes still fail closed when the three settings are absent. |
| Email SQS queue and DLQ | Defined in Step 5, not deployed | See [communications-infrastructure.md](communications-infrastructure.md). |
| Push SQS queue and DLQ | Defined in Step 5, not deployed | See [communications-infrastructure.md](communications-infrastructure.md). Message group `push`. |
| CloudWatch log groups and alarms | Defined in Step 7, not deployed | See [monitoring-and-alerting.md](monitoring-and-alerting.md). `/operations` still does not read them. |
| Budget alarm | Not defined | Step 8 does not add a spending cap. The review procedure is in [cost-optimization.md](cost-optimization.md). |
| Player web Amplify app | No | No Amplify definition. Expo export is the approved publish path. |
| Admin web Amplify app | No | No Amplify definition. Next.js is the approved publish path. |
| Separate DEV and PROD configuration | Partial | Stage, table name, and the player pool name are separate per stack. Queue URLs and public app URLs are not defined. |
| GitHub Actions | No | No workflow directory. That work is Phase 11. |

## 5. Missing configuration and implementation gaps

1. The HTTP API cannot be deployed as specified until the Node server has a Lambda entry or the hosting choice changes. No such entry exists. This audit does not choose a replacement.
2. Email and push handlers export `handler`, but there is no function resource, no runtime setting, and no build that produces a Lambda artifact. Node `>=22` is the repository engine.
3. Queue URLs, SMTP settings, and push-provider settings are required at runtime and are absent from the SAM template. Missing settings fail closed. They must be references, not committed values. The template has no Secrets Manager or SSM parameter.
4. The worker queues and dead-letter queues are defined in Step 5 and are not deployed. Permanently failed work stays in the delivery claim after SQS deletes the message. There is no sweeper and no admin redrive.
5. The player and mobile example env files use a variable name the apps do not read. A hosting build that copies those examples would leave the API base URL unset, and the player app would not call the API. The web push public key and the mobile EAS project id are also absent from the examples.
6. One Cognito app client id is all the API can verify. Admin sign-in is not connected. Groups work only when they arrive on a verified access token for that same client.
7. `BRAINARENA_DELETION_GRACE_MS` is intentionally unset. Deletion requests stay `policy_unconfigured`. This audit does not choose a duration.
8. Refresh-token revocation at Cognito remains disconnected. Local sign-out still clears the application session for `origin_jti`.
9. `/operations` and `/audit` do not read delivery claims, publication intents, or queue depth. A dashboard metric must not be invented to fill that gap.
10. No `amplify.yml`, no EAS build profile, and no CI workflow exist. Phase 10's hosting and mobile-profile work is still ahead of those files. Phase 11 owns GitHub Actions.

## 6. DEV and PROD resource requirements

These names follow the current template and the approved phase plan. They are requirements for a later, explicitly approved deploy. They were not created.

| Concern | DEV | PROD |
| --- | --- | --- |
| Stack stage | `dev` | `prod` |
| Table | `brainarena-dev-app` | `brainarena-prod-app` |
| Deletion protection | Off in the template | On |
| PITR and SSE | On | On |
| Billing | On-demand | On-demand |
| Table IAM | `brainarena-dev-app-table` | `brainarena-prod-app-table` |
| Player pool and public app client | Separate from prod. `USER_PASSWORD_AUTH`. No client secret. | Separate from dev. |
| Admin groups | `content_manager`, `reviewer`, `operations_manager`, `super_admin` on a verified token | Same group names, separate users |
| Email queue and DLQ | Own queue, own DLQ, visibility longer than the 120-second lease plus one SMTP attempt | Separate names from dev |
| Push queue and DLQ | Own queue, own DLQ, same visibility rule, message group `push` | Separate names from dev |
| API and worker functions | Least-privilege role per function. Table policy for data access. `sqs:SendMessage` only on the API role. Receive, delete, and visibility changes only on the worker roles. | Separate roles and names |
| Logs | Log group per function. No secret, token, recipient, or push token in the log line. | Same, with retention chosen at implementation time. Retention length is not decided here. |
| Alarms and budget | Email-only budget alerts at 50, 80, and 100 percent. They do not stop gameplay. | Separate budget from dev |
| Player web | One Amplify app. Expo web export. Amplify HTTPS URL first. | A second app, not a shared app with admin |
| Admin web | One Amplify app. Next.js. `NEXT_PUBLIC_BRAINARENA_ENVIRONMENT=DEV`. | `PROD`. The dev admin token must not be forwarded. |
| Region | Same approved region for the stack, unless a later decision splits regions. Parameters do not contain one today. | Same constraint |

DEV and PROD are two stages of one template. The repository does not say whether they live in two accounts. This audit saw one account.

## 7. Security and cost considerations

Security that must stay as implemented:

- Identity comes from a verified access token. Client player ids and roles are rejected.
- The table policy omits `Scan` and `DeleteItem`. Do not add them to make an admin list or a deletion job easier.
- Guest credentials, passwords, verification codes, recovery codes, and push tokens stay out of jobs and logs.
- SMTP passwords and provider private keys stay out of the template, the parameter files, and git. A later template should reference them.
- Security push still bypasses disabled engagement and quiet hours. Promotional push is not inferred from promotional email.
- Welcome mail is still the only application email template. Cognito still sends verification and password-recovery mail.
- Delivery claims have no TTL. Shortening that on purpose would allow a second welcome or a second security send after the claim disappeared.
- Acceptance by SMTP or a push provider and the `sent` write remain separate. Do not describe that as exactly-once.
- Prod deletion protection, encryption, and point-in-time recovery are already in the template. A later change should not turn them off for prod.
- The SSO role used for this audit is `AdministratorAccess`. Runtime roles need the narrow table and queue actions instead.

Cost:

- This audit called read-only describe and list APIs. It did not create a billable resource.
- The table design is on-demand, not provisioned. Point-in-time recovery has a storage cost after a table exists.
- Queues, Lambdas, log ingestion, Amplify hosting, and Cognito monthly active users would add cost only after a later deploy.
- No budget alarm exists yet, so nothing in AWS would stop that spend. The approved alarms are email-only and do not stop gameplay.
- Custom DNS and a second region are not authorized by this audit.

## 8. Recommended Phase 10 implementation sequence

This follows the existing phase plan. It does not add a product policy.

1. Decide the region, and whether DEV and PROD share this account. Record the region in the deploy parameters only after that decision. Do not treat the CLI default as the decision.
2. Keep the current table, keys, TTL, and IAM action list. Attach the managed policy to function roles instead of widening it.
3. Add Cognito only after the single-client limitation is resolved. The player client needs `USER_PASSWORD_AUTH` and no client secret. Admin groups stay the four existing role names.
4. The email and push queues are defined in Step 5. Supply SMTP and push provider settings outside the template before a worker can deliver.
5. Package the existing email and push handlers as functions. Fail closed on the same missing settings the handlers already enforce. Do not point them at the in-memory ledger.
6. Add an HTTP API only after the Node server has a real Lambda entry. Until that entry exists, do not invent a second API implementation.
7. Log groups and operational alarms are defined in Step 7. Budget alarms at 50, 80, and 100 percent are still not defined. `/operations` does not read CloudWatch.
8. Add two Amplify apps, player web and admin web, using the Amplify-generated HTTPS URLs. Fix the player env variable name before a hosting build. Leave custom domains for a later connection.
9. Record EAS build profiles for Android and iOS. Do not submit to a store.
10. Run `sam validate`, compare DEV and PROD names, and scan the template for secrets. Deploy only under a separate explicit approval.

## 9. Decisions required before implementation

| Decision | Why it blocks |
| --- | --- |
| AWS region | The template, the parameter files, and the roadmap leave it open. The CLI default `us-east-1` is not an approval. |
| One account or two for DEV and PROD | Parameters encode two stages. They do not encode two accounts. |
| One Cognito app client or two | The API verifies one client id. Admin sign-in is not connected. A second client would not verify until the configuration grows. |
| Where SMTP and push-provider secrets live | They are required and must not be committed. No secret store is in the template. |
| Budget notification address | The alarm percentages are approved. The mailbox is not named. |
| Log retention | Not specified. Do not invent a retention period in the template until it is chosen. |
| Deletion grace duration | Unset on purpose. Account deletion stays unavailable. Not required to create the table. |
| Deploy approval | A valid template is not permission to deploy. |

Puzzle Zone thresholds, What If? thresholds, and the nudge provider stay open and are not part of this infrastructure step. Appeal outcomes stay undefined. Promotional push stays without a consent field.

## 10. Confirmation

No AWS resource was created, updated, or deleted by this audit. No stack was deployed. No Amplify app, user pool, app client, table, queue, function, IAM policy, role, credential, DNS record, or budget was changed. The only file written for this step was this audit. Application code was not modified. The API Lambda work that followed is in [api-lambda.md](api-lambda.md).
