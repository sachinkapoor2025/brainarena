# Admin data-source inventory

This inventory covers the 12 admin routes. Classifications are:

- **REAL** — a value returned by an existing service.
- **DERIVED** — a calculation from documented real fields.
- **EMPTY** — the source exists and returned no records. An empty result is not healthy.
- **UNCONFIGURED** — the capability or data source is not configured. The UI says "Not configured" and does not show a number.
- **UNAVAILABLE** — the source cannot currently be reached. The UI says "Unavailable" and does not show a zero.
- **SAMPLE** — development-only presentation data. Sample values are not shown on the operational dashboard.

Development fixtures never authorize an API. The shell stays "Not signed in" until a real session exists. The environment badge reads `NEXT_PUBLIC_BRAINARENA_ENVIRONMENT` and accepts only exact `DEV` or `PROD`. Any other value is unconfigured.

No route in this inventory uses a DynamoDB scan or a new index.

## /login

No authentication API is called. Email, password, and the TOTP field are empty presentation controls. The five visual states (Login, MFA, Access denied, Expired session, Disabled account) do not create a session. Buttons stay disabled. The environment badge is REAL. A missing or invalid environment name shows "Environment unconfigured".

## /

The dashboard reads `GET /api/operations`, which proxies `GET /admin/operations`. That call requires a verified administrator. A fixture query does not authorize it.

| Indicator | Source | Classification | When missing |
| --- | --- | --- | --- |
| Registered / Active | No player directory and no count | UNCONFIGURED | Not configured |
| Challenges published / in review | Catalogue is a list. No stored total | UNCONFIGURED | Not configured |
| Moderation and appeals totals | Queues are paginated lists. No stored open-count | UNCONFIGURED | Not configured |
| Queue depth and DLQ depth | Operations snapshot. Depth, age, latency, errors, and DLQ depth are null and status is `unconfigured` | UNCONFIGURED when the snapshot is read. UNAVAILABLE when the snapshot cannot be reached | Not configured, or Unavailable |
| Jobs | Mastery job list on the same snapshot. `available` is false | UNCONFIGURED when read. UNAVAILABLE when the snapshot cannot be reached. EMPTY ("No records") only if a later response has `available: true` and no items | Not configured, Unavailable, or No records |
| Product routes | `healthPayload().data.productRoutesEnabled` inside the operations snapshot | REAL when the snapshot is read. This flag is not a system-health or AWS-health result | Enabled or Disabled when read. Unavailable when the snapshot cannot be reached |
| Season points | Seasons are not stored | UNCONFIGURED | Not configured |
| Leaderboard | No leaderboard status source | UNCONFIGURED | Not configured |
| AWS budget | No cost source | UNCONFIGURED | Not configured. No spend figure is shown |
| Search | No search API | UNCONFIGURED | The field is disabled |
| Season chip | No season record | UNCONFIGURED | "Seasons not configured" |

Desktop, tablet, and mobile use these same words. The previous sample figures (148,920 / 34,110, 312 / 7, 14 / 3, 4 failed / 2 DLQ, $1,840, 4,820,410 season points, and HEALTHY) are removed. A green healthy state is not shown.

## /content

`GET /admin/content` and the detail and version reads are REAL for stored content when the caller is an authorized administrator. Title, zone, version, status, and review decision come from those records. `answerId` is returned only to the drafting author, a reviewer of another author's version, or a Super Admin. Rejection keeps status `submitted` and stores a review record. The UI may label that version Rejected. Draft, submit, approve, and publish follow the existing role and transition rules. An unreachable service shows "The content service is unavailable." An empty catalogue is EMPTY.

## /games

The five zones are REAL and their mastery thresholds are stored null. The challenge catalogue is REAL published content and omits `answerId`. A ledger line is REAL only as a point read for one player, challenge, and version. Daily selection and seasons are UNCONFIGURED. The daily read shows the server UTC day and the next 00:00 UTC reset, and no assignment. The season read shows no stored season. Their writes return 503 `policy_unconfigured`. Any verified administrator may read. Writes stay unavailable for every role. An empty challenge catalogue is "No challenges are stored." An unreachable service shows the games unavailable state.

## /achievements

Definitions are UNCONFIGURED. `GET /admin/achievements/definitions` returns no items and `available: false`. A definition detail is not found. Awards are REAL for one `playerId`. An empty award history is EMPTY. The page cannot grant, edit, or delete an award. Mastery is UNCONFIGURED: five zones, no jobs, thresholds null. Recalculate is 403 for Content Manager and Reviewer, and 503 for Operations Manager and Super Admin, and it writes nothing. Artboard trophies are not seeded. The player shelf remains a labeled design preview and is not this award history.

## /players

