# Phase 10 Step 6 — DynamoDB infrastructure

The application uses one table per stack. DEV and PROD are separate stacks in `us-east-1`, so they do not share a table. This repository does not deploy the template and does not create or change a table in AWS.

The key schema is unchanged: partition key `pk` (S) and sort key `sk` (S). There is no global or local secondary index. The approved item prefixes stay in `docs/architecture/dynamodb-data-model.md`.

## Table

| Setting | Value |
| --- | --- |
| Resource | `AppTable` |
| Name | `brainarena-${Stage}-app`. There is no name override. |
| DEV | `brainarena-dev-app` |
| PROD | `brainarena-prod-app` |
| Billing | `PAY_PER_REQUEST` |
| Encryption | `SSEEnabled: true` with the AWS-owned key. No customer KMS key. |
| Point-in-time recovery | `PointInTimeRecoveryEnabled: true` |
| TTL | Attribute `ttl`, enabled |
| Deletion protection | On only when `Stage` is `prod` |
| Stack deletion | `Retain` in production, `Delete` in development |
| Replacement | `UpdateReplacePolicy` matches the stack-deletion policy |

The three functions read `BRAINARENA_DYNAMODB_TABLE_NAME` from `!Ref AppTable` and `BRAINARENA_AWS_REGION` from `!Ref AWS::Region`. Application code takes the table name from that environment variable. It does not embed `brainarena-dev-app` or `brainarena-prod-app`.

## IAM

The document client in `services/api/src/adapters/dynamodb/aws-port.ts` sends four commands: `GetItem`, `PutItem`, `Query`, and `TransactWriteItems`. A transaction contains only conditional puts. Queries use the base table key and do not set `IndexName`. The port has no scan, delete, update, or batch command.

`UpdateItem`, `TransactGetItems`, `ConditionCheckItem`, and `index/*` were removed from the API policy because no repository call uses them. A conditional expression is part of `PutItem`, not a `ConditionCheck` transaction action.

| Role | Actions | Resource |
| --- | --- | --- |
| API `brainarena-${Stage}-api` | `GetItem`, `PutItem`, `Query`, `TransactWriteItems` | This stack's table ARN |
| Email worker | `GetItem`, `PutItem`, only when the partition key matches `JOB#*` | This stack's table ARN |
| Push worker | `GetItem`, `PutItem`, `Query`, `TransactWriteItems`, only when the partition key matches `JOB#*`, `PLAYER#*`, or `PUSH#*` | This stack's table ARN |

The API role covers player, guest, attempt, award, progression, content, moderation, audit, idempotency, and device-session repositories. Those repositories use the same port, including the private answer row. The email worker only reads and writes `JOB#<key>` / `STATE`. The push worker queries `PLAYER#<id>` with sort prefix `PUSH#`, and writes the device row, the `PUSH#<hash>` lock, and `JOB#<key>` / `PUSH`. The sort key is not an IAM condition. A push query can still address other items in that player partition. An email write can still address another `JOB#` item. Neither worker can address `CHALLENGE#`.

No role has `AdministratorAccess`, `dynamodb:*`, `Scan`, or `DeleteItem`. A role in one stack cannot name the other stage's table.

## Persistence

Conditional puts and `TransactWriteItems` are unchanged. Guest merge, registration, ranked awards, deletion state, idempotency, and device-session creation still commit through that port. Scoring, mastery, leaderboard rules, and account-deletion policy are unchanged.

Guest items set `ttl` to last activity plus the 30-day inactivity window. Device-session items set `ttl` to the absolute session end. Business expiry still uses the server clock. Idempotency rows, players, awards, deletion rows, audit rows, and email and push delivery claims do not set `ttl`.

## Backup and recovery

Point-in-time recovery is the backup mechanism already on the table. DynamoDB keeps a continuous window of 35 days. Restoring creates a new table. This template does not run a restore, and it does not add AWS Backup or a backup vault.

Production deletion protection rejects `DeleteTable`. Production `DeletionPolicy: Retain` keeps the table if the stack is deleted. A restore still needs an approved operation that points the functions at the restored table name. Development has no deletion protection, and stack deletion removes that table.

TTL deletion is asynchronous and can lag the timestamp. It is not a backup and it is not account erasure. Items without `ttl` remain until a later approved deletion design writes a replacement.

## Deploy prerequisites

Deploy DEV and PROD as separate stacks in `us-east-1` after approval. Use the parameter file for that stage. Do not add an index unless a repository query requires one. Do not grant `Scan` or `DeleteItem` to make a list or an erasure path work.

## Limitations

A player directory cannot be listed. Each profile is its own partition, and the table has no index and no scan permission. Leaderboard rows have a key pattern, and no season is configured. Account deletion still does not erase items. Email and push delivery remain at-least-once: provider acceptance and the `sent` write are separate puts.
