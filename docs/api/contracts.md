# Player API contracts

Source of truth for the route list: `playerApiContracts` in `packages/shared-types/src/contracts.ts`.

## Implemented in Phase 6 Steps 2 and 3

These routes call application services. The default process uses the in-memory adapter. DynamoDB adapters implement the same repositories and are not the process default. Guest calls send `Authorization: Guest <credential>`. Registered calls send `Authorization: Bearer <access token>`. `POST /guest-sessions` returns the credential once. The in-memory adapter can return it again for the same `Idempotency-Key`. The DynamoDB adapter stores only a hash, so that retry cannot recover the secret. Neither credential is written to logs.

Bearer and guest credentials are separate. A failed bearer token is not retried as a guest credential. A guest credential is not accepted on a Cognito route.

| Route | Service |
| --- | --- |
| `POST /guest-sessions` | Create a server-issued guest session. |
| `GET /guest-sessions/current` | Read the session for the presented credential. |
| `GET /guest-sessions/current/progress` | Read the guest profile and server-owned progress for the presented credential. |
| `GET /challenges/:challengeId` | Read a published challenge. The answer key is not included. |
| `POST /challenge-sessions` | Start a ranked, replay, or practice session. |
| `GET /challenge-sessions/:sessionId` | Read the owned session, including the current staged challenge stage. |
| `POST /challenge-sessions/:sessionId/answers` | Submit an answer. A miss is recorded and the session stays open. |
| `POST /challenge-sessions/:sessionId/hints` | Use one hint, with a limit of two. |
| `POST /challenge-sessions/:sessionId/reveal` | Reveal the solution for zero points. |
| `POST /challenge-sessions/:sessionId/complete` | Score a solved session with scoring-v1. |
| `POST /players` | Create the player profile for the verified Cognito subject. |
| `GET /players/me` | Read that profile. |
| `POST /guest-sessions/current/merge` | Merge the guest session named by `Guest-Credential` into that player. |

Challenge reads and session routes accept either a guest credential or a bearer access token. The session owner is the guest session or the resolved player. Scoring stays scoring-v1.

Mutating requests require the `Idempotency-Key` header. Where the body also contains `idempotencyKey`, it must match the header. Bodies that include `finalScore`, `score`, `rankedAward`, `role`, `playerId`, `guestId`, `id`, `sub`, `emailVerified`, `tokenExpiresAt`, or `expiresAt` are rejected before the service runs.

`Guest-Credential` is required only on merge, because that request already uses the Authorization header for the access token. The value is the raw secret.

Missing bearer token, malformed token, bad signature, wrong issuer, wrong app client, expired token, ID token, and missing Cognito configuration all return `401` with `unauthenticated`. The messages differ. A valid token with no player profile returns `404`. Another player's session returns `403`. A second account merging the same guest session returns `409`.

Profile, privacy, AI preferences, notification preferences, device sessions, deletion request and cancel, reports, and appeals have player routes. Achievements have a player read. World and country leaderboard reads are registered and list no players. Deletion is not finalized. A player can file and read a report or appeal. Administrative review, action, dismissal, and appeal decisions are registered under `/admin/reports` and `/admin/appeals`.

Implemented rows in the tables below name a service. Rows that still say later service are not registered.

Schemas live in `packages/shared-validation/src/schemas.ts`. Request bodies are strict. Unknown fields fail validation, which is how client scores, dates of birth, grace dates, and appeal deadlines are rejected.

## Guest session and registration

|  |  |
| --- | --- |
| Create guest session | `POST /guest-sessions` |
| Auth | `none` |
| Idempotency | Required |
| Body | `guestSessionCreateSchema`. Empty object. |
| Response | `GuestSession` with `kind: "server-issued"`, expiry timestamps, and `GuestProgress`. |
| Errors | `validation_error` when the body contains an id. |
| Service | `guest-session-service` |

|  |  |
| --- | --- |
| Read guest session | `GET /guest-sessions/current` |
| Auth | `guest_session` |
| Body | None. The credential selects the session. A path id is not trusted. |
| Response | The same `GuestSession`, or `session_expired`. |
| Service | `guest-session-service` |

|  |  |
| --- | --- |
| Read guest progress | `GET /guest-sessions/current/progress` |
| Auth | `guest_session` |
| Body | None. The credential selects the progress. A submitted score is not accepted. |
| Response | Guest profile and `GuestProgress`. The session id and credential are omitted. |
| Service | `guest-session-service` |

