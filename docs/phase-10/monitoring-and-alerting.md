# Phase 10 Step 7 — Monitoring and alerting

Each stack gets its own log groups, alarms, and one dashboard. DEV and PROD are separate stacks in `us-east-1`, so the names include `${Stage}` and do not point at the other stage. This repository does not deploy the template and does not create these resources in AWS.

`/admin/operations` and `/admin/audit` do not read CloudWatch. Their responses are unchanged aside from the operations queue reason, which now says this view does not read CloudWatch. Queue depth, delivery counts, and mailbox status stay unavailable there.

## Log groups

| Log group | Retention in dev | Retention in prod |
| --- | --- | --- |
| `/aws/lambda/brainarena-${Stage}-api` | 14 days | 90 days |
| `/aws/lambda/brainarena-${Stage}-email-worker` | 14 days | 90 days |
| `/aws/lambda/brainarena-${Stage}-push-worker` | 14 days | 90 days |

CloudWatch Logs encrypts log groups at rest with its AWS-managed key. The template does not add a customer KMS key. Each function depends on its log group. The execution role may create streams and put events only on that group. It cannot create the group and cannot write another function's group.

Application logs are one JSON object per line from `logInfo`. Fields are strings, numbers, or booleans. Keys for passwords, tokens, recipients, private keys, and the other names in `services/api/src/logging/log.ts` are dropped. The API catch path logs `request_failed` with code `internal_error` and does not log the exception object. Worker logs keep template ids and failure codes. They do not log message bodies, addresses, or provider payloads.

## Alarms

Every alarm uses a standard metric, a 5-minute period, and `TreatMissingData: notBreaching`. Missing data is idle, not an incident. No alarm has an action. Nothing pages anyone, replays a queue, or deletes a message. There is no X-Ray, no custom metric, and no third-party monitor.

| Alarm | Metric | Threshold | Why |
| --- | --- | --- | --- |
| API, email, and push errors | `AWS/Lambda` `Errors` Sum | At least 1 for 2 consecutive periods | One 5-minute blip does not alarm. Tune after real traffic. |
| API, email, and push throttles | `Throttles` Sum | At least 1 in 1 period | A throttle is unexpected at this size. Tune if deploys or bursts are normal. |
| API duration | `Duration` p95 | 8000 ms for 2 periods | The API timeout is 10 seconds. 8 seconds is 80 percent of that timeout. |
| Email and push duration | `Duration` p95 | 24000 ms for 2 periods | Each worker timeout is 30 seconds. |
| Email and push concurrency | `ConcurrentExecutions` Maximum | 2 for 2 periods | The SQS event source cap is 2. The API has no concurrency alarm because it has no reserved cap and no traffic baseline. Its concurrency is on the dashboard. |
| Email and push queue backlog | `ApproximateNumberOfMessagesVisible` Maximum | 20 for 3 periods | A few waiting messages are normal. 20 for 15 minutes is the starting point and needs tuning. |
| Email and push queue age | `ApproximateAgeOfOldestMessage` Maximum | 900 seconds for 2 periods | 15 minutes is longer than the 180-second visibility timeout. This alarm is expected while that worker's activation switch is false and messages are waiting. |
| Email and push dead-letter visible | `ApproximateNumberOfMessagesVisible` Maximum | 1 for 1 period | A visible dead-letter message is a delivery failure and needs an operator. |
| Email and push dead-letter age | `ApproximateAgeOfOldestMessage` Maximum | 300 seconds for 1 period | The message is still there after one period. Nothing replays or deletes it. |
| Table throttles | `AWS/DynamoDB` `ThrottledRequests` Sum | 1 in 1 period | The table stays on demand. A throttle is exceptional. |
| Table system errors | `SystemErrors` Sum | 1 for 2 periods | One period does not alarm. |

Consumed read and write capacity are on the dashboard only. An on-demand table does not have a useful capacity alarm without a cost baseline. Billing mode is unchanged.

Dimensions are `FunctionName` for Lambda, `QueueName` from that stack's queue, and `TableName` from `AppTable`. No alarm names the other stage.

## Dashboard

`brainarena-${Stage}` has nine widgets:

1. API errors, throttles, and concurrency.
2. API p95 duration.
3. Email worker errors, throttles, p95 duration, and concurrency.
4. Push worker errors, throttles, p95 duration, and concurrency.
5. Email and push visible messages.
6. Email and push oldest message age.
7. Both dead-letter queues, visible count and age.
8. DynamoDB throttles and system errors for this stack's table.
9. DynamoDB consumed read and write units, for cost awareness, not an alarm.

## Cost

This step uses standard metrics, 21 alarms, three log groups with retention, and one dashboard. It does not enable X-Ray, metric filters, custom metrics, or high-cardinality telemetry. The monthly review of those charges is in [cost-optimization.md](cost-optimization.md). There is no budget alarm.

## Deploy prerequisites

Deploy DEV and PROD as separate stacks in `us-east-1` after approval. The dashboard and alarms appear in that stack's region. An operator who wants a page or an email must add a notification target later. Do not point either stack at the other stage's names.

## Limitations

`/admin/operations` still returns queue depth, age, latency, and errors as unavailable. `/admin/audit` does not read CloudWatch either. A dead-letter alarm does not redrive the queue. Thresholds are starting points, not measurements from production traffic. The API has no concurrency alarm. Alarms do not notify anyone until a later approved subscription.
