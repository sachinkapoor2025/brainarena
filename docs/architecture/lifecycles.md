# Domain lifecycles

These diagrams match the pure functions in `packages/game-engine` and `services/api/src/modules`. They are not HTTP handlers.

## Guest registration and merge

A guest id is created by the server. Registration later accepts a Cognito subject from the access token, never a date of birth, and optionally refers to the current server session. The merge function applies eligible points and achievements once.

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> blocked_expired: session expired
  pending --> client_rejected: client-generated identity
  pending --> completed: server-issued session
  failed --> completed: safe retry
  processing --> completed: first success
  processing --> failed: retryable failure
  completed --> already_transferred: any retry
  already_transferred --> already_transferred: any retry
```

`client_rejected` does not change stored points. `blocked_expired` stores no points. A retry after `completed` returns the original points and achievement ids.

## Challenge session

```mermaid
stateDiagram-v2
  [*] --> created
  created --> in_progress: start
  in_progress --> incorrect: wrong answer
  incorrect --> in_progress: retry
  in_progress --> solved: correct answer
  solved --> completed: complete
  in_progress --> revealed: reveal
  incorrect --> revealed: reveal
```

A third hint is refused and does not change the session. Reveal and a later completion cannot be combined. Replay and practice start a new session in that mode.

## Scoring

```mermaid
flowchart TD
  events[Answer, hint, and reveal events]
  events --> engine[scoreChallenge scoring-v1]
  engine --> valid{Integer hints 0 to 2}
  valid -->|no| rejected[invalid_hint_count]
  valid -->|yes| ranked{Ranked solve}
  ranked -->|already awarded| duplicate[duplicate_award and zero points added]
  ranked -->|first ranked solve| ledger[Ledger write of 60 plus bonus]
  ranked -->|reveal, replay, practice, or unsolved| zero[Zero points and no ledger write]
```

The bonus is `max(0, 40 - 15 * hints - 5 * extra misses)`. Extra misses are incorrect attempts after the first. The bonus floor keeps a valid ranked solve at 60 or above.

## Account deletion

```mermaid
stateDiagram-v2
  [*] --> pending_verification
  pending_verification --> active: email verified
  active --> deletion_grace: deletion requested
  deletion_grace --> active: cancelled
  deletion_grace --> deleted: server time reaches grace end
  deleted --> [*]
```

The grace end is chosen by the server from configuration. The artboard date is not a schedule, and no 7-day, 14-day, or 30-day duration is assumed. `BRAINARENA_DELETION_GRACE_MS` is optional. While it is unset, a deletion request does not start grace. Finalizing early stays in `deletion_grace`. A second request does not move the deadline. The current account service can request and cancel grace. It does not run the transition to `deleted`. `deleted` hides the public profile, revokes sessions, and rejects later transitions.

Restriction and suspension are separate: `active` can become `restricted` or `suspended`, and each returns to `active` only through its own lift or reinstate event. A suspended account cannot start deletion until it is active again.

## Registered device session

A device session exists only after a verified access token includes `origin_jti` and a player record exists. The id is that claim. The server sets `createdAt`, `lastActiveAt`, and `absoluteExpiresAt` (`createdAt` plus 90 days). Inactivity of 30 days also makes `registeredSessionExpired` true. A client clock does not move those times.

```mermaid
stateDiagram-v2
  [*] --> active: origin_jti and server clock
  active --> active: later request updates lastActiveAt
  active --> expired: 30 days idle or 90 days absolute
  active --> revoked: player revokes this session
  expired --> revoked: player revokes this session
  revoked --> revoked: repeat revoke
```

Revocation is idempotent and stays on that `origin_jti`. It does not revoke other sessions and it does not call Cognito. The next protected request that presents the same `origin_jti` is rejected after the JWT check. A token without `origin_jti` never enters this lifecycle.

## Appeal

```mermaid
stateDiagram-v2
  [*] --> eligible
  eligible --> submitted: server clock and explanation
  submitted --> under_review: review starts
  under_review --> resolved: not taken; outcome values are undefined
```

`slaDueAt` is `submittedAt` plus 72 hours (`APPEAL_SLA_MS`). Both timestamps come from the server clock. A client clock is rejected and does not store a due time. A second submission is `appeal_exists`.

The player service performs only `submit`, and only from `eligible`. `POST /admin/appeals/:appealId/review` calls `start_review`. `StoredAppeal.outcome` is typed only as `null`. No approved outcome values are defined, and no administrative decision reason is defined. `transitionAppeal` therefore rejects `resolve` with `policy_unconfigured` and does not write `resolved`, `resolvedAt`, or `withinSla`. `POST /admin/appeals/:appealId/resolve` stays registered and returns that error. The 72-hour due time on submit is unchanged. A player cannot set `status`, `outcome`, `submittedAt`, or `slaDueAt`. A report moves from `submitted` to `under_review`, and from there to `actioned` or `dismissed`, only through `transitionReport`. Those steps are `POST /admin/reports/:reportId/review`, `/act`, and `/dismiss`. The last administrator subject is stored as `moderatedBy`. Player responses omit it.
