# BrainArena 2.0 — Architecture Overview

Phase 1 records the approved architecture, the product rules found in the Stitch export, and the decisions that still need confirmation. No application code, infrastructure, or design source was changed.

## Repository today

The git repository on branch `dev` contains:

- `README.md` — title only.
- `design/stitch-export/brainarena-uiux-export.zip` — original archive. Preserve it.
- `design/stitch-export/source/stitch_brainarena_score_and_share_fixes/` — extracted source of truth: 99 `code.html` artboards and `brainarena_2.0_color_burst_universe.md`.

There is no `package.json`, application source, test suite, CI workflow, or AWS template yet. Sample names, scores, and case text inside the HTML are design fixtures. They are not production seed data.

## Product

BrainArena is a thinking-and-play product for players aged 15–30. The tagline is **THINK. PLAY. EXPLORE.** The visual identity is the Color Burst Universe: warm cream reading surfaces, deep ink, and a small set of burst colours. Quirk is the mascot. One Quirk appears per screen and reacts after the player acts. Quirk does not reveal answers.

Five game zones share one points ledger:

| Zone | Player-facing idea | Accent token in the design system |
| --- | --- | --- |
| Mystery Zone | Alibi and deduction cases | Uses electric violet; no separate zone token |
| Funny Zone | Wordplay and comedy | `funny-yellow` `#FFD23F` |
| Idea Lab | Lateral thinking | `idea-pink` `#FF5FA2` |
| Puzzle Zone | Visual and spatial patterns | `puzzle-blue` `#2F6BFF` |
| What If? Zone | Thought experiments | No dedicated colour token; use the shared burst palette |

Difficulty inside a zone is Beginner, Intermediate, and Advanced. Beginner is open. Intermediate and Advanced unlock through mastery. Mastery is independent of leaderboard points.

The desktop game-management artboard prints mastery thresholds for three zones only: Mystery 300 / 800, Funny 250 / 700, Idea Lab 250 / 750. Puzzle Zone and What If? Zone thresholds are not in the export. Do not invent them.

## Approved technology

| Area | Technology |
| --- | --- |
| Player mobile | React Native + Expo |
| Player web | React Native Web |
| Admin web | Next.js |
| Backend | Node.js + TypeScript |
| APIs | AWS Lambda |
| API Gateway | HTTP APIs |
| Database | DynamoDB |
| Authentication | Amazon Cognito User Pools |
| Infrastructure | AWS SAM + CloudFormation |
| Player web hosting | AWS Amplify Hosting, its own application |
| Admin web hosting | AWS Amplify Hosting, a separate application |
| Mobile release | Expo EAS Build and EAS Submit |
| CI/CD | GitHub Actions |
| Monorepo | pnpm workspaces + Turborepo |
| Language | TypeScript |
| Package management | pnpm |

Docker is optional and is not required to run the first application. No alternative framework or database will be introduced unless a later phase explains the reason and gets approval.

Player mobile and player web share React Native UI. Admin web is a separate DOM application. Shared visual truth is the token package, not a single component library imported by both React Native and Next.js.

## Applications and shells

The HTML files are fixed artboards. Implementation is fluid inside the design-system ranges, and it must match the artboard at the reference width.

| Range | Reference | Player shell | Admin shell |
| --- | --- | --- | --- |
| 360–430px | 390px | Single column, 20px side margins, 44px targets. Root destinations use a bottom bar: Home, Explore, Ranks, Profile. Challenge flow uses a back header. | Deep-ink header, environment badge, role, and a collapsible drawer. The overview artboard collapses navigation to Overview, Content Studio, Moderation & Appeals, Operations & DLQ, and Audit & System. Detail screens stack cards with a sticky primary action. |
| 768–1024px | 768px and 834px | Core play (home, zones, challenge, leaderboards, profile) uses a 768px frame and a 96px icon rail. Account, safety, and lifecycle artboards use an 834px single column without that rail. | 834px frame. Compact deep-ink top bar with the environment badge and role. Content uses two-column grids. Several artboards show the bar and the module content only; the app still needs a module switcher in that bar. |
| 1280–1920px | 1280px | Logged-in app: 240px left sidebar (Home, Game Zones, Leaderboards, Achievements, Profile, Settings), main column, and a right panel for Quirk, the ledger, and scoring rules on challenge screens. Logged-out browser: top header from the responsive-web artboards. | 240px deep-ink sidebar, environment badge, role badge, dense tables, and side detail drawers. |

