# Phase 10 Step 10 — Final deployment readiness

This is the deployment plan for the resources in `infrastructure/template.yaml`. It is not a deployment. No `sam deploy` or CloudFormation command was run. No AWS resource was created, changed, or deleted.

The approved account is `796174527529`. The approved region is `us-east-1`. DEV and PROD are separate stacks. Email and push workers stay disabled until a later approval supplies provider settings outside this repository.

## 1. Executive summary

The template, parameter files, and Lambda artifacts are ready for a DEV deploy that leaves both workers inactive. That deploy has not been approved, so it has not started.

PROD uses the same template with `Stage=prod`. Its definition is ready. Starting PROD is a separate approval, after DEV has been reviewed. Production deletion protection and retention make a mistaken PROD deploy harder to undo.

A read-only check on 14 December 2026 matched the approved account and `us-east-1`. The caller was the SSO assumed role `AWSReservedSSO_AdministratorAccess_34a9613e80846402` for `nitin.bhatt`. No BrainArena table, function, queue, pool, API, log group, alarm, dashboard, role, policy, or stack was present.

## 2. DEV inventory

One stack. Planned stack name: `brainarena-dev`. That name is not in the template. It is the name to use when a deploy is approved. A read-only stack list found no stack whose name contains `brainarena`.

`infrastructure/parameters/dev.json` sets `Stage=dev`, `EmailWorkerEnabled=false`, and `PushWorkerEnabled=false`.

| Logical ID | Type | Physical name |
| --- | --- | --- |
| `AppTable` | DynamoDB table | `brainarena-dev-app` |
| `AppTablePolicy` | IAM managed policy | `brainarena-dev-app-table` |
| `PlayerUserPool` | Cognito user pool | `brainarena-dev-players` |
| `PlayerUserPoolClient` | Cognito app client | `brainarena-dev-player-client` |
| `HttpApi` | HTTP API | Assigned by API Gateway. The template sets no name. |
| `ApiFunctionRole` | IAM role | `brainarena-dev-api` |
| `ApiLogGroup` | Log group | `/aws/lambda/brainarena-dev-api` |
| `ApiFunction` | Lambda | `brainarena-dev-api` |
| `EmailDeadLetterQueue` | SQS FIFO queue | `brainarena-dev-email-dlq.fifo` |
| `EmailQueue` | SQS FIFO queue | `brainarena-dev-email.fifo` |
| `PushDeadLetterQueue` | SQS FIFO queue | `brainarena-dev-push-dlq.fifo` |
| `PushQueue` | SQS FIFO queue | `brainarena-dev-push.fifo` |
| `EmailWorkerRole` | IAM role | `brainarena-dev-email-worker` |
| `EmailWorkerLogGroup` | Log group | `/aws/lambda/brainarena-dev-email-worker` |
| `EmailWorkerFunction` | Lambda | `brainarena-dev-email-worker` |
| `PushWorkerRole` | IAM role | `brainarena-dev-push-worker` |
| `PushWorkerLogGroup` | Log group | `/aws/lambda/brainarena-dev-push-worker` |
| `PushWorkerFunction` | Lambda | `brainarena-dev-push-worker` |
| `OperationsDashboard` | CloudWatch dashboard | `brainarena-dev` |

The email and push event source mappings are not separate template resources. They are the `EmailQueue` event on `EmailWorkerFunction` and the `PushQueue` event on `PushWorkerFunction`. With the DEV parameter file, both are created disabled.

DEV log retention is 14 days. The table and the user pool use `DeletionPolicy` and `UpdateReplacePolicy` `Delete`. Table deletion protection is off. Pool deletion protection is `INACTIVE`.

Alarms, one each, with no notification action:

