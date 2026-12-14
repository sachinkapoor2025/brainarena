# Phase 10 Step 9 — Security hardening

This review covers the SAM template, the three execution roles, the player user pool, the HTTP API, and the application checks those resources rely on. DEV and PROD stay separate stacks. The approved region remains `us-east-1`. Point-in-time recovery stays on. Production deletion protection stays on. No new AWS service was added. This repository did not deploy the template and did not create or change an AWS resource.

## 1. Findings

Three gaps were closed in the template.

- The table name was an optional parameter. A deploy could pass the other stage's name. The name is now always `brainarena-${Stage}-app`.
- The email and push roles could read or write any item in the stack table, including a challenge answer. Each role is now limited to the partition prefixes its code uses.
- The player pool had deletion protection in production but no stack retention. Production now retains the pool on stack deletion and on replacement, matching the table.

The rest of the approved design already matched the security constraints. No NAT gateway, VPC, provisioned concurrency, provisioned DynamoDB capacity, identity pool, WAF, or secret store was present, and none was added.

## 2. IAM

Each function has its own role. The trust policy of each role allows only `lambda.amazonaws.com` to call `sts:AssumeRole`. There is no `AdministratorAccess`, no `Action: *`, and no Cognito IAM action.

| Role | What it can do | What it cannot do |
| --- | --- | --- |
| `brainarena-${Stage}-api` | `GetItem`, `PutItem`, `Query`, and `TransactWriteItems` on this stack's table. `SendMessage` on this stack's email and push queues. Create a log stream and put events in this function's log group. | Receive or delete queue messages. Call Cognito. Read the other stage. |
| `brainarena-${Stage}-email-worker` | Receive, delete, read attributes, and change visibility on this stack's email queue. `GetItem` and `PutItem` on this stack's table when the partition key matches `JOB#*`. Write this function's log group. | Send messages. Query. Touch `CHALLENGE#`, `PLAYER#`, or the push queue. |
| `brainarena-${Stage}-push-worker` | The same queue actions on this stack's push queue. `GetItem`, `PutItem`, `Query`, and `TransactWriteItems` when the partition key matches `JOB#*`, `PLAYER#*`, or `PUSH#*`. Write this function's log group. | Send messages. Touch `CHALLENGE#` or the email queue. |

The log resource ends in `:*` because CloudWatch assigns the stream name. That is the only resource wildcard. `GetQueueAttributes` and `ChangeMessageVisibility` stay because the SQS event source and partial batch failure use them. They are limited to that worker's queue.

The API still has no partition condition. Scoring and the other repositories use many prefixes, including the private answer row `CHALLENGE#<id>` / `ANSWER`. The catalogue rejects an `answerId` from the client and does not return that row.

A push query uses partition `PLAYER#<id>` and sort prefix `PUSH#`. IAM cannot express the sort prefix, so the push role can address other items in that player partition. Email and push jobs both use `JOB#`. IAM cannot express the sort key that separates `STATE` from `PUSH`. Neither of those leftovers includes the answer row.

## 3. Cognito

The pool is a public player pool. The username is email, email is auto-verified, and players may register themselves. There is no identity pool, no social provider, and no admin sign-in flow. The app client has no secret. Its only auth flow is `ALLOW_USER_PASSWORD_AUTH`. `PreventUserExistenceErrors` is enabled. Access and ID tokens last 1 hour. The refresh token validity is 30 days.

`ALLOW_REFRESH_TOKEN_AUTH` is not enabled, so this client cannot redeem a refresh token. `EnableTokenRevocation` stays false. Cognito will not revoke a refresh token through `GlobalSignOut` or `RevokeToken` while that setting is off. The application does not store a refresh token. `POST /auth/sign-out` calls `GlobalSignOut` with the access token, revokes the local device session for `origin_jti`, and still returns `refreshRevocation: "not_connected"`. A later API call that presents a revoked `origin_jti` is rejected by the device-session check. Turning revocation on, or allowing the refresh flow, waits for an end-to-end design. This step does not change either setting.

Admin routes read `cognito:groups` from the verified access token. A client-supplied role is ignored. More than one known admin role is unauthorized. The template does not create admin groups. A player cannot assign a group to themselves.

The password policy remains the approved minimum of 8 characters with no required character classes. MFA stays off. Those are product settings, not an oversight in this step.

Production deletion protection on the pool stays `ACTIVE`. Production `DeletionPolicy` and `UpdateReplacePolicy` are now `Retain`.

## 4. Lambda

