# Domain model

The domain types live in shared packages. Guest sessions, challenge attempts, Cognito player identity, and account services are application services. The default process store is still the in-memory adapter. DynamoDB adapters implement the same repository interfaces and are selected only when persistence configuration says so. The table is defined and not deployed.

| Concern | Location |
| --- | --- |
| Domain types and lifecycle names | `packages/shared-types/src/domain.ts` |
| Player request and response shapes | `packages/shared-types/src/requests.ts` |
| Zod request and response schemas | `packages/shared-validation/src/schemas.ts` |
| Scoring and challenge-session rules | `packages/game-engine` |
| Guest merge, account, appeal, and role rules | `services/api/src/modules` |
| Guest-session and challenge-attempt services | `services/api/src/modules/identity/guest-session-service.ts` and `services/api/src/modules/attempts/challenge-attempt-service.ts` |
| Cognito access-token verification | `services/api/src/auth` |
| Registered-player identity | `services/api/src/modules/identity/player-identity-service.ts` |
| Development repository adapters | `services/api/src/adapters/memory.ts` |
| DynamoDB repository adapters | `services/api/src/adapters/dynamodb/` |
| Repository interfaces | `services/api/src/modules/repositories.ts` |

The game engine does not perform I/O. The memory adapter is a test and development implementation of the repository interfaces. It is not production persistence. The DynamoDB adapter is the production implementation of those interfaces. Key patterns, transactions, and TTL limits are in `docs/architecture/dynamodb-data-model.md`.

## Player identity

`RegisteredPlayer` is a Cognito User Pool subject plus a profile. The provider literal is `cognito_user_pool`. There is no Identity Pool type. Token verification and profile storage are separate. One verified subject maps to one player id. `POST /players` creates that profile from the registration body. `GET /players/me` reads it. A missing profile is `not_found` and is not invented from token claims.

Sign-up, email confirmation, sign-in, password recovery, and global sign-out go through `PlayerDirectory` in `services/api/src/auth/player-directory.ts`. The Cognito adapter calls the user-pool HTTPS API when `BRAINARENA_COGNITO_REGION`, `BRAINARENA_COGNITO_USER_POOL_ID`, and `BRAINARENA_COGNITO_APP_CLIENT_ID` are valid. Otherwise the directory is absent and those routes return `policy_unconfigured`. The memory directory is injected by tests. It hashes passwords and codes and is not selected in production. Sign-in issues an access token only for a confirmed account. The application does not store the password, the recovery code, or a refresh token. `POST /auth/sign-out` revokes the device session whose id is the verified `origin_jti`. Refresh-token revocation stays disconnected. Admin roles stay on the admin token path.

A welcome email can be queued only after `POST /players` stores a new profile. The recipient is the `email` claim on the verified access token. A token without that claim does not invent an address. The job key is the registration idempotency key. A replay of that key can enqueue again, and the queue keeps one job, so a failed enqueue can be recovered without a second welcome. A different key for an existing profile does not enqueue another welcome. A queue failure does not turn the stored profile into an error. The job does not carry a password, access token, guest credential, or recovery code. Cognito still sends verification and password-recovery messages. Those templates are not in this catalog. Notification preferences stay on the player profile and are not a second delivery system. Quiet hours still do not schedule mail. A newly stored device session can queue one security push after that session commits. The session and a `NOTICE#` intent are one commit, including when the push queue is absent. The intent stays `pending` until that queue accepts the job. A later admission enqueues the same key. A queued intent is not enqueued again. The intent does not store the session id. There is no sweeper. Guest sessions, achievement grants, daily assignment, and password change do not enqueue.

