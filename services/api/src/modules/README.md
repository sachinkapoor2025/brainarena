# Domain modules

Phase 6 Step 1 added domain types, pure lifecycle rules, repository interfaces, and validation schemas. Phase 6 Step 2 adds guest-session and challenge-attempt services. Phase 6 Step 3 adds Cognito access-token verification and registered-player resolution. Services depend on injected repositories, a clock, and an id source. `adapters/memory.ts` is a development and test implementation of the repository interfaces. It is not DynamoDB. Admin routes are not registered.

Implemented pure rules:

- `identity/` guest merge idempotency and session expiry.
- `players/` account and deletion transitions, including the default privacy for ages 15–17.
- `moderation/` report and appeal transitions. Appeal deadlines use a server clock.
- `admin-access/` role checks. A role supplied by the client is rejected.
- `leaderboards/` competitive-board eligibility.
- `notifications/` quiet hours. Security mail is not suppressed.
- `audit/` server-clock audit records. The hash chain is not implemented.
- `repositories.ts` is the persistence boundary. `adapters/memory.ts` implements the repositories used by Step 2.
- `identity/guest-session-service.ts` creates, reads, expires, records progress, and merges guest sessions.
- `identity/player-identity-service.ts` resolves a verified Cognito subject to one player profile.
- `players/player-account-service.ts` updates the display name and privacy preferences, and requests or cancels deletion when a grace duration is configured.
- `adapters/memory.ts` is the default in-memory store. `adapters/dynamodb/` implements the same repositories for the single application table. The table is not created by this package.
- `attempts/challenge-attempt-service.ts` starts sessions and applies answers, hints, reveals, and completion through the game engine.

`achievements/`, `content/`, and `jobs/` still have no service code. Leaderboard projections are not stored. `GET /health` remains registered alongside the guest and challenge routes.