`ApiErrorsAlarm`, `ApiThrottlesAlarm`, `ApiDurationAlarm`, `EmailWorkerErrorsAlarm`, `EmailWorkerThrottlesAlarm`, `EmailWorkerDurationAlarm`, `EmailWorkerConcurrencyAlarm`, `PushWorkerErrorsAlarm`, `PushWorkerThrottlesAlarm`, `PushWorkerDurationAlarm`, `PushWorkerConcurrencyAlarm`, `EmailQueueBacklogAlarm`, `EmailQueueAgeAlarm`, `PushQueueBacklogAlarm`, `PushQueueAgeAlarm`, `EmailDlqAlarm`, `EmailDlqAgeAlarm`, `PushDlqAlarm`, `PushDlqAgeAlarm`, `TableThrottleAlarm`, `TableSystemErrorsAlarm`.

Each alarm name is `brainarena-dev-` plus the signal, for example `brainarena-dev-api-errors`.

## 3. PROD inventory

Same logical IDs and the same dependency graph. `infrastructure/parameters/prod.json` sets `Stage=prod` and both worker flags to `false`. Planned stack name: `brainarena-prod`.

Physical names replace `dev` with `prod`: `brainarena-prod-app`, `brainarena-prod-players`, `brainarena-prod-player-client`, `brainarena-prod-api`, `brainarena-prod-email.fifo`, `brainarena-prod-email-dlq.fifo`, `brainarena-prod-push.fifo`, `brainarena-prod-push-dlq.fifo`, `brainarena-prod-email-worker`, `brainarena-prod-push-worker`, log groups under those function names, alarms `brainarena-prod-*`, and dashboard `brainarena-prod`.

PROD differences:

- Log retention is 90 days.
- `AppTable` deletion protection is on. `DeletionPolicy` and `UpdateReplacePolicy` are `Retain`.
- `PlayerUserPool` deletion protection is `ACTIVE`. `DeletionPolicy` and `UpdateReplacePolicy` are `Retain`.
- Worker mappings are still created disabled.

## 4. Security review

The checks from [security-hardening.md](security-hardening.md) still hold in the current template.

- Names, roles, queues, log groups, and the table include the stage. There is no table-name parameter and no cross-stage ARN.
- Each role trusts only `lambda.amazonaws.com`. The API role can send to this stack's two work queues and call the four DynamoDB item operations on this stack's table. The email role is limited to `JOB#*` partitions. The push role is limited to `JOB#*`, `PLAYER#*`, and `PUSH#*`. Neither worker can address `CHALLENGE#`.
- The app client has no secret and allows only `ALLOW_USER_PASSWORD_AUTH`. It cannot redeem a refresh token. `EnableTokenRevocation` stays false.
- Queues use SQS-managed encryption. Work queues redrive to their own dead-letter queue after 5 receives. Dead-letter queues have no redrive. FIFO sends set a message group and a deduplication id in the application.
- Workers fail closed unless the activation flag is `true` and the provider configuration is complete. The built template keeps `Enabled: Fn::If [EmailWorkerActive, true, false]` and the push equivalent. Parameter defaults are `false`.
- The API environment has no SMTP value and no push private key. Provider parameters are `NoEcho` where they carry a password or key, and their defaults are empty.
- The three artifacts contain no `.env`, `.pem`, credential file, private-key block, or `AKIA` key id. Each artifact contains only its own handler.
- DynamoDB and SQS have no public resource policy. The HTTP API is public at the gateway. The application checks identity. CORS allows only loopback origins.

Unresolved limitations:

- The push role can address other items in a `PLAYER#` partition. Both workers can address any `JOB#` item. The API role can read answer rows because scoring uses them. The answer is not an API response field.
- Sign-out does not revoke a Cognito refresh token.
- MFA is off. The password minimum is 8 characters with no required character class. The template does not create admin groups.
- A later deploy that supplies provider credentials stores them in the worker environment. This repository does not add a secret store.
- There is no WAF and no production browser origin.
- Alarms do not notify anyone. Account deletion still does not erase items.
- Production queues are deleted with the stack. The table and the player pool are the records production retains.

## 5. Build and packaging

`sam validate --lint` accepted `infrastructure/template.yaml`.

`sam build` packaged three functions. It did not deploy.