Before the worker sends, it claims `JOB#<idempotency key>` / `STATE` on the existing application table. A second worker that sees a live claim does not send. The claim lease is 120 seconds on the server clock. The lease is not extended while SMTP is running, so a send that lasts longer than 120 seconds can be claimed by another worker and both copies can be accepted. The item stores `sending`, `sent`, or `failed`, with the job id, template id, and a failure code. It does not store the recipient, the rendered body, or a credential, and it has no TTL. `sent` is written only after SMTP accepts the message. Those two steps are not one transaction. If the process stops after acceptance and before the `sent` write, the claim stays `sending` until the lease ends, and another worker can send a second copy. That is at-least-once delivery, not exactly-once. A permanent failure stays `failed`. Replaying that job does not mark it delivered. `sent` and `failed` claims are not taken over. The SQS handler is `services/api/src/handlers/email-worker.ts`. It is separate from the API server. Production composition requires DynamoDB mode, a region, a table name, and complete SMTP settings, and it builds the durable ledger. Missing persistence or SMTP returns the message ids in `batchItemFailures` and does not use the in-memory ledger. The in-memory ledger remains the explicit local and test worker. The operations snapshot does not read these rows.

`GuestPlayer` only points at a server-issued `GuestSession`. A client-generated guest id is not a `GuestSession`.

Account status is `pending_verification`, `active`, `restricted`, `suspended`, `deletion_grace`, or `deleted`. Email verification moves a new account to `active`. Ages `15-17` start with world visibility and country display off. Ages `18+` start with both on. The raw date of birth is not a field.

Registered country is stored once. The profile update schema has a display name only, so a request that includes `countryCode` fails validation.

## Guest sessions

`GuestSession.kind` is `server-issued`. Progress on that session holds season points, achievement ids, and completed challenge ids. Status is `active`, `expired`, or `merged`. `mergedIntoPlayerId` records the one registered account that received the merge, and `merge` keeps the auditable point and achievement totals. The ranked award stays on the guest owner key. Merge does not copy that row onto the player key. The player records the merged guest session id, and a later ranked completion of that same challenge version is `duplicate_award`. A different version remains a separate award. A lookup by player id does not return the guest row.

A guest token lasts 24 hours and can be renewed by the server while the session has been active within 30 days. An unreadable timestamp is treated as expired. Registered sessions expire after 30 days of inactivity or 90 days absolute. Admin sessions go idle after 30 minutes. Those clocks live in `services/api/src/modules/identity/session-policy.ts`.

Merge status is `pending`, `processing`, `completed`, `failed`, `already_transferred`, or `blocked_expired`. `applyGuestMerge` applies points and achievements once. A later call returns the stored totals and adds nothing, including when the retry uses another idempotency key or a larger point total. A `failed` merge can be retried. An expired session becomes `blocked_expired` and applies nothing.

## Gameplay

Zones are `mystery`, `funny`, `idea-lab`, `puzzle`, and `what-if`. A published challenge exposes id, zone, version, and title. The public contract does not include the solution. `GET /challenges` lists only challenges that have a live published pointer. A later draft does not replace that pointer and is not shown to players.

A challenge session phase is `created`, `in_progress`, `incorrect`, `solved`, `revealed`, or `completed`. Mode is `ranked`, `replay`, or `practice`. The reducer in `packages/game-engine/src/session.ts` is the transition authority:

- Start is only valid from `created`.
- A wrong answer increments the miss count and locks submission until retry.
- A correct answer moves to `solved`.
- At most two hints can be used, and only while the case is open.
- Reveal is only valid while the case is open. Completion after reveal is rejected.
- Completion is only valid from `solved`.

Replay and practice are separate sessions. They do not consume a ranked award.

## Scoring

`scoring-v1` is the recorded rule version.

- Base points: 60.
- Bonus pool: 40.
- Each hint deducts 15 bonus points. A third hint is rejected.
- The first incorrect attempt deducts nothing. Each further incorrect attempt deducts 5 bonus points.
- Bonus is `max(0, 40 - hint deduction - extra-miss deduction)`.
- A ranked solve scores `60 + bonus`, so the result is 60 to 100.
- Reveal, replay, practice, and an unsolved attempt score 0 and do not write the ledger.
- A second ranked award for the same player and challenge is `duplicate_award`. The ranking update then adds 0 points.