Player web serves the responsive-web artboards when logged out and the desktop, tablet, or mobile app artboards when the viewport and session match. A phone browser follows the 390px player designs. A desktop browser follows the 1280px player designs. Native iOS and Android follow the same player designs through Expo, including tablet layouts on tablet devices.

Admin is Next.js only. It is not a React Native app.

## Design source

Every screen HTML file repeats the same Tailwind CDN config, Google font links, and Material Symbols link. The design-system markdown is the canonical token list. Phase 3 turns that list into `packages/ui-tokens` once. Screens are rebuilt in React Native or Next.js. The original HTML is not loaded inside the apps.

Tokens to preserve:

- Colours, type roles, the 4px spacing scale, radii, and motion durations in `brainarena_2.0_color_burst_universe.md`.
- Display and scores use Bricolage Grotesque. Body and labels use Plus Jakarta Sans. Codes use JetBrains Mono. Scores and ranks use tabular figures.
- Sentence case for headings, buttons, and body. Uppercase is limited to short 11–12px eyebrows.
- The primary game action is energetic orange `#FF7043`, once per screen, with a 5px `#C2410C` press shadow. Light text is never placed on lime, cyan, or orange.
- Cards sit on white over cream with a 1px outline and a soft ink shadow. Hero stages use deep ink.
- Motion uses transform and opacity only, and it honours reduced motion. Press 120ms, pop 280ms, float 4000ms.
- Icons in the export are Material Symbols Outlined. Player apps bundle the font through Expo. Admin loads it with `next/font` or a bundled font file. Production builds do not depend on a runtime CDN.

Quirk, zone, and reward imagery is a mix of `lh3.googleusercontent.com` URLs and inline `data:image` payloads inside 19 of the larger HTML files. Those URLs are Stitch hosts and are not a production asset pipeline. Phase 3 copies the referenced images into an owned asset directory without editing the HTML source.

Nine artboards contain small scripts that switch tabs or role previews. Those scripts demonstrate multiple states of one screen. They are not application logic.

## Domain rules taken from the designs

These rules are product requirements already drawn in the export. Later phases implement them. They are not placeholders.

### Identity and sessions

- No social SSO. Sign-in is email and password through Cognito User Pools.
- Email verification is required before competitive leaderboard participation.
- Registration collects birth date only long enough to store an age category: `15-17` or `18+`. The full date of birth is not stored or shown. Players aged 15–17 start with public visibility toggles off.
- Registered country is chosen at registration and stays fixed. Browsing another country's leaderboard does not change it.
- Guest play is first-class. A guest can play all five zones. The export specifies a 24-hour auto-renewing guest token and a 30-day inactivity expiry. Guest progress is stored on the server.
- Converting a guest account merges eligible points once. The merge is idempotent. Duplicate challenge rewards are rejected. A transfer can be pending, processing, completed, failed and safe to retry, already transferred, or blocked because the guest session expired.
- Registered sessions expire after 30 days of inactivity or 90 days absolute, whichever the designs state for that screen.
- Admin sessions expire after 30 minutes of inactivity.
- MFA is optional for admin accounts. Super Admin production overrides require MFA.
- Admin views never show passwords, Cognito tokens, raw dates of birth, or private email addresses.

### Points ledger

`PointsLedger` is the only authority for ranking points. World and country boards are projections of that ledger. Direct score editing is not a feature. An adjustment, if one is ever allowed, goes through an audited workflow. The client never submits a score for the server to trust.

Season and all-time totals are both kept. The daily reset shown in admin is 00:00 UTC. A previous daily case remains playable in practice and awards 0 ranking points. A ranked clear is recorded once.

Artboard numbers are inconsistent about whether India `#212` is a season rank or an all-time rank. The implementation uses four projections per player: world season, world all-time, registered-country season, and registered-country all-time. Fixture digits are not the schema.

### Scoring

The shared game engine and the backend both apply this rule. The formula below is the approved scoring-v1 rule, including the bonus floor. `packages/game-engine` is the only scoring authority. A client final score is not accepted.

- Base points: 60.
- Bonus pool: 40.
- Maximum two hints. Each hint costs 15 bonus points.
- The first incorrect answer is free.
- Each additional incorrect answer costs 5 bonus points.
- Revealing the solution awards 0 ranking points.
- Replay and practice award 0 ranking points.
- The Mango Cake example is one hint and one free miss: `60 + (40 - 15) = 85`.
- Two hints and no misses drop the maximum to 70, which is `60 + (40 - 30)`.

```text
bonus = max(0, 40 - (15 * hintsUsed) - (5 * max(0, incorrectCount - 1)))
hintsUsed is 0, 1, or 2
rankedAward = 0 when the player reveals or when the attempt is replay/practice
rankedAward = 60 + bonus for a ranked solve
```