|  |  |
| --- | --- |
| Registration boundary | `POST /players` |
| Auth | `cognito_player` |
| Idempotency | Required |
| Body | `registrationBoundarySchema`: display name, `15-17` or `18+`, ISO country code, `guestSessionId` or `null`, idempotency key. |
| Response | `playerProfileSchema`. No email, date of birth, or Cognito token. |
| Rules | The Cognito subject comes from the verified access token. `emailVerified` is true only for a boolean `email_verified` claim. The schema rejects `dateOfBirth`, `emailVerified`, and `role`. `guestSessionId` does not select a merge target. |
| Service | `player-identity-service`. |

## Player authentication

These routes use Cognito User Pools through `PlayerDirectory`. The SAM template defines one public player pool and app client per stage and does not deploy them. No client secret is sent. The app client allows `USER_PASSWORD_AUTH`. A missing region, user pool id, or app client id returns `503` `policy_unconfigured` with `Authentication is not configured.` The response does not include the password, the code, or the provider exception text. A duplicate email receives the same verification response as a new registration. An unknown email and a wrong password receive the same sign-in error. Password recovery always accepts the request. `POST /players` still creates the profile from a verified access token. The player app calls it after sign-in with the display name, age category, country code, and guest session id or `null`. A new profile can enqueue one welcome email. A missing queue or a rejected enqueue leaves that response successful. Replaying the same idempotency key can enqueue that same welcome. A different key does not. The response does not say that mail was sent, and it does not include the address. Delivery state stays on the worker's `JOB#<idempotency key>` / `STATE` item and is not part of this response. Verification and password recovery stay on the Cognito routes above. A repeated request uses the same idempotency key. An existing profile is read instead of creating a second one. Guest transfer stays on `POST /guest-sessions/current/merge`. The app sends the server-issued guest credential only in `Guest-Credential` and does not send a player id. The local Node server allows those browser calls from a loopback origin. Other origins receive no allow-origin header.

|  |  |
| --- | --- |
| Sign up | `POST /auth/sign-up` |
| Auth | `none` |
| Idempotency | Not used. The body is not stored. |
| Body | `authSignUpSchema`: email and password. `playerId`, `role`, and `sub` are rejected. |
| Response | `{ verificationRequired: true }` |
| Errors | `validation_error` for a body that fails the schema. `policy_unconfigured` when Cognito is not configured. |
| Service | `player-auth-service` |

|  |  |
| --- | --- |
| Confirm email | `POST /auth/confirm` |
| Auth | `none` |
| Body | `authConfirmSchema`: email and code. |
| Response | `{ confirmed: true }` |
| Errors | `validation_error` with `The code is not valid.` A missing account uses that same message. |
| Service | `player-auth-service` |

|  |  |
| --- | --- |
| Sign in | `POST /auth/sign-in` |
| Auth | `none` |
| Body | `authSignInSchema`: email and password. |
| Response | Access token, `expiresIn`, and `tokenType: "Bearer"`. No refresh token and no ID token. |
| Errors | `unauthenticated` with `The email or password is not valid.` `verification_required` when the email is not confirmed. No token is returned in that case. |
| Service | `player-auth-service` |

|  |  |
| --- | --- |
| Request password recovery | `POST /auth/forgot-password` |
| Auth | `none` |
| Body | `authForgotPasswordSchema`: email. |
| Response | `{ accepted: true }` for a known or unknown email. |
| Service | `player-auth-service` |

|  |  |
| --- | --- |
| Confirm password recovery | `POST /auth/confirm-forgot-password` |
| Auth | `none` |
| Body | `authConfirmForgotPasswordSchema`: email, code, and password. |
| Response | `{ confirmed: true }` |
| Errors | `validation_error` with `The code is not valid.` |
| Service | `player-auth-service` |

|  |  |
| --- | --- |
| Sign out | `POST /auth/sign-out` |
| Auth | `cognito_player` |
| Body | None. |
| Response | `{ signedOut: true, refreshRevocation: "not_connected" }` |
| Rules | The bearer access token is verified with the existing signature, issuer, expiry, token use, and client id checks. The application session for `origin_jti` is revoked when that player profile exists. A missing session still signs out. Cognito global sign-out is attempted and its provider text is not returned. Refresh-token revocation is not connected. A later request with the same `origin_jti` is rejected. |
| Service | `player-auth-service` and `device-session-service` |