`clientSubmittedScore` rejects a body that contains `finalScore`, `score`, or `rankedAward`. The answer schema also rejects `finalScore` and `correct`. The server decides correctness later.

## Progress and achievements

`PlayerProgress` stores per-zone completed counts, season points, and all-time points. `MasteryRecord.thresholds` is `null` for every zone. Puzzle Zone and What If? thresholds are not invented here, and the Mystery, Funny, and Idea Lab numbers from the artboards are not seeded.

A ranked award writes one progression row for its owner. Each of the five zones keeps a ranked-award count and the sum of those award points. The overall profile is the sum of the five zones. Replay, reveal, practice, and an unsolved attempt do not change it. A second award for the same owner, challenge, and version does not change it. Merge adds the guest counts to the player once. No mastery level or percentage is stored, because no threshold or formula is approved. A missing row is not reported as zero. Season points are not derived, because no season calendar is approved.

`AchievementDefinition` and `AchievementAward` are separate records. A definition is an id and a title. No catalogue, category, criteria, version, publication state, or reward is stored, so an administrator cannot create or edit one. An award's `source` is `server`. The same definition is stored once for a player; a later write keeps the first award time. `GET /players/me/achievements` returns the signed-in player's stored awards and does not grant one. Administrative history reads the awards already stored for one player and cannot grant, edit, or delete an award. Guest progress may list achievement ids, and merge copies that list once. Those ids are not award records and are not evaluated.

## Leaderboards

Each ranking record is one of four projections: world season, world all-time, registered-country season, or registered-country all-time. `rank` is filled by that projection. A client rank is not a field on the read schema. No season is active, and a lifetime ranking period is not configured, so `GET /leaderboards/world` and `GET /leaderboards/countries/:countryCode` return no rows and do not query `BOARD#`. Equal point totals share one rank. A merged guest session is not a second ranking identity.

Update status is `pending`, `applied`, `rejected_duplicate`, or `ineligible`. A guest, and a registered player whose email is not verified, is not eligible for the competitive board. Guest points still exist on the guest session until a merge.

## Account services

Privacy, AI helper, notification, and quiet-hour preferences are fields on the registered player. The AI fields are `nudges`, `postCaseExplanation`, and `strictSolo`. The notification fields are `dailyCase`, `engagement`, `promotionalEmail`, and `quietHours`. Registration stores every AI flag as false, every channel as false, and quiet hours disabled from `22:00` to `07:00` with the label `UTC`. A missing stored preference object is read back as those same values. A stored label is kept when a later patch omits `timeZone`.

`GET` and `PATCH /players/me/ai-preferences` and `GET` and `PATCH /players/me/notification-preferences` read and merge those fields for the verified subject. A patch writes only the submitted fields. Quiet hours accept any `HH:MM` pair, including a window that crosses midnight. The label is not validated as an IANA timezone, and these routes do not schedule mail. The product rule that quiet hours suppress promotional and engagement notifications, and that security mail still delivers, remains the intended later behaviour. `deliversNotification` encodes that rule for a caller-supplied minute of day and does not read the stored label. The preference routes do not call it. The design sample `22:00`–`08:00` in `Asia/Kolkata` is not the registration default.

`PlayerDeviceSession` records creation, last activity, the 90-day absolute expiry, and revocation. The id is the verified Cognito `origin_jti`, not the access-token `jti` and not a client-generated id. The stored fields are those six values. Device label, platform, browser, IP address, and fingerprint are not part of the model, so a client cannot store them. Status is derived: `revokedAt` means revoked, `registeredSessionExpired` means expired, and otherwise the session is active. Those labels are not extra stored fields.

`GET /players/me/sessions`, `GET /players/me/sessions/current`, and `POST /players/me/sessions/:sessionId/revoke` read and revoke those records for the verified player. Timestamps come from the server clock. A missing `origin_jti` does not invent a session. Saving `revokedAt` is application state. It does not revoke a Cognito refresh token. `deliversNotification` is not involved.