### Privacy, notifications, and deletion

- Privacy settings cover world-leaderboard visibility, showing the registered country, and spoiler-free share cards.
- AI helper settings cover Quirk nudges, a post-case explanation, and Strict Solo mode. Nudges are guiding questions. They do not spend the hint allowance and they do not reveal the answer. Strict Solo hides nudges during ranked play. Paid hints still cost 15 bonus points.
- Quiet hours are intended to suppress promotional and engagement notifications. The design sample window is 22:00–08:00 in `Asia/Kolkata`. Security events (new device, password change) ignore quiet hours. A stored new device session commits a pending security intent with the session. The push is enqueued on that admission when a queue is present, or on a later admission if the queue was absent or unavailable. A queued intent is not enqueued again. Password change remains a preview and does not enqueue. A new profile enqueues the welcome email and does not enqueue a push. A new account stores quiet hours disabled, `22:00` to `07:00`, with the label `UTC`. That label is not treated as a verified IANA zone. The push dispatcher sends security regardless of the window. It evaluates engagement and the daily case with `deliversNotification` only when the stored label is `UTC`. Another label returns `policy_unconfigured`. Promotional push is not sent from `promotionalEmail`. No push-consent field is stored, so that category stays `policy_unconfigured` unless an enabled UTC quiet window suppresses it.
- Promotional email consent is separate from essential security mail.
- Account deletion requires re-authentication and typing `DELETE`. The grace period is system-configured. The player can cancel before it ends. Completion removes public profile and leaderboard visibility, revokes sessions, and deletes or anonymises eligible data. After completion the account is unavailable.

### Safety

- A player can report a profile, display name, or Idea Lab submission. Reasons shown: harassment or abuse, spam or promo links, spoiler, inappropriate bio.
- One appeal is allowed against an eligible decision. The review target is 72 hours. The outcome is not promised. The player API files a report and, when that player's report is already `actioned` or `dismissed`, files one appeal. It does not warn, remove content, restrict, suspend, or decide the appeal. Administrators review, act, and dismiss reports, and start appeal review, through `/admin/reports` and `/admin/appeals`. Appeal resolve stays registered and does not record a decision, because no appeal outcome values are defined. The role comes from the verified Cognito groups.
- Appeal attachments: at most 3 files, 5 MB each, JPEG, PNG, WebP, or PDF. Admin-side private attachments expire after 90 days.
- Moderation actions shown: warning, content removal, 24-hour temporary restriction, suspension, and dismiss.
- Content Manager and Reviewer can view the moderation queue. They cannot execute moderation actions.
- An Operations Manager cannot decide an appeal against their own original moderation action. The case is reassigned or escalated to Super Admin.

### Admin operations

- Content moves Draft, then Submitted, then Approved, then Published. Published versions stay immutable. Review feedback is kept on the version.
- Production publishing is a Super Admin action and requires MFA.
- Bulk mastery recalculation is limited to Super Admin and Operations Manager. It uses filters, a preview count, and a cancellable job.
- Background work uses three queues in the designs: Critical, Standard, and Analytics. Job history shows the latest 5 executions and retains them for 30 days.
- Dead-letter retention is 14 days. A replacement chain stops at depth 3. Error categories are permanent, transient, and unknown. Super Admin may apply one final override with a reason code: `DATA_CORRECTION`, `SCHEMA_COMPATIBILITY`, or `UPSTREAM_RESTORED`. The original job stays immutable.
- The audit log is append-only. Each record stores `previousHash` and `currentHash`. A checkpoint runs every 10 records. A mismatch sets the chain to `BLOCKED` and stops admin writes until Super Admin reconciliation.
- AWS budget alerts at 50, 80, and 100 percent are email only. They do not shut down gameplay.
- The comms artboard names SQS, Lambda, Nodemailer, and configurable SMTP. Marketing mail and security mail stay separate.

### Roles

Backend authorisation is the enforcement point. Hiding a button is not the control.

| Capability | Content Manager | Reviewer | Operations Manager | Super Admin |
| --- | --- | --- | --- | --- |
| Drafts, versions, submit | Create and edit | View | No | Full |
| Approve or reject submitted content | Cannot approve own content | Approve or reject with a mandatory reason | No | Full |
| Production publishing | No | No | No | Approve, with MFA |
| Moderation actions and eligible appeals | View queue only | View queue only | Act, except an appeal of their own action | Full |
| DLQ final override, audit recovery, role assignment | No | No | No | Yes |
| Bulk mastery recalculation | No | No | Yes | Yes |