| Artifact | Files | Bytes | Handler import |
| --- | --- | --- | --- |
| `.aws-sam/build/ApiFunction` | 2164 | 11,104,985 | `dist/handlers/api.js` loaded. Email and push handlers, `main.js`, and `server.js` are absent. |
| `.aws-sam/build/EmailWorkerFunction` | 2164 | 11,105,994 | `dist/handlers/email-worker.js` loaded. API and push handlers are absent. |
| `.aws-sam/build/PushWorkerFunction` | 2164 | 11,107,143 | `dist/handlers/push-worker.js` loaded. API and email handlers are absent. |

`scripts/verify-api-artifact.mjs` imported each handler from inside its artifact and resolved `@aws-sdk/client-dynamodb`, `@aws-sdk/client-sqs`, `@aws-sdk/lib-dynamodb`, `@brainarena/game-engine`, `@brainarena/shared-types`, `@brainarena/shared-validation`, `nodemailer`, and `zod` from that artifact. The import did not call the handler.

Workspace checks from the repository root:

- `pnpm test`: API 221, player UI 43, admin web 29, game engine 19, UI tokens 5. No failures.
- `pnpm typecheck`: 14 of 14.
- `pnpm lint`: 10 of 10.
- `pnpm format:check`: passed.
- `pnpm build`: 7 of 7.

## 6. Deployment prerequisites

Safe to use as written:

- `Stage` from the matching parameter file.
- `EmailWorkerEnabled=false` and `PushWorkerEnabled=false`.
- Empty SMTP and push parameters. Do not pass them.
- Table name `brainarena-${Stage}-app`, derived by the template.
- Region `us-east-1`, chosen on the deploy command. It is not stored in the parameter file.

Required before either stack is created:

- Explicit approval to deploy that stage.
- Confirmation that the caller is still account `796174527529` and the command region is `us-east-1`.
- Agreement on the stack name, `brainarena-dev` or `brainarena-prod`.

Required only when a later change turns a worker on:

- Email: `SmtpHost`, `SmtpPort`, `SmtpSecure` (`true` or `false`), `SmtpUsername`, `SmtpPassword`, and `SmtpFrom`, plus `EmailWorkerEnabled=true`.
- Push: one complete provider, plus `PushWorkerEnabled=true`. The provider is an Expo access token, or all three FCM fields, or all four APNs fields, or all three web-push fields.
- The template rules reject an enabled worker whose fields are empty. The worker still fail-closes if the stricter application validator rejects a non-empty value.

This plan does not invent a sender address, a domain, or a provider credential. Cognito's default email sender has a low daily limit. A custom mail domain is not configured.

The local CLI identity has administrator access. That is why the deploy command below is written here and was not executed.

## 7. Deployment sequence

CloudFormation creates one stack. The references inside the template order the resources. Do not create the table, pool, queues, or functions as separate stacks.

Within the stack, resources with no dependency can be created together: the table, both dead-letter queues, the user pool, and the three log groups. Work queues depend on their dead-letter queues. The managed policy depends on the table. The app client depends on the pool. The API role depends on the policy and both work queues. Each worker role depends on its queue and the table. `ApiFunction` depends on its log group, its role, the HTTP API, the table, the pool, the client, and both queue URLs. Each worker depends on its log group, its role, and its queue. SAM then creates the two event source mappings from those function events. Alarms and the dashboard depend on the function names, queue names, and table name.

The disabled mappings mean the worker functions and queues can exist while no worker polls. The API can enqueue. Messages wait until a later approved activation.

When DEV deployment is approved, from the repository root:

```powershell
sam build --template-file infrastructure/template.yaml
sam deploy --template-file .aws-sam/build/template.yaml --stack-name brainarena-dev --region us-east-1 --capabilities CAPABILITY_NAMED_IAM --parameter-overrides Stage=dev EmailWorkerEnabled=false PushWorkerEnabled=false
```

Do not add `--guided`. Do not add SMTP or push parameters. `CAPABILITY_NAMED_IAM` is required because the roles and the managed policy set their names.

After that stack is created, read its outputs. Confirm the table is on-demand with point-in-time recovery, both event source mappings are disabled, and the API URL belongs to this stack. Do not create Cognito users as part of this plan.

