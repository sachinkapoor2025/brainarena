# Phase 10 Step 5 — Email and push infrastructure

The SAM template defines stage-specific email and push queues, a dead-letter queue for each, and one Lambda worker for each queue. This repository does not deploy the template. No queue, function, or message was created in AWS.

DEV and PROD remain separate stacks in `us-east-1`. Names include `${Stage}`. The application reads the queue URL and region from the environment. It does not hardcode the region.

Delivery stays at-least-once. A provider or SMTP acceptance and the ledger `sent` write are separate. A crash between them can deliver another copy after the 120-second claim lease. A `sent` or `failed` claim is not sent again.

## Queues

| Queue | Name | Dead-letter queue |
| --- | --- | --- |
| Email | `brainarena-${Stage}-email.fifo` | `brainarena-${Stage}-email-dlq.fifo` |
| Push | `brainarena-${Stage}-push.fifo` | `brainarena-${Stage}-push-dlq.fifo` |

Both work queues are FIFO. `sqsFifoAttributes` in `services/api/src/modules/notifications/sqs-send.ts` sets `MessageDeduplicationId` to the job idempotency key and `MessageGroupId` to `email` or `push`. A standard queue URL receives neither field. A failed send can be retried with the same id. A second success in the same process does not send again. Content-based deduplication is off. Delivery is still at-least-once.

Each work queue keeps messages for 4 days. Each dead-letter queue keeps them for 14 days. SQS-managed encryption is on. There is no customer KMS key.

The visibility timeout is 180 seconds. The worker timeout is 30 seconds, so the message stays hidden for six times the function timeout. 180 seconds is also longer than the 120-second claim lease plus one send attempt.

`maxReceiveCount` is 5. A record returned in `batchItemFailures` becomes visible again and counts as another receive. After five receives, SQS moves it to that queue's dead-letter queue. A live claim, a transient provider or SMTP error, and a ledger write that could not be stored stay retryable. There is no sweeper and no admin redrive. `/operations` does not read queue depth.

## Workers

`EmailWorkerFunction` uses `dist/handlers/email-worker.handler`. `PushWorkerFunction` uses `dist/handlers/push-worker.handler`. Each function has its own role. Neither role is `AdministratorAccess`. The API role is not granted receive access.

Each event source uses batch size 1, reports partial batch failures, and limits concurrency to 2. `Enabled` is `!If [EmailWorkerActive, true, false]` or `!If [PushWorkerActive, true, false]`. `EmailWorkerEnabled` and `PushWorkerEnabled` default to `false`. A worker becomes active only when its parameter is `true` and its provider parameters are complete. The parameter files keep both values `false`. Empty provider parameters are `NoEcho` where they carry a credential, and no credential value is stored in the template.

The email worker reads its queue and writes its delivery ledger with `GetItem` and `PutItem` on the application table only. It stays inactive unless `BRAINARENA_EMAIL_WORKER_ENABLED` is `true` and `readSmtpConfig` accepts the SMTP environment. The role has no Secrets Manager permission. An inactive worker returns every record in `batchItemFailures`.

The push worker reads its queue, reads the player and active devices, updates device rows, and writes the push ledger. That needs `GetItem`, `PutItem`, `Query`, and `TransactWriteItems` on the application table only. It stays inactive unless `BRAINARENA_PUSH_WORKER_ENABLED` is `true` and `readPushProviderConfig` finds one complete provider. A partial provider does not count. Promotional consent, security delivery, and quiet hours stay in the dispatcher.

The API Lambda may `sqs:SendMessage` to the two work queues only. It cannot read them or write the dead-letter queues.

## Configuration

The API function receives `BRAINARENA_EMAIL_QUEUE_URL` and `BRAINARENA_PUSH_QUEUE_URL` from the queues in its stack, plus the existing table name and `BRAINARENA_AWS_REGION`.

Before a worker can deliver, an approved deploy must supply these values to that function's environment without committing them:

- Email: `BRAINARENA_SMTP_HOST`, `BRAINARENA_SMTP_PORT`, `BRAINARENA_SMTP_SECURE`, `BRAINARENA_SMTP_USERNAME`, `BRAINARENA_SMTP_PASSWORD`, `BRAINARENA_SMTP_FROM`.
- Push: one complete provider set already read by the worker. Expo, FCM, APNs, and web push each require every field that provider already validates. A partial set does not count.

No secret-management resource exists. Do not grant `secretsmanager:*` or put passwords, private keys, or sender credentials in the template, parameter files, or frontend environment.

## Packaging

`scripts/package-api.mjs` takes an entry of `api`, `email`, or `push`. The API artifact still omits the worker entry files. The email artifact includes `dist/handlers/email-worker.js` and omits the API and push entries. The push artifact includes `dist/handlers/push-worker.js` and omits the other two entries. Runtime dependencies and the built workspace packages are copied into each artifact. A packaging lock keeps parallel `sam build` invocations from sharing one compile directory.

```text
pnpm package:email-worker
pnpm package:push-worker
node scripts/verify-api-artifact.mjs infrastructure/build/email-worker dist/handlers/email-worker.js
node scripts/verify-api-artifact.mjs infrastructure/build/push-worker dist/handlers/push-worker.js
sam build --template-file infrastructure/template.yaml
```

`sam build` writes `.aws-sam/build/EmailWorkerFunction` and `.aws-sam/build/PushWorkerFunction`. Verification loads the handler from that directory and rejects a dependency resolved outside it. It does not send mail or a push.

## Deploy prerequisites

Deploy DEV and PROD as separate stacks in `us-east-1` only after approval. Supply SMTP and push provider settings to the worker functions at deploy time. Cognito's default email is unrelated to this SMTP welcome mail. A custom email domain is not configured. The dead-letter queues have no consumer yet.
