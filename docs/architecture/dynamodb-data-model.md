# DynamoDB data model

Phase 6 Step 5 selects one application table. The table is defined in `infrastructure/template.yaml` and is not created by this repository. Application services still default to the in-memory adapter. `BRAINARENA_PERSISTENCE=dynamodb` selects the DynamoDB adapters when a region and table name are configured.

## Why one table

The live access patterns are point reads by id and child queries by player. Guest merge, registration, ranked awards, and deletion each need to write more than one entity together. One table keeps those writes in a single `TransactWriteItems` call, with one backup setting, one encryption setting, and one IAM resource.

A table per aggregate would add many tables before most aggregates have a service. Leaderboard items use their own partition prefix, so a board query does not read player profiles. If one prefix becomes hot later, that prefix can move to its own table without changing the domain types.

No global secondary index is defined. A subject lookup and a guest-credential lookup are unique keys, so each is stored as its own item and read with a consistent `GetItem`. A GSI would be eventually consistent and would not enforce uniqueness. The conditional put on the lock item does.

## Keys

| Entity | Partition key | Sort key |
| --- | --- | --- |
| Guest session | `GUEST#<id>` | `SESSION` |
| Credential hash | `CRED#<sha256>` | `HASH` |
| Player profile | `PLAYER#<id>` | `PROFILE` |
| Cognito subject lock | `SUBJECT#<sub>` | `LOCK` |
| Published challenge | `CHALLENGE#<id>` | `PUBLISHED` |
| Answer key | `CHALLENGE#<id>` | `ANSWER` |
| Challenge attempt | `ATTEMPT#<id>` | `SESSION` |
| Ranked award | `AWARD#<owner>#<challenge>#<version>` | `AWARD` |
| Achievement | `PLAYER#<id>` | `ACH#<definition>` |
| Device session | `PLAYER#<id>` | `DEVICE#<id>` |
| Notification intent | `PLAYER#<id>` | `NOTICE#<hash>` |
| Push device | `PLAYER#<id>` | `PUSH#<token hash>` |
| Push device lock | `PUSH#<token hash>` | `LOCK` |
| Push delivery claim | `JOB#<idempotency key>` | `PUSH` |
| Report | `REPORT#<id>` | `REPORT` |
| Player report copy | `PLAYER#<id>` | `REPORT#<report id>` |
| Report queue | `MOD#REPORT` | `REPORT#<report id>` |
| Appeal | `PLAYER#<id>` | `APPEAL#<decision>` |
| Appeal queue | `MOD#APPEAL` | `APPEAL#<appeal id>` |
| Appeal id copy | `PLAYER#<id>` | `AREF#<appeal id>` |
| Deletion state | `PLAYER#<id>` | `DELETION` |
| Idempotency | `IDEM#<key>` | `KEY` |
| Audit | `AUDIT#<actor>` | `AT#<time>#<action>#<suffix>` |
| Leaderboard row | `BOARD#<scope>#<period>#<season>#<country>` | `SCORE#<inverted>#<player>` |

Privacy, AI helper settings, and notification settings are fields on the player profile. They are not separate items. Guest progress and the merge record live on the guest session item.

Key parts are limited to letters, digits, and `_.:+@-`. The adapter rejects anything else before a write.

## Access patterns

| Need | Operation |
| --- | --- |
| Guest by id | Get `GUEST#id` / `SESSION` |
| Guest by credential | Get `CRED#hash` / `HASH`, then the guest item |
| Player by id | Get `PLAYER#id` / `PROFILE` |
| Player by Cognito subject | Get `SUBJECT#sub` / `LOCK`, then the profile |
| Published challenge | Get `CHALLENGE#id` / `PUBLISHED` |
| Answer check | Get `CHALLENGE#id` / `ANSWER` |
| Attempt by id | Get `ATTEMPT#id` / `SESSION` |
| Award by owner, challenge, and version | Get the award key |
| Achievements, devices, reports, or appeals for a player | Query `PLAYER#id` with a sort-key prefix, one page at a time |
| Report by id | Get `REPORT#id` / `REPORT`, then keep it only when `playerId` matches |
| Appeal by id | Get `PLAYER#id` / `AREF#<appeal id>` |
| Deletion state | Get `PLAYER#id` / `DELETION` |
| Idempotency | Get `IDEM#key` / `KEY` |
| Email delivery claim | Get `JOB#<idempotency key>` / `STATE` |
| Leaderboard page | Query the board partition, highest points first |

Normal workflows do not scan. The IAM policy does not grant `dynamodb:Scan` or `dynamodb:DeleteItem`. The port has no delete method, so this step cannot erase a player by removing rows.

