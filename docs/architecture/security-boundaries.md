# Security and authorization boundaries

Phase 6 Steps 1 through 3 encode these rules in types, services, and the registered HTTP routes. Admin routes are still not registered.

## Guest identity

`GuestSession` is created by the server. `POST /guest-sessions` accepts an empty body. A body that supplies an id, a role, or an expiry time is rejected. The response credential is a server-generated secret. Later requests send it as `Authorization: Guest <credential>`. The repository stores only a hash for lookup, plus the secret inside the development adapter so an idempotent create can return the same credential. `applyGuestMerge` returns `client_identity_rejected` when `sessionKind` is `client-generated`, and it leaves stored points at zero. A session merged into one player cannot be merged into another.

The guest credential identifies the session. Clients do not choose the session id that the merge trusts. A bearer token is not accepted as a guest credential, and a failed bearer check does not fall back to the guest credential.

The DynamoDB adapter stores only the SHA-256 hash of that credential and never the raw value. A repeated create against DynamoDB cannot recover the secret. The in-memory adapter still can, and it is not the production store. Credential hashes are not logged. DynamoDB TTL does not decide guest expiry. The server clock does.

## Guest merge

`applyGuestMerge` is idempotent. The first success stores the server-calculated points and achievement ids. Every later call, including a new idempotency key or a larger requested total, returns `already_transferred` and `pointsApplied: 0`. The HTTP merge body is only an idempotency key. `idempotencySchema` rejects a client `points` field.

`POST /guest-sessions/current/merge` requires `Authorization: Bearer <access token>` and a separate `Guest-Credential` header. The header carries the raw server-issued secret, not a session id. The target player id is the player resolved from the access token `sub`. A body `playerId` is rejected. Registration accepts `guestSessionId` for the existing contract and does not use it to merge.

`classifyIdempotency` returns `replay` for the same key and request hash, and `conflict` when the same key is reused with a different hash. A replay must return the stored result rather than apply the operation again.

## Scoring

`scoreChallenge` is the scoring authority. Its input is hints, incorrect attempts, outcome, mode, and whether a ranked award already exists. It has no final-score argument.

A body containing `finalScore`, `score`, or `rankedAward` is rejected by `clientSubmittedScore`. Answer, hint, reveal, and complete schemas are strict and do not include those fields. Answer submission also rejects a client `correct` flag.

A valid solve is required for points. Reveal, replay, and practice set `writesLedger` false and `finalScore` 0. `applyRankingUpdate` adds points only for an eligible award that is not a duplicate. Awards store `ruleVersion: "scoring-v1"`.

Ranked placement on a competitive board also requires a registered player with verified email. `competitiveBoardEligible` encodes that. `emailVerified` is true only when the verified access token has boolean `email_verified`. The registration schema rejects `emailVerified` and `dateOfBirth`. Leaderboard projection is not implemented.

## Authentication and authorization

Cognito User Pools are the only authentication provider. `AuthenticationProvider` has one member, `cognito_user_pool`. There is no Identity Pool.

`createCognitoAccessTokenVerifier` checks an RS256 signature against the user-pool JWKS, then checks issuer, `exp`, `iat`, `token_use: access`, and `client_id`. The issuer and JWKS URL are built from `BRAINARENA_COGNITO_REGION`, `BRAINARENA_COGNITO_USER_POOL_ID`, and `BRAINARENA_COGNITO_APP_CLIENT_ID`. A token `iss` is never used as a fetch URL. ID tokens and other `token_use` values are rejected. A missing or malformed configuration value makes every bearer check fail closed. The examples in `services/api/.env.example` are placeholders, not a real pool.

The trusted identity is the verified `sub`. Query strings, body fields, and extra headers cannot select a player. The player record stores the provider and subject. It does not store a password or an access token. Profile fields come from the registration body, not from name or email claims.