A push device is not a device session. `POST /players/me/push-devices` stores `platform`, `status`, and `updatedAt` for the verified player. The response does not include the push token. The player id comes from the access token. Security delivery ignores quiet hours and the optional notification flags. Engagement and the daily case use those flags. When quiet hours are enabled, delivery uses `deliversNotification` only if the stored label is `UTC`; another label is `policy_unconfigured`. `promotionalEmail` remains email consent and does not opt a device into promotional push. No push-consent preference is stored, so promotional push stays `policy_unconfigured`, or `suppressed` inside an enabled UTC quiet window. It is not delivered. A push job is the existing contract. `PushQueue` validates it before enqueue and does not enqueue one idempotency key twice in the same process. The SQS handler is `services/api/src/handlers/push-worker.ts`. It claims `JOB#<idempotency key>` / `PUSH` through the durable ledger and then calls the dispatcher. The claim lease stays 120 seconds. Provider acceptance and the `sent` write are separate, so a crash between them can send a second copy after the lease. That is at-least-once delivery, not exactly-once. The handler does not open an in-memory ledger when DynamoDB or provider settings are missing, and it constructs the Expo, FCM, APNs, or Web Push client only when that provider's settings are complete. Tests inject HTTP, so no provider is contacted. An incomplete setting does not construct a client.

Reports target a profile, display name, or Idea Lab submission. Reasons are harassment, spam, spoiler, and inappropriate bio. Status is `submitted`, `under_review`, `actioned`, or `dismissed`. An action or dismissal is only valid after review. Attachments are at most 3, each at most 5 MB, and only JPEG, PNG, WebP, or PDF. `POST /reports` stores a new report as `submitted` for the verified player, with `moderatedBy` null. `GET /reports` and `GET /reports/:reportId` return that player's visible fields only and omit `moderatedBy`. An administrative transition sets `moderatedBy` to the verified administrator subject. `/moderation` reads that queue and those transitions. It does not filter by status, and it does not resolve an appeal.

Appeals are `eligible`, `submitted`, `under_review`, then `resolved`. One appeal is stored per player and decision. `outcome` stays `null` because the review does not promise a result. The due time is the server submit time plus 72 hours. `POST /appeals` runs the existing `submit` transition. `decisionId` must name the caller's own report whose status is already `actioned` or `dismissed`, the two completed states in the report lifecycle. A missing id and another player's report are both `not_found`. `submitted` and `under_review` are `invalid_transition`. `StoredAppeal.explanation` is the validated appeal text, from 1 to 2000 characters. `POST /appeals` stores that text unchanged. `GET /appeals` and `GET /appeals/:appealId` return it to the owning player. Another player's read does not return it. The record still has no moderator note and no attachment field. Player routes do not start review or resolve an appeal. `POST /admin/appeals/:appealId/review` starts review. `POST /admin/appeals/:appealId/resolve` does not record a decision: `outcome` has no approved values beyond `null`, so the transition is `policy_unconfigured` and the appeal stays `under_review`. The caller must still not be `moderatedBy` on the appealed report. No decision-reason field is defined. `/appeals` reads that queue and one appeal, shows the stored 72-hour deadline, and can start review when the verified administrator did not record the original action. It does not offer an outcome.

Deletion uses the account status. Requesting deletion stores a server-supplied grace end and does not accept that timestamp from the client. The duration comes from `DeletionPolicy`. When `gracePeriodMs` is null, the request returns `policy_unconfigured` and does not invent a deadline. A retry of the same idempotency key keeps the original deadline. A different key during grace is `conflict`. Cancellation returns the account to `active`. Finalizing before the deadline is `grace_period_open`. Finalizing at or after the deadline sets `deleted`, hides the public profile, and revokes sessions. That finalization is not exposed by the current service, and no worker erases the player. A deleted account stays unavailable.

## Administration

Roles remain `super_admin`, `content_manager`, `reviewer`, and `operations_manager`. `authorizeAdmin` in `services/api/src/modules/admin-access/permissions.ts` encodes the approved matrix:

- Content Manager can draft and submit, and cannot approve or publish.
- Reviewer can approve someone else's content, cannot approve their own, and cannot recover the DLQ.
- Nobody approves their own content, including Super Admin.
- Operations Manager can moderate and recalculate mastery, and cannot decide an appeal of their own action.
- Super Admin can publish, assign roles, and apply the DLQ override. Super Admin also cannot decide an appeal of their own moderation action.
- A role whose source is `client` is rejected even when the name is `super_admin`.

Content status names are `draft`, `submitted`, `approved`, and `published`. Content studio stores those versions. A content manager can create and edit only that manager's drafts, then submit them. A reviewer or super admin can approve or reject another author's submitted version. Rejection stores a mandatory reason and leaves the version `submitted`; returning that version to draft is not defined. The catalogue shows that review decision as Rejected so the row is not presented as still awaiting review. `answerId` is the private answer key written to the catalogue on publish. A version read includes it for the drafting author, a reviewer or super admin reviewing another author's version, and a super admin. Other verified roles receive the version without it. Catalogue summaries omit it. Approval stores optional feedback and moves the version to `approved`. Only a super admin can publish an approved version. Publishing writes the public challenge and the private answer key. The published version item is not edited afterwards. A later draft is a new version number. The verified access token does not carry an MFA claim, so this step cannot enforce the production MFA requirement on publish. Administrative report and appeal routes use the same role matrix.

Game management reads the five fixed zones and the stored content catalogue. A zone has no stored status and its mastery thresholds stay `null`. A challenge row is the latest content summary plus the live published version when one exists. It does not include the answer key, and it does not author content. The daily challenge is one global case with a 00:00 UTC reset. `GET /daily` reports the server UTC day and the next midnight. It does not select a challenge. A previous daily case stays playable in practice for 0 ranking points. Assigning that case is unavailable because no schedule record, replacement rule, or difficulty field exists. A challenge session stores the published version it started. A later publication does not change that version, its answer, or the zone credited for that attempt. Seasons are global and are separate from season-point totals. `GET /seasons/current` reports no active season. No season record is stored, because dates, duration, reset rules, historical leaderboards, and reward distribution are not defined. Ledger investigation is a read of one stored award by player, challenge, and version. It cannot change points.

Achievement management reads that same unset mastery state. Content Manager and Reviewer cannot start recalculation. Operations Manager and Super Admin are allowed by `recalculate_mastery`, and the start route still returns `policy_unconfigured` because no threshold and no job record exist. No mastery level is calculated. Ranked-award counts live on the progression row, not on this catalogue.

Operations reads one snapshot for any verified administrator. The three queues named in the design, Critical, Standard, and Analytics, have no stored depth, age, latency, or error count. Preferences stay on the player profile. Email and push delivery claims are not part of this snapshot. Job history is the mastery job list, which is empty. Execution history is not stored. The snapshot keeps the approved latest-five and 30-day retention and returns no executions and no cursor. No retry, send, restart, or DLQ action is registered. DLQ stays on `/dlq`. No table or key was added.

Player administration reads one registered player by id. Any verified admin role may read. A player list is unavailable: profiles do not share a partition, and no directory item or index is stored. The id lookup returns player id, display name, country, age category, and account status. It does not return privacy, notification, or Cognito fields. Country and account status are not filters. The admin profile omits the Cognito subject and has no date of birth. Age category `15-17` keeps the stored privacy defaults that hide the world leaderboard and the registered country on the public profile. Deletion state, device sessions, achievement awards, reports, and appeals are the existing player-scoped records. The player read also returns the progression row when one is stored. Challenge history and leaderboard rank are not calculated. Mastery stays unconfigured. No administrative ban, deletion, score edit, or award grant is registered.

Sensitive actions can build an `AuditRecord` only from a server clock. The stored fields are `action`, `actorId`, `at`, and `clockSource`. The hash chain is not implemented. An admin status read reports integrity as not verified and does not list the per-actor partitions.