The directory is UNCONFIGURED. There is no shared partition and no scan. Lookup by one player id is REAL and returns player id, display name, country, age category, and status. Detail is REAL for the stored profile, deletion state, devices, awards, reports, and appeals. Device status is DERIVED from `revokedAt` and session expiry. Challenge history and rank are UNAVAILABLE. Mastery is UNCONFIGURED. A progression row, when stored, shows ranked-award counts per zone and an overall total. A missing row is not shown as zero. Ledger history is UNAVAILABLE. Date of birth, Cognito subject, tokens, and guest secrets are not shown. Any verified administrator may read. No ban, score edit, grant, or deletion action is offered. An unreachable service shows "The player service is unavailable." No id shows "Enter a player id. A player list is not stored."

## /moderation

The report queue and detail are REAL from `GET /admin/reports` and `GET /admin/reports/:id`. The queue shows report id, reporter id, target type, reason, status, and submitted time. Detail also shows the stored explanation, attachments, and `moderatedBy`. A reported player id and a challenge or content id are not stored. Status is not a queue filter. Status moves from submitted to under review, then to actioned or dismissed. Operations Manager and Super Admin post an empty decision body. Content Manager and Reviewer are view-only. An unreachable service shows Unavailable. A forbidden or unauthenticated read shows Access restricted. An empty queue is EMPTY.

## /appeals

The queue and detail are REAL from `GET /admin/appeals` and `GET /admin/appeals/:id`. The 72-hour deadline is the stored `slaDueAt`. Start review is REAL only when the signed-in administrator did not record the original moderation action. Resolve is UNCONFIGURED: the API returns 503, writes nothing, and records no outcome. The page does not offer uphold, overturn, or escalate, and it does not call resolve. Content Manager and Reviewer see the view-only sentence. An empty queue is EMPTY. An unreachable service shows Unavailable. A forbidden or unauthenticated read shows Access restricted.

## /operations

`GET /admin/operations` is the same snapshot the dashboard reads. Any verified administrator may read. There is no operational action. An unreachable snapshot shows Unavailable on the queue, job, and execution structure. A forbidden or unauthenticated read shows Access restricted. Product routes are the health flag, not AWS health. Notification and email rows stay unavailable. The email worker, push worker, delivery claims, and security publication intents exist outside this snapshot. This page does not read them and does not show a depth, a send count, or a mailbox status.

| Field | Classification | UI when missing |
| --- | --- | --- |
| API product routes | REAL from the health payload | Enabled or Disabled. Not a healthy badge |
| Critical, standard, and analytics queues | UNCONFIGURED | Depth and DLQ shown as unavailable. An empty depth is not healthy |
| Job history | UNCONFIGURED mastery list | No job is stored |
| Notification delivery | UNCONFIGURED in this view | The snapshot reason. Preferences, push claims, and security intents are not counted here |
| Email delivery | UNCONFIGURED in this view | The snapshot reason. The worker claim is not read, and no send count is shown |
| Execution history | UNCONFIGURED | No execution is recorded. Latest 5 and 30 days are retention limits, not live counts |
| Actions | UNCONFIGURED | No retry, send, restart, or DLQ action |

An unreachable service shows "The operations service is unavailable."

## /dlq

`GET /admin/dlq` returns the verified viewer and an empty chain. No dead-letter record, job id, retry count, or replacement is stored. Retention is the approved 14 days and a chain stops at depth 3. Those are limits, not measured records. Error categories are permanent, transient, and unknown, each with no count. `POST /admin/dlq` rejects a client role, actor, job id, status, clock, or reason. Content Manager, Reviewer, and Operations Manager receive forbidden. Super Admin receives `policy_unconfigured`. Nothing is written and no audit record is created. The page does not call that action. Development fixtures do not authorize it.

## /audit

`GET /admin/audit` returns the verified viewer and does not list records. Each stored audit item is `action`, `actorId`, `at`, and `clockSource` under `AUDIT#<actor>`. There is no shared ledger partition, sequence, `previousHash`, or `currentHash`. The hash chain is not implemented. Integrity is `not_verified` and `checked` is false, including when no record is returned. An empty history is not reported as verified or healthy. A client actor, action, hash, status, or time is rejected. `POST /admin/audit` returns not found, appends nothing, and does not rewrite a stored record. The page does not call it. A ledger query is not registered because it would scan. Development fixtures do not authorize the read.

## /platform

`GET /admin/platform` returns the verified viewer. Leaderboard routes are not registered, seasons are not stored, and drift is not calculated. Communications stay unavailable. The page does not read the email worker or report a mailbox as operational. Analytics has no source. Budget spend is not recorded. The approved alert points are 50, 80, and 100 percent, email-only, and they do not stop gameplay. Role assignment and privileged settings are not registered. The permission map is computed with `authorizeAdmin` for the four server roles. It does not grant or edit a role. A client role, time, or metric is rejected. `POST /admin/platform` returns not found and writes no audit record. The page does not call it. Development fixtures do not authorize the read.