List queries use an opaque cursor that encodes the last evaluated key. A cursor for a different partition is rejected. The default page size is 50 and the maximum is 100. `GET /players/me/sessions` returns those cursors for device rows. `GET /reports` reads `REPORT#` under the player partition, in report-id order. `GET /appeals` reads `APPEAL#` under the same partition, in decision-id order. `AREF#` does not match the `APPEAL#` prefix. `GET /admin/reports` queries `MOD#REPORT` with prefix `REPORT#`. `GET /admin/appeals` queries `MOD#APPEAL` with prefix `APPEAL#`. `GET /admin/appeals/:appealId` is a point get of that queue item. `GET /players/me/achievements` queries `ACH#` under the signed-in player. World and country leaderboard reads are registered. They do not query `BOARD#` while no season is active and a lifetime ranking is not configured. The smallest later write, once a period is approved, is one `SCORE#` item in that existing partition inside the award transaction. That is not a new table or index. Administrative award history queries one player's `ACH#` prefix. Player administration reads `PLAYER#id` and the existing `DEVICE#`, `ACH#`, `REPORT#`, and `APPEAL#` prefixes under that player. It does not scan and adds no key. No global secondary index was added.

A player directory page is not possible with these keys. `Query` needs one partition key, and each profile is `PLAYER#<id>` / `PROFILE`, so the players do not share a partition. `SUBJECT#<sub>` / `LOCK` is a point get for one Cognito subject. The table defines only `pk` and `sk`, and the IAM policy does not grant `Scan`. Display name, country, and account status are profile fields, not keys. A future list needs a summary item under one shared partition, written when a player is registered and updated when that summary changes, for example `PLAYER#DIRECTORY` / `ITEM#<playerId>`. That item would store only the list fields an admin may see: player id, display name, country code, age category, and account status. Cursor pagination would query that partition. The extra item is another write on registration and on every summary change, and it stores one more row per player. A GSI is the other option and is not defined. Neither change is made here.

## Items that are stored only as a pattern

These prefixes are the intended shape. No service writes them in this step, and no fictional catalogue is seeded.

| Future record | Intended key |
| --- | --- |
| Player or guest progression | `PLAYER#<id>` / `PROGRESS` or `GUEST#<id>` / `PROGRESS` |
| Zone mastery | `PLAYER#<id>` / `ZONE#<slug>` |

`PLAYER#<id>` / `NOTICE#<hash>` is the security publication intent in the key table above. A new device session writes it. It stays `pending` until the push queue accepts the job, then `queued`. It is not an inbox. The inbox route stays unregistered.

Content studio writes `CONTENT#<id>` / `VERSION#<n>` for each version and `CONTENT#LIST` / `ITEM#<id>` for the latest summary. The summary omits the answer id and stores the review decision. A version read omits the answer id unless that role can draft the version, review it, or publish it. Publishing also writes `CHALLENGE#<id>` / `PUBLISHED` and `CHALLENGE#<id>` / `ANSWER`. The list partition exists because the table has no scan and no status index. Filters apply after that partition is read. `GET /challenges` queries one page of that partition, then point-gets the published pointer for the rows on that page only. The cursor is bound to the requested filter. It returns the published pointer, not a later draft, and it does not return the answer item. No fictional catalogue is seeded. No new key was added.

Mastery thresholds stay unset. Puzzle Zone and What If? numbers are not invented here. A ranked award writes `PROGRESS` under the existing player or guest partition. That one item holds the five zone counts. `ZONE#` items are not written. Game management does not add a table or a key. It reads content versions, published challenges, and award items. Daily assignment and season records are not written. A challenge attempt stores the published version it started. That version item is not rewritten when a later version is published. Achievement management does not add a table or a key. It reads `ACH#` awards for one player and does not write a definition, a mastery level, or a job.

## Transactions

```mermaid
sequenceDiagram
  participant Service
  participant Adapter
  participant Table
  Service->>Adapter: commitMerged(session, idempotency, audit)
  Adapter->>Table: TransactWrite guest, idempotency, audit
  Note over Table: Guest condition allows the write only when the merge target is empty or already this player, and the revision matches
  Table-->>Adapter: success or cancelled
  Adapter-->>Service: stored merge or guest_merge_conflict
```

A second merge into another player fails the condition. The first player's points and achievement ids stay as one stored total. The transaction does not add a second copy.

```mermaid
sequenceDiagram
  participant Service
  participant Adapter
  participant Table
  Service->>Adapter: commitOutcome(session, ranked award, idempotency, audit)
  Adapter->>Table: TransactWrite attempt, award, idempotency, audit
  Note over Table: Award put succeeds only when the award is absent or the same scoring-v1 result
  Table-->>Adapter: success or duplicate_award
```