|  |  |
| --- | --- |
| Transfer guest progress | `POST /guest-sessions/current/merge` |
| Auth | `cognito_player` |
| Idempotency | Required |
| Body | `idempotencySchema` only. |
| Response | Merge status, stored points, and stored achievement ids. |
| Rules | The player id comes from the access token. The guest session comes from `Guest-Credential`. Points are calculated by the server. A retry returns the original totals and does not add points or achievements. An expired session returns `session_expired`. A second account receives `conflict`. |
| Service | `guest-session-service`. |

Zone counts and zone points already stored for the player stay in place. The guest zone counts and points are added to those totals. A guest zone record is marked transferred and is not added again. Guest season points and achievement ids are copied onto the merge record from the stored guest progress. Those achievement ids are not written as new achievement awards. `GET /players/me/progress` returns the summed zone progression, the achievement ids from guest sessions already merged into that player, and the challenge ids recorded when a ranked award was applied. A progression record written before those ids were stored returns an empty challenge list until the next ranked award. A ranked award stored for a merged guest blocks the same challenge version for that player. An existing player award for that version stays the only award.

## Profile and account

|  |  |
| --- | --- |
| Read profile | `GET /players/me` is implemented. |
| Update profile | `PATCH /players/me` with `profileUpdateSchema` (display name only). |
| Auth | `cognito_player` |
| Response | `playerProfileSchema` |
| Rules | Display name is the only player-editable profile field. Country, age category, status, subject, role, score, and achievements cannot be patched. |
| Service | Read uses `player-identity-service`. Update uses `player-account-service`. |

|  |  |
| --- | --- |
| Privacy | `GET` and `PATCH /players/me/privacy` are implemented. |
| AI helper | `GET` and `PATCH /players/me/ai-preferences` are implemented. |
| Notifications | `GET` and `PATCH /players/me/notification-preferences` are implemented. `GET /players/me/notifications` is not this API and stays unregistered. |
| Auth | `cognito_player` |
| Bodies | `privacyUpdateSchema` replaces all three privacy fields. `aiHelperUpdateSchema` and `notificationUpdateSchema` accept one or more known fields. `quietHoursUpdateSchema` accepts `enabled`, `start`, `end`, and `timeZone`. |
| Rules | The player is the verified access-token subject. A body `playerId` or `role` is `client_identity_rejected`. Unknown fields are `validation_error`. A privacy update leaves AI and notification preferences unchanged, and a preference update leaves the other preference object, the display name, and privacy unchanged. Omitted fields keep their stored values. An empty patch is rejected. `scheduledAt`, `sentAt`, `notifiedAt`, and `timestamp` are `client_clock_rejected`. Saving a preference does not call an AI model and does not send a notification. |
| Quiet hours | `start` and `end` are `HH:MM` from `00:00` through `23:59`. A window that crosses midnight is valid as stored data. `timeZone` is a stored label of 1 to 64 characters. It is not checked as an IANA name, and no timezone is invented when the client omits it. A missing stored preference object uses the registration values: quiet hours disabled, `22:00` to `07:00`, label `UTC`. The design sample `22:00`–`08:00` in `Asia/Kolkata` is not that default. `deliversNotification` can evaluate a window from a caller-supplied minute of day and does not read `timeZone`. These routes do not call it. |
| Service | `player-account-service` |

|  |  |
| --- | --- |
| Sessions | `GET /players/me/sessions` is implemented. `limit` is 1 to 100. `cursor` is opaque. Unknown query fields are rejected. |
| Current session | `GET /players/me/sessions/current` is implemented. |
| Revoke | `POST /players/me/sessions/:sessionId/revoke` with an empty strict body. This is the approved contract. `DELETE /players/me/devices/:id` is not registered. |
| Auth | `cognito_player` |
| Response | `PlayerDeviceSession` records: `id`, `playerId`, `createdAt`, `lastActiveAt`, `absoluteExpiresAt`, `revokedAt`. A list returns `items` and `nextCursor`. |
| Identity | The session id is the verified access-token `origin_jti`. That claim identifies the Cognito refresh session. The access-token `jti` is not a device id. A client session id, player id, role, or timestamp is rejected. |
| Missing `origin_jti` | The access token can still authenticate. It does not create a device session, and current-session lookup returns `not_found`. Device revocation cannot name that token. A present `origin_jti` that is not a 1–128 character session id makes the token malformed. |
| Rules | The player comes from the verified subject. Listing and revocation stay on that player. Another player's session id is `not_found`. The first revoke sets `revokedAt` from the server clock and writes one audit record. A repeat returns the same record and does not write a second audit record. A revoked record cannot be made active again. |
| Enforcement | Protected player routes verify the JWT, then, when `origin_jti` is present, reject a revoked or expired application session. Revoking one session does not revoke the player's other sessions. A database revoke does not call Cognito and does not invalidate the JWT signature. The disconnected refresh-session port is not called. |
| Service | `device-session-service` |

