# Phase 10 Step 8 — Cost and billing visibility

This review covers only the resources in `infrastructure/template.yaml`. DEV and PROD stay separate stacks in `us-east-1`. The template was not deployed. No AWS resource was created or changed. No budget, NAT gateway, or new service was added. Point-in-time recovery stays on. Production deletion protection stays on.

Prices below are the published US East (N. Virginia) rates read for this review. They are not a bill. Read the service price page again at each monthly review.

A read-only table list in `us-east-1` returned no table named `brainarena-dev-app` or `brainarena-prod-app`. Combined BrainArena table storage is not billed yet.

## 1. Approved inventory

| Resource | Count per stage | How it is billed |
| --- | --- | --- |
| API Lambda, 256 MB, 10-second timeout, x86 | 1 | Requests and GB-seconds while the code runs |
| Email worker Lambda, 256 MB, 30-second timeout, x86 | 1 | Same |
| Push worker Lambda, 256 MB, 30-second timeout, x86 | 1 | Same |
| HTTP API | 1 | API calls received, and data transferred out |
| DynamoDB table, on-demand, Standard class | 1 | Reads, writes, and stored bytes. No hourly capacity |
| DynamoDB point-in-time recovery | 1, left on | GB-month of table size while recovery stays on |
| Cognito user pool and public app client | 1 pool, 1 client | Monthly active users. No client secret, no identity pool |
| SQS FIFO queue and dead-letter queue, email | 2 | FIFO API requests. No hourly queue fee |
| SQS FIFO queue and dead-letter queue, push | 2 | Same |
| CloudWatch log group | 3 | Ingested bytes and stored bytes. Dev keeps 14 days. Prod keeps 90 |
| CloudWatch alarm, standard resolution, one metric, no action | 21 | Per alarm-metric while the alarm exists |
| CloudWatch dashboard `brainarena-${Stage}` | 1 | Per dashboard while it exists, after the account allowance |

IAM roles and the managed table policy have no separate charge.

## 2. Hourly charges

Nothing in the template is an hourly computer.

- There is no NAT gateway, EC2 instance, load balancer, RDS instance, or ECS service.
- Lambda has no provisioned concurrency and no reserved concurrency. `MaximumConcurrency: 2` on the email and push event sources only limits how many copies SQS may run. It does not reserve capacity and it does not bill while the worker is idle.
- DynamoDB billing mode is `PAY_PER_REQUEST`. There is no provisioned read or write capacity.
- The HTTP API has no minimum fee.
- SQS does not charge for an empty queue by the hour.
- Cognito does not charge an hourly pool fee. A user counts when that user is active in the month.

CloudWatch alarms and dashboards are the recurring exception. AWS bills them by the hour from the hour they exist, including hours when the metric is missing and the alarm is not in alarm. `TreatMissingData: notBreaching` does not stop that charge.

## 3. Idle and usage charges

| Charge | When it happens |
| --- | --- |
| Lambda requests and duration | Only while a function runs. Six functions across both stages share one account allowance: 1 million requests and 400,000 GB-seconds per month. Each second at 256 MB is 0.25 GB-second. The published request price in the Lambda examples is $0.20 per million. The published duration price in those examples is $0.0000166667 per GB-second. |
| HTTP API calls | Only when a request arrives. New accounts receive 1 million HTTP API calls per month for 12 months. After that, the call price is the HTTP API rate on the API Gateway price page. An idle API does not add an hourly line. |
| DynamoDB reads and writes | Only when the application calls the table. The on-demand examples on the DynamoDB price page use $1.25 per million writes and $0.25 per million reads for 1 KB items in US East (N. Virginia). Transactional writes count as two write units. Strongly consistent reads are what this application uses. |
| DynamoDB storage | Ongoing, from the stored bytes, even with no traffic. Standard class storage above the allowance is $0.25 per GB-month in the same examples. The allowance is 25 GB per payer account per Region, shared by every Standard table in `us-east-1`. It is not a private 25 GB for BrainArena. |
| Point-in-time recovery | Ongoing while it is enabled, from the size of each enabled table. See the next section. |
| SQS FIFO requests | Send, receive, delete, and visibility changes. The US East price list published 10 December 2026 prices the first tier at $0.50 per million FIFO requests. The first 1 million SQS requests per month are free for the account, across Regions. Queue retention of 4 days, or 14 days on a dead-letter queue, does not add a separate storage price on that list. An idle queue with no API calls does not add a request charge. |
| Cognito | Direct sign-in has 10,000 monthly active users free per account or organization for the Lite and Essentials tiers. Both BrainArena pools share that allowance. The template does not set a pricing tier. AWS currently defaults a new pool to Essentials. Essentials above the allowance is $0.015 per monthly active user in the published example. Lite above the same allowance starts at $0.0055. Plus is not configured and has no free tier. This review does not change the tier. |
| Log ingestion | $0.50 per GB for the Standard class, from the CloudWatch price list. Storage is $0.03 per GB-month. The account allowance is 5 GB per month covering ingestion, storage, and Logs Insights scans. Bytes stay until the retention period deletes them: 14 days in dev, 90 days in prod. An empty log group does not ingest. |
| Alarms | $0.10 per standard alarm-metric-month. High-resolution alarms are $0.30. These alarms use a 5-minute period, so they are standard. 10 standard alarm metrics per account per month are free. |
| Dashboards | The first 3 custom dashboards, up to 50 metrics each, are free per account per month. Another dashboard is $3 per month, prorated by the hour. Each BrainArena dashboard lists about 24 metrics, under the 50-metric cap. |

Free allowances are account-wide. Other workloads in the same account can consume them before BrainArena does. Do not treat an allowance as a private BrainArena credit.