The permission matrix drawn in `admin_leaderboards_marketing_analytics_system` labels the Content Manager approval cell "Blocked (Own)". The content-studio role previews show no approve or reject controls on the Content Manager's own draft. Whether a Content Manager may approve another author's submission is an open decision below. Until that is confirmed, the safe implementation is: Content Managers author and submit; Reviewers approve or reject; nobody approves their own content; only Super Admin publishes.

Reviewer access to DLQ redrive and audit recovery returns an access-denied state, matching the admin login artboard.

## Backend shape

Lambda handlers stay thin. Each domain module owns its service, repository, and domain logic. Handlers validate input, call the service, and map the result to one response envelope.

Phase 6 Step 1 defines the domain types, lifecycle rules, repository interfaces, and player API contracts. Phase 6 Step 2 adds the guest-session and challenge-attempt services and an in-memory repository adapter. Phase 6 Step 3 verifies Cognito access tokens, resolves a registered player from the token subject, and exposes registration, profile read, guest merge, and registered challenge sessions. Phase 6 Step 4 adds profile update, privacy preferences, and deletion request or cancel. The deletion grace duration stays unset until configuration supplies it. Phase 6 Step 5 adds DynamoDB adapters and a SAM table definition. The default process still uses memory. Phase 6 Step 6 stores and returns AI helper and notification preferences, including quiet hours, on the existing player profile. Saving them does not run an AI model or send a notification. Phase 6 Step 7 records registered device sessions from the verified Cognito `origin_jti` and revokes that application session. It does not call Cognito to revoke a refresh token. Phase 6 Step 8 lets a verified player file and read reports and appeals on `POST` and `GET /reports` and `/appeals`. Appeal submission uses the existing 72-hour rule. Review and appeal decisions are not registered. No table or user pool is created by this repository.

The modules below are the backend boundary. Types and pure rules now exist for identity, players, attempts, leaderboards, achievements, notifications, moderation, audit, and admin access. Content studio can draft, submit, review, and publish a challenge version. Jobs and the hash chain still have no service code:

- Identity and sessions, including guest sessions and progress transfer.
- Players, privacy, devices, and account deletion.
- Catalogue: zones, challenges, seasons, daily schedule.
- Attempts and the points ledger.
- Leaderboard projections.
- Achievements and mastery.
- Notifications and quiet hours.
- Content studio and publishing.
- Moderation and appeals.
- Jobs, queues, and DLQ recovery.
- Audit hash chain.
- Admin access and role assignment.

Every write that can be retried uses an idempotency key. That includes guest transfer, ranked award, deletion request, publish, mastery job start, and DLQ redrive.

The local development path is a Node server that calls the same services. SAM local and Docker are optional.

API Gateway HTTP APIs front the Lambdas. DEV and PROD get separate tables, user pools, API URLs, secrets, and deploy parameters. Nothing in Phase 1 creates AWS resources. Credentials are never committed.

GitHub Actions deploys DEV from `dev` after CI succeeds for that commit. A push to `main` prepares PROD after CI succeeds, and the `production` environment must approve it before deployment. Authentication uses the shared IAM user `brainarena-github-deployer` and repository secrets.

The backend deploy is the SAM stack: API Gateway HTTP APIs, Lambda, DynamoDB, and Cognito. Player web and admin web are separate Amplify Hosting applications. Player web publishes the Expo web export. Admin web publishes the Next.js app. Neither frontend deploy changes the other or the SAM stack. The first addresses are the HTTPS URLs Amplify generates. Custom domains are connected later on those applications with DNS and HTTPS. Domain names are not chosen in this document.

Android and iOS are built with EAS Build and submitted with EAS Submit. Google Play uses internal testing before production. Apple uses TestFlight before App Store production. A compatible JavaScript change can ship as an OTA update. A native change requires a new store build. No Amplify app, EAS project, or AWS resource is created by this document.

## Data model

DynamoDB is the system of record once a stack is deployed. Phase 6 Step 5 uses one application table. Alternate lookups for a Cognito subject and a guest credential are separate items in that table, not a global secondary index. Leaderboard rows use a board partition. The key patterns, transactions, and the reason for one table are in `docs/architecture/dynamodb-data-model.md`. Progress and mastery keys are documented there and are not written by a service yet.

The table template is `infrastructure/template.yaml`. DEV and PROD names are parameter files. The template does not choose a region. The deployment workflow selects `us-east-1`.

## What the first implementation will not fake

- Authentication calls Cognito. There is no local password table presented as login.
- Ranked scores are computed on the server from attempt events.
- Empty, loading, error, and success states from the component sheet and the multi-state artboards are real UI states.
- Buttons that exist in the designs perform the action they label, or they are hidden when the role cannot perform it. They are not inert controls styled to look active.