|  |  |
| --- | --- |
| Register | `POST /players/me/push-devices` |
| Deactivate | `POST /players/me/push-devices/deactivate` |
| Auth | `cognito_player` |
| Body | `pushDeviceRegistrationSchema`: `platform` (`android`, `ios`, or `web`), `pushToken`, optional `previousPushToken`, and `idempotencyKey`. Deactivation uses `pushToken` and `idempotencyKey`. |
| Response | `platform`, `status` (`active` or `inactive`), and `updatedAt`. The token is not included. |
| Identity | The player comes from the verified access token. A body `playerId`, `role`, `email`, or `subject` is `client_identity_rejected`. |
| Rules | A missing profile is `not_found`. An active registration owned by another player is `conflict`. Deactivating another player's token, or an unknown token, is `not_found`. Replacing a token deactivates the previous one only when this player owns it. These routes do not read or write `DEVICE#` sessions. |
| Service | `push-device-service` |

|  |  |
| --- | --- |
| Request deletion | `POST /players/me/deletion-requests` |
| Read current request | `GET /players/me/deletion-requests/current` |
| Cancel deletion | `POST /players/me/deletion-requests/current/cancel` |
| Auth | `cognito_player` |
| Idempotency | Required on the request. Cancel is repeatable without a new key. |
| Body | `deletionRequestSchema`: `confirmation` must be `DELETE`, plus an idempotency key. Cancel uses `deletionCancelSchema`, an empty object. |
| Rules | The body rejects `graceEndsAt`, `deadline`, and `deletedAt`. The server sets the grace end from `BRAINARENA_DELETION_GRACE_MS` and the server clock. If that value is unset, the request returns `policy_unconfigured` and changes nothing. A second key while grace is open is `conflict`. The same key returns the original grace end. Cancel returns the account to `active`. A cancel with no request is `invalid_transition`. This step does not finalize deletion or erase the player. |
| Service | `player-account-service` |

## Challenges and scoring

|  |  |
| --- | --- |
| List published challenges | `GET /challenges` |
| Auth | `guest_or_player` |
| Query | Optional `zone` and `q`. `limit` is 1 to 100. The cursor is opaque and is valid only for the same filter. `status`, `answerId`, a score, and a client identity are rejected. |
| Response | One page of published challenges: id, zone, version, title, and `publication`. `continuation` is `more` when another list page exists and `end` when it does not. An empty page with `end` is an empty catalogue. A failed read is not returned as an empty page. Drafts, rejected versions, and a newer unpublished version are omitted. The live published version stays listed while a later draft exists. |
| Rules | The answer key is not returned. Publishing does not assign the daily challenge. |
| Service | `player-catalogue-service` |

|  |  |
| --- | --- |
| Read challenge | `GET /challenges/:challengeId` |
| Auth | `guest_or_player` |
| Response | `PublishedChallenge`. A choice challenge also includes the question, public option ids and labels, and a hint count. A sequence challenge includes the prompt, public item ids and labels in an order that is not the answer, optional instructions, and a hint count. A staged challenge includes the overall prompt, the stage count, and a hint count. A visual challenge includes the category, prompt, alt text, image dimensions, published phone and desktop image URLs, public option ids and labels, optional regions, and a hint count. The field that marks the correct option, the correct sequence, stage answers, hint text, explanation, and private upload keys are not in this response. |
| Service | `challenge-attempt-service`. The answer key stays on the catalogue adapter. |

|  |  |
| --- | --- |
| Create session | `POST /challenge-sessions` |
| Auth | `guest_or_player` |
| Idempotency | Required |
| Body | `challengeSessionCreateSchema`: challenge id and `ranked`, `replay`, or `practice`. |
| Response | `StoredChallengeSession` in phase `in_progress`. The service applies the start transition before it stores the session. |
| Rules | A guest credential or a verified player can play. Ranked credit for a registered player still requires the stored award path. Leaderboard placement is not written. |
| Service | `challenge-attempt-service` |