Reveal, replay, and practice do not pass an award. A zero-point or non-ranked award is rejected before the write. If a second ranked result differs, the whole transaction is cancelled, so the attempt and the ledger stay together.

```mermaid
sequenceDiagram
  participant Service
  participant Adapter
  participant Table
  Service->>Adapter: commit(player status, deletion state, idempotency, audit)
  Adapter->>Table: TransactWrite deletion, profile, subject lock, idempotency, audit
  Note over Table: A new grace end cannot replace an existing one. Status deleted is refused.
```

Registration writes the profile, the subject lock, the idempotency record, and the audit record in one transaction. The subject lock uses `attribute_not_exists` or the same player id. Two creates for one Cognito subject cannot both commit.

Opening a session, submitting an answer, and taking a hint write the attempt item and the idempotency item in one transaction. The attempt put requires a new id or the revision read for that command. The idempotency put requires the key to be absent. If either condition fails, neither item changes. A retry of the same request reads the stored key and returns that session. A different payload for the same key conflicts. Those writes are not part of the award transaction. A lost update against a different key returns a conflict instead of retrying the command.

## Idempotency

The idempotency item is written in the same transaction as the guest merge, registration, ranked award, deletion request, session open, answer, or hint it protects. The condition accepts the item only when it is new or the operation and request hash already match. A different hash does not overwrite the record.

A new report writes `REPORT#<id>` / `REPORT`, `PLAYER#<id>` / `REPORT#<id>`, `MOD#REPORT` / `REPORT#<id>`, the idempotency item, and the audit item in one transaction. A new appeal writes `APPEAL#<decision>`, `AREF#<appeal id>`, `MOD#APPEAL` / `APPEAL#<id>`, the idempotency item, and the audit item the same way. The appeal document includes `explanation`. That text is not a key, and the audit item does not copy it. Those creates use `attribute_not_exists` on every new item, including the idempotency item. A concurrent duplicate cancels the whole transaction, so a retry cannot leave a second report or a second appeal. The service then reads the stored idempotency item and returns the original record when the hash and player match. An administrative transition updates the canonical item, the player copy or appeal reference, and the queue item in one transaction. Each put requires the current revision and the previous status. The audit item records the action and actor, not the explanation.

Cancellation has no new idempotency key. A repeated cancel of an already active account does not write a second audit record.

## Guest credentials

The credential is `gst_` plus 16 bytes from `randomBytes`. Lookup stores `sha256(credential)` as the credential item key. The raw secret is not an attribute. Verification hashes the presented secret and reads that key. The hash cannot be reversed.

The in-memory adapter still keeps the secret so a repeated create on that adapter can return it. DynamoDB `secretFor` returns null. A retry then reports that the credential was already issued and cannot be recovered. The client must keep the secret from the first response. Rotation is a future replacement of the hash pointer. This step does not add a rotation route. Expiry remains the guest session clock, not the hash.

Hashes and secrets are not written to logs. SDK errors are remapped to a fixed message before they leave the port.

## Email delivery claims

The email worker writes one item per idempotency key: `JOB#<idempotency key>` / `STATE`, entity `email_delivery`. This is the existing table. It is not a new table or index, and it is not the registration idempotency item `IDEM#<key>` / `KEY`, which can share the same key string. Attributes are `status` (`open`, `sending`, `sent`, or `failed`), `claimId`, `claimedAt`, `completedAt`, `jobId`, `templateId`, and `failureCode`. The recipient, the rendered body, the queue body, and credentials are not attributes.

A claim is a conditional put. A new item requires the key to be absent. A replacement requires the observed `open` item, or a `sending` item whose claim id and claim time still match and whose claim is at least 120 seconds old. A live `sending` item makes the other worker return in progress and leave the queue message retryable. `sent` and `failed` items are not reclaimed. The lease is not extended during SMTP, so a send that lasts longer than 120 seconds can overlap a second send. `sent` is a later conditional put, and only after SMTP has accepted the message. Those two steps are not one transaction. A crash after acceptance and before the `sent` write leaves `sending` until the lease ends, and the next worker can send a second copy. That is not exactly-once delivery. `failed` is written for a permanent SMTP rejection, an invalid job, or an invalid template. An unparseable body is stored under a hash of the queue message id, not under the body. Replaying a `sent` or `failed` item does not send again. The production handler in `services/api/src/handlers/email-worker.ts` uses this item through the same document client as the API. It does not fall back to an in-memory ledger. The API server does not start that handler.

