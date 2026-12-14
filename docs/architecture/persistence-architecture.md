# Persistence architecture

Application services depend on the repository interfaces in `services/api/src/modules/repositories.ts`. They do not import a DynamoDB client. Scoring stays in `@brainarena/game-engine`. Account, merge, and award decisions stay in the services. The adapters enforce uniqueness, revision checks, and atomic writes.

## Compositions

| Composition | When it is used | What it stores |
| --- | --- | --- |
| `createMemoryAdapters` | Default local server and the existing service tests | Isolated maps inside one application. The guest secret is kept so a repeated create can return it. Restarting the process drops the data. |
| `createDynamoAdapters` | `BRAINARENA_PERSISTENCE=dynamodb` with region and table name set | The single application table described in `dynamodb-data-model.md`. The guest secret is not stored. |

`createApplication` accepts either composition. Tests inject the in-memory adapters or a DynamoDB adapter bound to an in-process port. The production port is created inside one `createAwsDynamoPort(region)` call. There is no module-level client.

Missing or malformed `BRAINARENA_AWS_REGION` or `BRAINARENA_DYNAMODB_TABLE_NAME` stops startup when DynamoDB mode is selected. The process does not substitute a region, an account, or a table name. Unset persistence mode stays in memory, so unit tests do not need AWS credentials.

## Adapter boundary

DynamoDB items keep a `doc` attribute that maps back to the domain type, plus the attributes used in conditions: `revision`, `mergeTarget`, `cognitoSubject`, `status`, `graceEndsAt`, and, on a device row, `playerId` plus `revokedAt` once the session is revoked. Domain objects do not gain a revision field. A failed condition is classified in the adapter (`guest_merge_conflict`, `duplicate_award`, `deletion_conflict`, `revision_conflict`, `cognito_subject_taken`) and the service returns the existing API error. The AWS error text is discarded.

`TransactWriteItems` is used where two records must change together:

- Registration: profile, subject lock, idempotency, audit.
- Guest merge: guest session, idempotency, audit.
- Ranked completion: attempt, award, idempotency, audit.
- Deletion request or cancel: deletion state, profile, subject lock, and the idempotency or audit record when there is one.
- Report create: canonical report, player report copy, idempotency, and audit. Every put requires the item to be absent.
- Appeal create: appeal by decision, appeal-id copy, idempotency, and audit. Every put requires the item to be absent.

A cancelled transaction writes none of those items. The adapter does not retry the transaction. A caller may retry only because the idempotency key and the conditions make the replay safe.

## What is implemented and what is only defined

Implemented and covered by tests that do not call AWS:

- Serialization of the domain records the services already use.
- Conditional guest merge, including a concurrent merge into two players.
- One Cognito subject to one player.
- One ranked award per owner, challenge, and version, in the same transaction as the attempt.
- Rejection of a reveal-style award.
- Deletion request, duplicate grace end, cancel, repeated cancel, and refusal to store `deleted`.
- Credential hashing, verification, and the absence of the raw secret.
- Cursor pages for achievements, device sessions, and leaderboard rows.
- Device-session create, player-scoped list, and conditional revoke on `DEVICE#<origin_jti>`.
- Report create with the canonical item and the player copy in one conditional transaction, plus a player-scoped page.
- Appeal create with the decision item and the appeal-id copy in one conditional transaction, plus a player-scoped page. Both appeal items store `explanation` inside the existing appeal document.
- Business expiry from the server clock while the item is still present.

Defined in the SAM template and not created in an account:

- Table, keys, TTL attribute, point-in-time recovery, encryption, on-demand billing, deletion protection for production, and the least-privilege managed policy.
- DEV and PROD parameter files with table names only.

Not implemented:

- A live table, a deploy, Cognito resources, or GitHub Actions.
- A deletion worker, a grace duration, or a delete of player data.
- A notification inbox route or a scheduler. Preference fields stay on the player profile at `/players/me/ai-preferences` and `/players/me/notification-preferences`. Welcome mail is a separate job queued after profile creation. It does not read those preference fields. A replay of the same registration key can enqueue that job again, and the queue keeps one copy. A new device session and its `NOTICE#` intent commit together on the existing table, including when the push queue is absent. The intent stays `pending` until the queue accepts it. A later admission enqueues that same key, and a `queued` intent is not enqueued again. There is no sweeper. The intent is not a new table or index. Guest sessions, achievement grants, daily assignment, and password change do not enqueue. The worker stores the claim on the existing table at `JOB#<idempotency key>` / `STATE`. That item has no TTL and does not store the recipient. The SQS handler composes that ledger with `createAwsDynamoPort` when DynamoDB mode, region, table name, and SMTP settings are all present. Any missing setting returns the queue message as a batch failure and does not open the in-memory ledger. The API server does not start the handler. The template does not add a table, an index, a queue, a function, or a dead-letter queue. Push registration is `POST /players/me/push-devices`. The device row is `PLAYER#<id>` / `PUSH#<token hash>` and the ownership lock is `PUSH#<hash>` / `LOCK`. A push job claims `JOB#<idempotency key>` / `PUSH`. The dispatcher is not an email worker and it does not call Expo, FCM, APNs, or a web push service. The SQS handler is `services/api/src/handlers/push-worker.ts`. Missing DynamoDB or provider settings return the message as a batch failure and do not open the in-memory ledger. A complete provider setting constructs that HTTP client. Tests inject HTTP and do not contact the provider. An incomplete setting does not construct a client. No push queue or function is created.
- `GET /leaderboards/world` and `GET /leaderboards/countries/:countryCode` are registered and return no ranking rows. `GET /players/me/achievements` reads one player's stored awards. A grant route is not a write. Administrative award history reads one player's stored awards. Player report and appeal routes are registered. Administrative report and appeal routes read and update the same records.
- A Cognito `RevokeToken` or global sign-out call. Device rows are application state on `PLAYER#<id>` / `DEVICE#<origin_jti>`.
- A catalogue publisher or a leaderboard writer. The `BOARD#` query exists. Product reads do not call it until a ranking period is approved.
- DynamoDB Local. The in-process port is the required test double.

## Operational errors

| Failure | Adapter result |
| --- | --- |
| Missing item | `null` from the finder |
| Conditional check or transaction cancel | Domain conflict, or a revision conflict |
| Throttling, throughput, or a transaction conflict | Unavailable. No automatic retry |
| Validation or a missing table | Rejected. No automatic retry |

Pagination stops after one page. The next cursor is returned to the repository caller. Nothing loops until the table is exhausted.