|  |  |
| --- | --- |
| Submit answer | `POST /challenge-sessions/:sessionId/answers` |
| Use hint | `POST /challenge-sessions/:sessionId/hints` |
| Reveal | `POST /challenge-sessions/:sessionId/reveal` |
| Complete | `POST /challenge-sessions/:sessionId/complete` |
| Auth | `session_owner` |
| Idempotency | Required on each |
| Bodies | Answer uses `answerSubmissionSchema`. Hint, reveal, and complete use `idempotencySchema`. |
| Rules | The server decides correctness, hint count, stage index, and the award. Client `finalScore`, `score`, `rankedAward`, `correct`, and `stageIndex` fail validation. A choice or visual answer must be one of the published option ids. A sequence answer is an array of item ids that includes every published item once. A staged answer is the option id for the server's current stage. A correct stage advances that index. The last correct stage solves the challenge. An unknown option, a future stage, or a completed stage is rejected without a miss. The current stage hint is the only hint text returned. The third hint is `hint_limit`. A second ranked award is `duplicate_award`. Reveal, replay, and practice award 0. Hint text and the explanation are returned only after the player uses a hint, reveals, or completes. A visual scene is uploaded to a private object after the draft exists and is copied to immutable published WebP variants only when a different admin publishes it. |
| Response | The updated session. Completion of a ranked solve also returns a `ScoreAward` that must satisfy `scoreAwardSchema`. |
| Service | `challenge-attempt-service`, using `@brainarena/game-engine` |

## Progress, achievements, and leaderboards

|  |  |
| --- | --- |
| Progress | `GET /players/me/progress` |
| Auth | `cognito_player` |
| Response | Ranked-award counts for five zones and one overall total. `mastery` is `unconfigured`. Counts are null when no progression row is stored. |
| Rules | Mastery thresholds are null. No level or percentage is returned. Season points are not included. The route is `GET /players/me/progress` for the verified player. |
| Service | `progression` |

|  |  |
| --- | --- |
| Achievements | `GET /players/me/achievements` |
| Auth | `cognito_player` |
| Response | Stored awards for the signed-in player: definition id, player id, award time, and source `server`. `definitionsAvailable` and `criteriaAvailable` are false. |
| Rules | A query `playerId`, `definitionId`, or `source` is `client_identity_rejected`. `POST /players/me/achievements` does not grant an award. A body that names a player is `client_identity_rejected`. A body that supplies a source, points, score, or reward is `validation_error`. An empty grant body is `not_found`. |
| Service | `player-achievement-service` |

|  |  |
| --- | --- |
| World board | `GET /leaderboards/world` |
| Country board | `GET /leaderboards/countries/:countryCode` |
| Auth | `guest_or_player` |
| Query | `period` is `season` or `all-time`. A client rank, points, player id, country, or cursor is rejected. |
| Response | `available` is false and `items` is empty. Season rankings are not shown. A lifetime ranking is not configured. Browsing a country does not change the registered country. |
| Rules | A verified registered player is eligible for a future competitive board. A guest is not ranked. An opted-out player and ages 15–17 stay off the public world board. A protected country is omitted. A missing country is not inferred. Equal point totals share a rank. No ranking row is written. |
| Service | `leaderboard-service` |

## Reports and appeals

The player routes are the established `/reports` and `/appeals` resources. `POST /players/me/reports` and `POST /players/me/appeals` are not registered.

|  |  |
| --- | --- |
| File a report | `POST /reports` |
| List own reports | `GET /reports` |
| Read one report | `GET /reports/:reportId` |
| File an appeal | `POST /appeals` |
| List own appeals | `GET /appeals` |
| Read one appeal | `GET /appeals/:appealId` |
| Auth | `cognito_player` |
| Idempotency | Required on both `POST` routes. The header must match `idempotencyKey`. |
| Bodies | `reportCreateSchema` and `appealCreateSchema` |
| Page | `limit` defaults to 50 and accepts 1 through 100. `cursor` is opaque. |
| Report response | `id`, `playerId`, `target`, `reason`, `explanation`, `attachments`, `status`, `submittedAt`. The initial status is `submitted`. |
| Appeal response | `id`, `playerId`, `decisionId`, `explanation`, `status`, `submittedAt`, `slaDueAt`, `resolvedAt`, `withinSla`, `outcome`. A player submission stores the validated explanation, `submitted`, a server `slaDueAt`, and `outcome: null`. |
| Rules | The reporter id, timestamps, status, and deadline come from the server. Another player's report or appeal is `404` `not_found`. One appeal is stored per player and decision. `decisionId` must be that player's report in `actioned` or `dismissed`. A missing or unrelated id is `not_found`. A report still in `submitted` or `under_review` is `invalid_transition`. A second appeal is `appeal_exists`. |
| Not exposed | Moderator notes are not a player field. `moderatedBy` is stored after an administrator moves the report and is omitted from player responses. `start_review`, `resolve`, `review`, `act`, and `dismiss` have no player route. |