The port has no delete, so a transient release overwrites `sending` with `open`. There is no TTL. The queue and its dead-letter queue are not created. When they are, the queue needs a redrive policy, a visibility timeout longer than the 120-second lease plus one SMTP attempt, and a receive limit for messages that remain in `batchItemFailures` (a live claim, a transient SMTP error, or a failure row that could not be written). Permanently failed messages are omitted from `batchItemFailures` only after the `failed` row exists, so the durable item is the investigation record once SQS deletes the message. A dead-letter queue would keep the raw message for the messages that stay retryable. Controlled redrive is an operator action after reading `failureCode`. It is not an admin route, and it must not send when the item is `sent` or `failed`.

## Push devices and delivery claims

A push registration is `PLAYER#<id>` / `PUSH#<sha256 of the token>`, entity `push_device`. Attributes are `playerId`, `tokenHash`, `platform`, `status`, `updatedAt`, and `deliveryChannel`. The channel is the credential the dispatcher needs. It is not returned by the HTTP route and it is not written to logs. The sort key is the hash, not the raw token. `PUSH#<hash>` / `LOCK` stores `playerId` and `status` and does not store the channel. A transaction writes the device and the lock. An active lock for another player fails the claim. Deactivation sets both items to `inactive`. The port has no delete. A new authentication session writes `DEVICE#<id>` and `NOTICE#<hash>` in one transaction. The hash is not the session id. The notice stores `pending` or `queued`, the player id, and `security_alert`. It does not store the session id. Device and achievement lists use their own prefixes, so the notice is not returned as a session or an award. No new table or index was added.

Push delivery is `JOB#<idempotency key>` / `PUSH`, entity `push_delivery`. It can share a partition key string with an email claim and uses a different sort key, so the two claims do not overwrite each other. Attributes are `status`, `claimId`, `claimedAt`, `completedAt`, and `jobId`. The token, the rendered text, and credentials are not attributes. The claim rules match email: a live `sending` item is exclusive, an expired 120-second claim can be reclaimed, and `sent` and `failed` cannot. Provider acceptance and the `sent` write are separate. That is not exactly-once delivery. There is no TTL. The production handler is `services/api/src/handlers/push-worker.ts`. It writes this item through the same document client when DynamoDB mode, a region, a table name, and at least one provider setting are present. Missing configuration returns the message in `batchItemFailures` and does not open an in-memory ledger. A live `sending` claim stays retryable. An expired claim can be taken. `sent` and `failed` are not reclaimed. Transient provider errors release the claim to `open`. Permanent failures and a job whose devices are all invalid stay `failed`, and those messages are omitted from `batchItemFailures` only after that row exists. The queue, its dead-letter queue, and the function are not created. When they are, the queue needs a redrive policy, a visibility timeout longer than the 120-second lease plus one provider attempt, and a receive limit for messages that remain retryable. A complete provider setting constructs that HTTP client. Tests inject HTTP and do not contact the provider. An incomplete setting does not construct a client.

## TTL

Guest items set `ttl` to the last activity plus the 30-day inactivity window. Device items set `ttl` to the absolute session end. Both values are housekeeping for DynamoDB's asynchronous TTL. They are not the expiry decision.

`guestSessionExpired` and the registered-session checks use the injected server clock. An item can remain after business expiry until TTL deletes it, and a past `ttl` does not by itself expire a session. Idempotency keys, awards, players, deletion rows, audit rows, email delivery claims, and push delivery claims have no TTL. Deleting them on a timer would let a retry repeat a merge, an award, a deletion request, or a welcome email.

Account deletion does not use TTL. The grace duration is still unset, and this step does not write a deadline of its own.

## Backup, encryption, and billing

The template sets on-demand billing, point-in-time recovery, encryption at rest with an AWS-owned key, and TTL on the attribute `ttl`. Production stacks enable deletion protection and retain the table if the stack is deleted or the resource must be replaced. Development stacks leave deletion protection off. DEV and PROD table names are `brainarena-dev-app` and `brainarena-prod-app`, taken from `Stage`. They are not parameter overrides. The template does not set an AWS region. The region is the stack region chosen when a deploy is approved. Retention, restore, and the current IAM actions are in `docs/phase-10/dynamodb-infrastructure.md`.

## Limitations

The template has not been deployed. Unit tests use an in-process port that enforces the same conditions. They do not call AWS. There is no deletion worker, no permanent erase, and no grace duration. Leaderboard projection, progress, and mastery have key patterns and, where an interface already existed, a read or write method. Content studio writes versions and publishes a challenge. No catalogue is seeded. Throttling is reported as unavailable and is not retried inside the adapter.