## 4. Point-in-time recovery

Recovery stays enabled on both tables. This review does not turn it off and does not add a second backup product.

The DynamoDB on-demand price page, in the US East (N. Virginia) continuous-backup example, charges $0.20 per GB-month of table size. The example is `$0.20 × 27 GB = $5.40`. A shorter recovery window does not lower that price. The charge continues until recovery is disabled. The 25 GB storage allowance does not cancel it. The page also prices a restore at $0.15 per GB restored. A restore is not part of the monthly holding cost, and this template does not restore a table.

Estimate for one month:

`combined GB × $0.20`

`combined GB` is the average size of `brainarena-dev-app` plus `brainarena-prod-app` for that month. At $0.20, the $5 target is crossed when that combined average reaches 25 GB:

`$0.20 × 25 GB = $5.00`

One snapshot of `TableSizeBytes` is not the average AWS bills. Use it as a warning, then read the invoice.

There is no BrainArena table yet, so the current combined size is zero and the current recovery charge for these tables is zero.

This template cannot enforce the $5 target. DynamoDB will keep billing if the tables grow. No budget resource is added, because a fixed budget would not be the recovery control and this step does not create one.

### Monthly size check

After the stacks exist, once a month, in `us-east-1` only:

1. Read `TableSizeBytes` for `brainarena-dev-app` and `brainarena-prod-app`. Add them and divide by 1,000,000,000. That is the current combined GB estimate.
2. Multiply by the point-in-time recovery GB-month price on the DynamoDB price page that day. If the page still shows $0.20, the warning line is 25 GB.
3. On the bill, read the DynamoDB continuous-backup or point-in-time storage line for the month. That line is the actual charge. Compare it with $5.
4. If the estimate or the invoice is at or above $5, stop. Do not disable recovery, and do not weaken production deletion protection, unless a separate approval says so.
5. Write down the date, both sizes, the price used, and the invoice amount. Do not invent a player count to explain the size.

The dashboard shows consumed read and write units. Those units are not table size and cannot be turned into the recovery estimate.

## 5. CloudWatch

Both stages together define 42 standard alarms and 2 dashboards.

If the account's 10 free alarm metrics are still unused, a full month costs `(42 − 10) × $0.10 = $3.20`. If those 10 are already used, the same month costs `42 × $0.10 = $4.20`. Missing metrics do not remove the charge.

If the account's 3 free dashboards are still unused, both BrainArena dashboards fit in that allowance. A fourth custom dashboard in the account is $3 per month. Do not add another BrainArena dashboard.

The useful set is the one already defined:

- Errors, throttles, and duration for each function. These are different failures.
- Worker concurrency at the cap of 2. The API has no concurrency alarm, because it has no reserved cap.
- Queue depth at 20 messages and queue age at 15 minutes. A few waiting messages do not alarm. Age still matters when the worker is switched off.
- One visible-message alarm on each dead-letter queue. That is the delivery-failure signal. Nothing replays or deletes the message.
- Table throttles and table system errors. Consumed capacity stays on the dashboard and is not an alarm.

The dead-letter age alarms repeat the visible-message alarms, because nothing reads those queues. Their age is already on the dashboard. They are the first alarms to drop if the account is paying for more than the free 10 and the alarm bill needs to shrink. This review leaves them in place. Dropping them would save about $0.40 per month for four alarms and would not change the failure signal. Log retention stays 14 days in dev and 90 days in prod. Shortening production retention is not a cost change made here.

No alarm notification, topic, X-Ray trail, metric filter, or custom metric is added.

## 6. Consumption check

The template does not contain a NAT gateway, a VPC, provisioned Lambda concurrency, provisioned DynamoDB capacity, AWS Backup, a budget, or a second Region. Compute runs only when API Gateway, or an SQS message, invokes a function.

## 7. Monthly checklist

Do this in `us-east-1` after the stacks exist. Do not deploy from this checklist.

1. Confirm the price pages for DynamoDB, Lambda, API Gateway, SQS, Cognito, and CloudWatch still match the rates written above. Replace any rate that changed.
2. Run the point-in-time size check in section 4. Record combined GB and the invoice line.
3. In billing, separate usage (Lambda, HTTP API calls, DynamoDB requests, SQS requests, Cognito monthly active users) from storage (DynamoDB bytes, recovery GB-month, log storage) and from monitoring (alarms and dashboards).
4. Count alarms whose names start with `brainarena-dev-` and `brainarena-prod-`. Expect 21 each. Count dashboards named `brainarena-dev` and `brainarena-prod`. Expect one each.
5. Note whether the account's free alarm, dashboard, log, Lambda, SQS, and DynamoDB storage allowances were already used by something else.
6. Confirm both tables are still on-demand and recovery is still on. Confirm production deletion protection is still on.
7. If a number crossed the recovery target, stop and ask for a decision. Do not turn recovery off as part of the review.

## 8. Risks

- Recovery cost follows table size with no cap in this template. Crossing 25 GB combined, at $0.20 per GB-month, crosses $5.
- The 25 GB storage allowance and the 10,000-user Cognito allowance are shared by the whole account or organization. Dev and prod do not each receive a full allowance.
- A new user pool defaults to Essentials unless the template sets a tier. This template does not set one. Choosing Lite or Essentials is a later product decision, not a change made here.
- Alarms cost money while the system is idle. Dashboards cost money only after the account's three free dashboards are in use.
- FIFO requests cost more than standard SQS requests. The queues stay FIFO because the send path sets a message group and a deduplication id.
- Log volume is the open usage risk. Retention limits how long bytes are stored. It does not limit a function that logs on every request.