## Not in this contract set

Content publishing, mastery jobs, DLQ recovery, and the audit hash chain are not player contracts and are not implemented. Cognito access-token verification is implemented. User pools are not created by this repository. Rows that still say later service have no handler. Administrative moderation is a separate route family, not a player contract:

| Method | Path | Role |
| --- | --- | --- |
| `GET` | `/admin/reports` | Any one verified admin role |
| `GET` | `/admin/reports/:reportId` | Any one verified admin role |
| `POST` | `/admin/reports/:reportId/review` | Operations Manager or Super Admin |
| `POST` | `/admin/reports/:reportId/act` | Operations Manager or Super Admin |
| `POST` | `/admin/reports/:reportId/dismiss` | Operations Manager or Super Admin. The body is empty. Status is not a list filter. |
| `GET` | `/admin/appeals` | Any one verified admin role |
| `GET` | `/admin/appeals/:appealId` | Any one verified admin role |
| `POST` | `/admin/appeals/:appealId/review` | Operations Manager or Super Admin, and not the original actor |
| `POST` | `/admin/appeals/:appealId/resolve` | Operations Manager or Super Admin, and not the original actor. The route is registered and does not resolve the appeal. |
| `GET` | `/admin/games/zones` and `/admin/games/zones/:slug` | Any one verified admin role. The five zones only. |
| `GET` | `/admin/games/challenges` and `/admin/games/challenges/:id` | Any one verified admin role. Summaries omit the answer key. |
| `GET` | `/daily` | No authentication. Server UTC day and the next 00:00 UTC reset. No challenge is assigned. A client date, season, assignment, difficulty, or version is rejected. |
| `GET` | `/seasons/current` | No authentication. No active season. Season points are not returned. |
| `GET` | `/admin/games/daily` | Any one verified admin role. No challenge is assigned. |
| `POST` | `/admin/games/daily` | Any one verified admin role. The route is registered and does not assign a daily challenge. |
| `GET` | `/admin/games/seasons` | Any one verified admin role. No season is stored. |
| `POST` | `/admin/games/seasons` | Any one verified admin role. The route is registered and does not create a season. |
| `GET` | `/admin/games/ledger` | Any one verified admin role. One stored award. No points edit route is registered. |
| `GET` | `/admin/achievements/definitions` and `/admin/achievements/definitions/:id` | Any one verified admin role. No definition is stored. Create and edit are not registered. |
| `GET` | `/admin/achievements/awards` | Any one verified admin role. One player's stored awards. No grant, edit, or delete route is registered. |
| `GET` | `/admin/achievements/mastery` | Any one verified admin role. Thresholds stay unset and no job is stored. |
| `POST` | `/admin/achievements/mastery` | Operations Manager or Super Admin. The route is registered and does not start recalculation. |
| `GET` | `/admin/players` | Any one verified admin role. An id is a point read and returns a summary. A player list is not stored. Country, display name, and account status are not filters. |
| `GET` | `/admin/players/:id` | Any one verified admin role. Profile, deletion state, and the first page of devices, awards, reports, and appeals. |
| `GET` | `/admin/players/:id/devices`, `/awards`, `/reports`, `/appeals` | Any one verified admin role. Cursor pages of the existing player-scoped records. |

The role is the single admin role in the verified access token's `cognito:groups`. A missing role, two admin roles, or a client-supplied role does not grant access. Report transitions use `transitionReport`. Appeal review uses `transitionAppeal`. Resolve does not. `StoredAppeal.outcome` is only `null`, and no decision-reason field exists, so resolve returns `503` `policy_unconfigured` and leaves the appeal `under_review`.
