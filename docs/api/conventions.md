# API conventions

`GET /health` returns `productRoutesEnabled: true`. Guest-session, challenge-attempt, registration, profile read, guest-merge, `GET /players/me/progress`, `GET /players/me/achievements`, `GET /daily`, and `GET /seasons/current` routes are registered. `POST /players/me/achievements` is registered and does not grant an award. `GET /daily` and `GET /seasons/current` do not assign a challenge or store a season. Every other product path still returns 404:

```json
{
  "ok": false,
  "error": {
    "code": "not_found",
    "message": "This route is not implemented."
  }
}
```

## Success and failure

Every later product response uses the shared envelope.

Success:

```json
{ "ok": true, "data": {} }
```

Failure:

```json
{
  "ok": false,
  "error": {
    "code": "validation_error",
    "message": "The request is not valid.",
    "details": [{ "field": "displayName", "message": "Required." }]
  }
}
```

`details` is optional. `apiFailureSchema` in `packages/shared-validation` is the failure contract. `code` is one of `apiErrorCodes` in `packages/shared-types`.

`statusForError` in `services/api/src/http/errors.ts` maps those codes:

| Code | Status |
| --- | --- |
| `validation_error`, `invalid_incorrect_count`, `client_score_rejected`, `client_identity_rejected`, `client_clock_rejected`, `invalid_progress` | 400 |
| `unauthenticated` | 401 |
| `forbidden` | 403 |
| `not_found` | 404 |
| `conflict`, `duplicate_award`, `hint_limit`, `invalid_transition`, `session_expired`, `grace_period_open`, `appeal_exists`, `account_unavailable` | 409 |
| `policy_unconfigured` | 503 |

Handlers validate with Zod, call a service, and map the service result onto this envelope. They do not calculate scores or merge progress themselves.

AI helper and notification preference patches have no idempotency key. The body is a partial object. At least one known field is required. Unknown and protected fields are rejected before the player is saved. A client notification timestamp is `client_clock_rejected`. The stored preference is the player's record. It is not a delivery or a model call.

## Idempotency

Mutating contracts that set `idempotencyKey: true` require the header `Idempotency-Key`. The key is 8 to 80 characters from `A-Z`, `a-z`, `0-9`, `_`, and `-`.

`classifyIdempotency` decides the retry:

- No stored record: apply the operation and store the result.
- Same key and same request hash: return the stored success. Do not add points, achievements, or a second award.
- Same key and a different request hash: `409` with `conflict`.

Guest merge, ranked award, registration, challenge-session creation, answer, hint, reveal, completion, deletion request, report, and appeal use this rule.

## Authentication values

`playerApiContracts` uses these auth names. The registered routes check them.

| Auth | Meaning |
| --- | --- |
| `none` | No credential. Used only to create a guest session. |
| `guest_session` | `Authorization: Guest <credential>`. |
| `cognito_player` | `Authorization: Bearer <access token>`. The subject is the verified `sub`. |
| `guest_or_player` | Either credential. A bearer failure does not try the guest credential. |
| `session_owner` | The same credential must own the challenge session in the path. |

Cognito settings are `BRAINARENA_COGNITO_REGION`, `BRAINARENA_COGNITO_USER_POOL_ID`, and `BRAINARENA_COGNITO_APP_CLIENT_ID`. If any value is missing or does not match the expected shape, bearer requests fail with `unauthenticated` and the message `Authentication is not configured.` Guest routes keep working.

A client body cannot set a role, a player id, a guest id, a final score, a grace date, or an appeal deadline. On a report or appeal, `playerId`, `role`, `status`, and `outcome` are `client_identity_rejected`. `submittedAt`, `slaDueAt`, `resolvedAt`, `deadline`, and `withinSla` are `client_clock_rejected`. The idempotency hash includes the verified player id, so one player's key cannot replay another player's report or appeal. A repeated key with the same hash returns the original record. A different hash or operation is `409` `conflict`. A second appeal for the same decision is `409` `appeal_exists`.

## Development persistence

`createMemoryAdapters` keeps maps inside one application object. A new application gets empty maps. Nothing is shared across instances. Restarting the process drops every guest session, player, attempt, and award. That adapter stores the guest credential secret so a repeated create can return it. It is the default for local development and unit tests.

`BRAINARENA_PERSISTENCE=dynamodb` selects `createDynamoAdapters`. That mode requires `BRAINARENA_AWS_REGION` and `BRAINARENA_DYNAMODB_TABLE_NAME`. A missing value stops startup and does not assume a region. The DynamoDB adapter stores a hash of the guest credential and does not keep the secret. Tests of that adapter use an in-process port and do not call AWS. Cognito verification can use the network JWKS endpoint. Tests inject signing keys.

## Pagination and errors that are not built

Repository queries for achievements, devices, reports, appeals, and leaderboard rows take an opaque cursor and a limit from 1 to 100. The default page size is 50. `GET /players/me/sessions`, `GET /reports`, and `GET /appeals` are the registered lists. Report pages are ordered by report id. Appeal pages are ordered by decision id. A cursor from another player is `validation_error`. `GET /players/me/achievements` reads `ACH#` for the signed-in player. World and country leaderboard reads are registered. They do not query `BOARD#` while no season is active and a lifetime ranking is not configured. Administrative award history reads one player's stored awards. Mastery thresholds are not invented. Device revoke has no idempotency key. Repeating it returns the stored revoked record.