The API function is 256 MB with a 10-second timeout. Each worker is 256 MB with a 30-second timeout. None of them set reserved or provisioned concurrency. None of them join a VPC.

The API environment carries the stage table, the stage pool, the stage client, and the two queue URLs. It does not carry SMTP settings or a push private key. Worker provider values are CloudFormation parameters with empty defaults. Password and private-key parameters are `NoEcho`. The parameter files do not set them. The workers stay inactive unless the activation flag is `true` and `readSmtpConfig` or `readPushProviderConfig` accepts a complete provider. An inactive worker fails the batch and does not deliver.

Unexpected API exceptions return `internal_error` and log only that code. The log helper drops authorization, password, token, recipient, push token, and private-key fields. The packager refuses to copy `.env` files or `.pem` files into the artifact.

## 5. Data protection

The table uses the AWS-owned encryption key, on-demand billing, TTL on `ttl`, and point-in-time recovery. Production deletion protection stays on, and production stack deletion retains the table. Development still deletes its table with the stack.

Queues use SQS-managed encryption. They have no queue policy, so they are not public. Dead-letter queues have no redrive. Nothing in the template replays or deletes a dead-letter message.

There is no path that trusts a client-supplied player id, subject, or role. Private challenge answers stay on `CHALLENGE#<id>` / `ANSWER`. The player catalogue rejects `answerId` and does not publish the answer key.

Account deletion and privacy rules are unchanged. Deletion still does not erase stored items.

## 6. API security

API Gateway has no JWT authorizer and no CORS configuration. The Lambda accepts every method and path, and the application decides.

Intentionally public routes are the auth commands, guest-session create and read, `GET /daily`, and `GET /seasons/current`. Those routes still reject a client identity or role. Leaderboards, the catalogue, profiles, attempts, and reports require a guest credential or a verified access token. Every `/admin/` route requires a verified access token and exactly one server-side admin role.

Input validation stays in the existing schemas. Failed token checks return a generic authentication error. CORS allows only `localhost` and `127.0.0.1`. A production origin is not configured, and this step does not invent one.

## 7. Communications

The email and push workers use separate roles, queues, and handlers. FIFO sends still set `MessageGroupId` and `MessageDeduplicationId`. Delivery stays at-least-once. Promotional push is not inferred from email consent. The activation flags default to `false` in the template and in both parameter files. A dead-letter message is only alarmed. It is not replayed.

## 8. DEV and PROD isolation

`Stage` is `dev` or `prod`. Names, role ARNs, queue ARNs, log groups, and the table name all include that stage. IAM resources are `GetAtt` or `Sub` values from the same stack. A role cannot name the other stage's table or queue. The parameter files set only the stage and the two disabled worker flags.

## 9. Corrections

- Removed the `TableName` parameter and the `UseDefaultTableName` condition.
- Removed `TableName` from `infrastructure/parameters/dev.json` and `infrastructure/parameters/prod.json`.
- Limited the email ledger statement to partition keys matching `JOB#*`.
- Limited the push ledger statement to partition keys matching `JOB#*`, `PLAYER#*`, or `PUSH#*`.
- Set production `DeletionPolicy` and `UpdateReplacePolicy` on `PlayerUserPool` to `Retain`.

`services/api/src/security-template.test.ts` locks those properties. Existing template tests still cover the Cognito client, worker activation, queue IAM, and log redaction.

## 10. Remaining risks

- Refresh tokens are not revocable with the current client settings. Sign-out does not call a refresh-token revoke API.
- The push role can address every item in a `PLAYER#` partition. The email and push roles can address every `JOB#` item. Closing that further needs a key change, which this step does not make.
- The API role can read answer rows. That access is what scoring uses. The answer is not an API response field.
- When a later deploy supplies SMTP or push credentials, those values live in the worker environment. They are not in source. This step does not add a secret store.
- The HTTP API is public at the gateway. Authentication is in the application. There is no WAF.
- Production browser origins are not allowlisted. Add one only after the origin is chosen.
- MFA is off and the password policy is the approved minimum. Admin groups are not defined in the template. Do not attach an admin group to a self-registered player without a separate decision.
- Production queues are deleted with the stack. The table and the player pool are the records that production retains.
- Alarms do not notify anyone. Account deletion still does not erase items.

Deploy DEV and PROD as separate stacks in `us-east-1` only after approval. Use the parameter file for that stage. Do not pass a table name. Leave both worker flags false until that stage's provider settings are supplied outside the repository.