`authorizeAdmin` allows a capability only when `roleSource` is `server`. A client-supplied role name, including `super_admin`, returns `client_role_rejected`. `adminRoleFromVerifiedGroups` maps `cognito:groups` only when the source is the verified access token, and only when exactly one of the four admin roles is present. `/admin/reports` and `/admin/appeals` call that mapping after JWT verification and the existing application-session check. A missing role or two admin roles is `forbidden`. A group on a player token does not open player routes to another player's report.

Player routes in `playerApiContracts` name the credential they require. Session mutations use `session_owner`, which means the guest session or registered player that owns the session. The owner is resolved from the guest credential or the verified subject, not from a body field. A registered player cannot read or change another player's session.

## Account, privacy, and audit

Deletion confirmation must be the exact string `DELETE`. The schema rejects `graceEndsAt` and `password`. The live route also rejects `deadline` and `deletedAt` as `client_clock_rejected`. Re-authentication is the verified Cognito access token. There is no local password table.

`transitionAccount` finalizes deletion only when server time is at or after `graceEndsAt`. Completion removes public visibility and revokes sessions. The account then stays `deleted`. The account service does not call that finalization. A deletion request writes `account_deletion_requested`. Cancellation writes `account_deletion_cancelled` once. A repeated cancel does not write a second audit record.

Profile updates may change the display name only. Privacy updates may change the three visibility flags only. AI helper and notification preference updates may change only the fields on those objects. Device revoke accepts an empty body. All of these require the verified subject. A body `playerId`, `role`, or `status` is `client_identity_rejected`. A preference or device route does not accept another player's id as the target.

Device session id comes from the verified `origin_jti`. The access-token `jti` is ignored for that purpose. User-Agent is not a device identity. The record stores no access token, refresh token, IP address, or fingerprint. Protected player routes check the JWT first. When `origin_jti` is present they then reject a revoked or expired application session for that id only. Other device rows stay active. A missing `origin_jti` is not treated as an active device session, and those tokens are not individually revocable. `disconnectedCognitoRefreshSessionPort` is not connected and is not called. Changing `revokedAt` does not revoke the Cognito refresh session, and the JWT remains cryptographically valid until `exp`. Guest credentials do not use this check.

`scheduledAt`, `sentAt`, `notifiedAt`, and `timestamp` on a preference body are `client_clock_rejected`. The server does not treat a client clock as a send time. Saving the preference does not enable an AI model and does not send mail. Logs still drop authorization and token fields.

DynamoDB writes for registration, merge, ranked award, and deletion are conditional. A Cognito subject maps to one player through a lock item. A guest session merges into one player. A ranked award is written once, in the same transaction as the attempt. A deletion row cannot move an existing grace end and cannot store `deleted` in this step. The grace duration is still configuration, not a value chosen by the adapter.

Reports and appeals use the states in the lifecycle document. Appeal SLA math uses `APPEAL_SLA_MS` and a clock whose `source` is `server`. A client clock returns `client_clock_rejected` and does not write `slaDueAt`. `POST /reports` and `POST /appeals` require a verified access token, then the same application-session check as other protected player routes. The player id is the verified subject. A body player id, role, or status is rejected. List and read queries are limited to that player, and a foreign id returns `not_found`. The response is a fixed field list. Moderator notes are not stored on the player record and are not returned. The service does not log the explanation text. A player cannot call `resolve` or `decide`. The four admin roles and `authorizeAdmin` are unchanged. `decide_appeal` still requires the caller to be Operations Manager or Super Admin and a different subject from `moderatedBy`. Content Manager and Reviewer can read the queues and cannot record a decision.

`recordAudit` likewise requires a server clock. Logs drop authorization, bearer, JWT, password, secret, token, guest credential, and date-of-birth fields. Profile responses use `playerProfileSchema`, which rejects `dateOfBirth` and `email`.

Profile, deletion, appeal, report, merge, and award writes are the auditable operations. The audit hash chain is still a later step.