PROD repeats the same two commands only after its own approval, with `--stack-name brainarena-prod` and `Stage=prod EmailWorkerEnabled=false PushWorkerEnabled=false`.

Three SAM CLI source buckets already exist in the account. A future deploy can upload artifacts to one of them. This plan does not create a bucket.

## 8. Expected costs

There is no hourly computer, NAT gateway, provisioned Lambda concurrency, or provisioned DynamoDB capacity. No budget resource is added. These are published US East (N. Virginia) rates from [cost-optimization.md](cost-optimization.md). They are not a bill. Read the price pages again before the first month is reviewed.

Because no BrainArena table exists, combined point-in-time recovery storage is zero today. The published example charges `$0.20` per GB-month. The `$5` combined DEV + PROD target is crossed when the average combined table size reaches 25 GB. The template cannot stop the charge. The monthly size check in the cost document is the control. Do not turn recovery off to meet the target unless a separate approval says so.

After both stacks exist for a full month:

- 42 standard alarms at `$0.10` each. The account allowance is 10 alarm metrics. If that allowance is still free, the list price is `$3.20`. If it is already used, the list price is `$4.20`. Alarms bill while they exist, including hours with no data.
- 2 dashboards. The account allowance is 3 dashboards of up to 50 metrics. These two fit when that allowance is free. Another dashboard in the account is `$3` per month.
- Log ingestion is about `$0.50` per GB and storage about `$0.03` per GB-month, after a 5 GB account allowance. DEV keeps logs 14 days. PROD keeps logs 90 days. Empty groups do not ingest.

Lambda, HTTP API calls, DynamoDB requests, SQS FIFO requests, and Cognito monthly active users bill when they are used. Empty queues do not add a request charge. An idle function does not add a duration charge. The 25 GB DynamoDB storage allowance and the 10,000-user Cognito allowance are shared by the account or organization. DEV and PROD do not each receive a full allowance. This account already has other DynamoDB tables, so the 25 GB allowance is not reserved for BrainArena.

## 9. Known limitations

- No production origin is allowlisted. Browsers on a future public site cannot call the API until an origin is approved and added.
- The player pool allows self-registration once the API is public. Admin groups are not created by the stack.
- Refresh tokens cannot be redeemed by this client and cannot be revoked while `EnableTokenRevocation` is false.
- Workers that are later activated still deliver at least once. Dead-letter messages are not replayed.
- Account deletion does not erase stored items.
- Point-in-time restore creates a new table. The template does not run a restore.

## 10. Rollback and recovery

DEV stack deletion removes the table, pool, queues, functions, log groups, alarms, and dashboard. DEV has no deletion protection. Deleting DEV discards whatever was written there.

PROD stack deletion does not remove the table or the pool. Deletion protection blocks that delete. `Retain` keeps both if protection is later turned off. Turning protection off is a separate approval. PROD queues, functions, roles, alarms, and the dashboard are removed with the stack. Queue messages, including dead letters, go with them.

Leaving `EmailWorkerEnabled` and `PushWorkerEnabled` at `false` is the rollback for delivery. It does not require a provider change. A disabled mapping stops polling. Messages already in the queue remain until they expire: 4 days on a work queue and 14 days on a dead-letter queue.

Point-in-time recovery can restore a table to a new table. Pointing the functions at that new table is an approved follow-up, not part of this plan.

## 11. Actions that require approval

1. Deploy the DEV stack with the command in section 7.
2. Choose or confirm the stack name `brainarena-dev`.
3. Deploy the PROD stack, as its own decision, after DEV is reviewed.
4. Choose or confirm the stack name `brainarena-prod`.
5. Supply SMTP or push provider values, and set either worker flag to `true`.
6. Create Cognito users or admin groups.
7. Add a production browser origin.
8. Turn off point-in-time recovery, or turn off production deletion protection.
9. Add a notification target to an alarm.
10. Add any AWS service that is not already in the template.

Until item 1 is approved, DEV deployment has not begun. Until item 3 is approved, PROD deployment has not begun.