## Open decisions

These need an answer before the phase that would make them expensive to change. Phase 2 can start after review of this document set; items 4–8 can stay open until the phase named beside them.

1. **Bonus floor.** Confirmed. Hints and extra misses subtract from the 40-point bonus, the bonus never goes below 0, and a valid ranked solve scores 60 to 100. Reveal, replay, and practice award 0. The engine records this as `scoring-v1`.
2. **Content Manager approval scope.** Confirm that a Content Manager can author and submit only, and that only a Reviewer or Super Admin can approve or reject. The alternative reading of "Blocked (Own)" is that a Content Manager may approve another author's work.
3. **Guest sessions.** Confirmed as an approach. Cognito User Pools do not cover anonymous play, and Cognito Identity Pools are not used. A guest session is server-issued, stored in the application table when DynamoDB mode is on, exchanged for a Cognito user at registration, and merged once. The table definition exists. Creating the live table still waits for an approved deploy.
4. **Puzzle and What If mastery thresholds.** The five-zone table only prints Mystery, Funny, and Idea Lab. Supply the Intermediate and Advanced numbers for the other two zones before game-management seed data exists. Needed before Phase 7–8.
5. **Player package layout.** Phase 2 should add `packages/player-ui` so Expo native and React Native Web share screens. Admin components stay in `apps/admin-web`. This is a small addition to the approved tree because Next.js cannot import React Native components.
6. **Email transport.** The comms artboard specifies SQS, Lambda, Nodemailer, and configurable SMTP. The API now has that job, queue adapter, and worker. The SQS handler is `services/api/src/handlers/email-worker.ts`, separate from the API server. Production composition uses the DynamoDB document client, the durable delivery ledger, Nodemailer, and the existing welcome template. Missing DynamoDB or SMTP configuration fails closed. A delivery claim is `JOB#<idempotency key>` / `STATE` on the existing application table. SMTP acceptance and the `sent` write are separate, so a crash between them can send a second copy after the 120-second claim lease. A send that outlives that lease can also send a second copy. Amazon SES is not used. The SAM template does not create the queue, a dead-letter queue, or the function, and no mailbox is contacted from this repository. `/operations` does not read the delivery claim and does not report a queue depth or a send count.

7. **Push transport.** Expo Notifications, FCM, APNs, and Web Push share one dispatcher. The route is chosen from the platform and the token shape. Tests supply mocked transports. Empty provider settings do not construct a live client. A delivery claim is `JOB#<idempotency key>` / `PUSH` on the existing application table. Provider acceptance and the `sent` write are separate. The SQS handler is `services/api/src/handlers/push-worker.ts`, separate from the API server. It uses the DynamoDB ledger when DynamoDB mode, a region, a table name, and at least one provider setting are present. Missing configuration returns the queue message as a batch failure and does not open an in-memory ledger. A complete provider setting constructs that provider's HTTP client. Tests inject the HTTP layer, so no provider is contacted. An incomplete setting does not construct a client. No push credential, queue, or function is configured in this repository. Player mobile requests Expo notification permission after a saved profile and reads a device token when `EXPO_PUBLIC_BRAINARENA_EAS_PROJECT_ID` is empty. Player web uses the browser Notification and Push APIs. Without `EXPO_PUBLIC_BRAINARENA_PUSH_WEB_PUBLIC_KEY` it does not prompt or subscribe. A denial is not requested again. Registration succeeds only after the API stores the device. `/operations` does not read push delivery claims or security publication intents, and `/audit` does not list those events.
7. **Quirk nudge provider.** No model or API is named. Settings and preference storage can ship without a model. Generating nudge text waits for an approved provider. Needed before any AI integration, not before the settings screens.
8. **AWS region.** The table design is one application table, recorded in `docs/architecture/dynamodb-data-model.md`. The region is still unspecified and is not written into the template. No resources will be created without a separate approval to deploy.
9. **Admin navigation canonical list.** Verified and approved. The 12 routes are `/login`, `/`, `/content`, `/games`, `/achievements`, `/players`, `/moderation`, `/appeals`, `/operations`, `/dlq`, `/audit`, and `/platform`. `/appeals` and `/dlq` stay separate modules. The desktop overview artboard's 13 sidebar entries are in-page anchors, not extra routes. Seasons & Rewards is a label for season content on `/games` and the mastery catalogue on `/achievements`. Leaderboards, Notifications, Email Marketing, Analytics, and System Settings are sections of `/platform`.
