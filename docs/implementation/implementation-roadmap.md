# Implementation Roadmap

Work proceeds in the order below. A phase is finished only when its checks pass and its summary lists real files. Incomplete screens stay listed as incomplete. Phases 1, 2, 3, 4, and 5 are approved. Phase 6 Steps 1 through 9 are approved. The admin shell is approved. Phase 7 Step 1, Content Studio, includes review and is approved. Phase 7 Step 2, Game Management, is approved. Phase 7 Step 3, Achievements, is approved. Phase 7 is approved. All 12 admin routes are approved. Phase 8 Step 1, points ledger and gameplay integrity, is approved. Phase 8 Step 2, mastery and progression, is approved. Phase 8 Step 3, achievement system foundation, is approved. Phase 8 Step 4, season and daily challenge lifecycle foundations, is approved. Phase 8 Step 5, world and country leaderboards, is approved. Phase 8 Step 6, challenge content lifecycle and publishing integrity, is approved. Phase 8 Step 7, gameplay edge cases and end-to-end integrity, is approved. Phase 9 Step 1, the Cognito player authentication lifecycle, is approved. Phase 9 Step 2, email delivery, is approved. Phase 9 Step 3, push notification delivery, is approved. Phase 9 Step 4, the push queue and worker, is approved. Step 5, product event integration, is approved. Step 6, authentication and communications integration hardening, is implemented and waiting for review. It is not approved. Phase 10 has not started.

The approved stack is fixed: Expo and React Native Web for players, Next.js for admin, TypeScript Lambdas behind API Gateway HTTP APIs, DynamoDB, Cognito User Pools, SAM, GitHub Actions, pnpm, and Turborepo. Player web and admin web are separate AWS Amplify Hosting applications. Android and iOS use Expo EAS Build and EAS Submit. Docker is optional.

## Phase 1 — Analysis and inventory

**Status:** Approved. No application code was added in this phase. The Stitch HTML, zip, and design-system markdown were not modified.

**Produced:**

- `docs/architecture/overview.md`
- `docs/architecture/monorepo-structure.md`
- `docs/implementation/design-inventory.md`
- `docs/implementation/implementation-roadmap.md`

**Findings that later phases must follow:**

- 99 HTML artboards: 11 component sheets, 52 player surfaces, 36 admin surfaces.
- Player and admin shells differ by viewport. Tablet core play is a 768px rail. Tablet account and admin are 834px. Desktop player and admin sidebars are different components.
- Scoring, RBAC, guest merge, deletion, appeals, DLQ, and the audit chain are specified in the designs and are backend rules.
- Quirk imagery is hosted on temporary Stitch URLs and inline data URIs. It has to be copied into owned assets before those screens can ship.
- Open decisions are listed in the architecture overview. Items that block a later phase are repeated in that phase below.

## Phase 2 — Monorepo foundation

**Status:** Approved. The workspace from `docs/architecture/monorepo-structure.md` is in place, including `packages/player-ui`. Strict TypeScript, shared ESLint and Prettier config, Turborepo, and Zod are wired. Package entry points typecheck. Scoring, screens, authentication, AWS resources, and CI workflows are not implemented.

**Checks actually run (Node.js 24.22.0, pnpm 12.29.0):**

- `pnpm install` completed. `pnpm list -r --depth -1` shows all 10 workspace packages.
- `pnpm typecheck` succeeded, including `next typegen` before the admin TypeScript check.
- `pnpm lint` succeeded, and `scripts/check-boundaries.mjs` reported that dependency boundaries hold.
- `pnpm format:check` succeeded. `docs/` is excluded so the approved Phase 1 documents are not reformatted.
- `pnpm test` succeeded: 1 game-engine test and 2 API foundation tests.
- `pnpm build` succeeded for the shared packages, the API, the Next.js admin app, and the player-web Expo export.
- `expo start` for `@brainarena/player-mobile` reached `Waiting on http://localhost:8081`.
- The API process on `127.0.0.1:4000` returned the foundation health payload. `GET /players` is covered by the API test, which expects 404.

**Intentionally not created:** `infrastructure/template.yaml`, DEV/PROD parameter files, and GitHub Actions. Those remain Phase 10 and Phase 11. At the end of Phase 2, `packages/ui-tokens` exported a skeleton status only. `packages/game-engine` still exports no scoring function. `@brainarena/player-mobile` has no native binary build script.

**Exit:** The workspace installs and the foundation checks pass. Design files were not modified.

## Phase 3 — Design tokens and shared components

**Status:** Complete, pending review. `packages/ui-tokens` now holds the Color Burst Universe tokens as typed values. `packages/player-ui` implements the player sticker-sheet components and a development-only showcase. Both player apps render that showcase. Admin DOM components were not built: this phase's instructions keep an admin component library out of scope. The admin app remains the Phase 2 foundation page.

**Tokens:** Colour palette and semantic roles, type scale, spacing, radii, borders, game-key depth, soft card elevation, motion durations, breakpoints, and contrast helpers. Tokens are plain TypeScript objects. They do not depend on CSS variables.

**Player components:** Badge (numeric, status, success, hint, dot), Button (primary, secondary, tertiary, danger, icon, with-icon, plus disabled), Card (elevated, action, interactive, selected), TextField (standard and error), Toggle (standard, label, description), ConfirmationDialog (confirm and destructive), FeedbackState (empty, loading, success, error), StatusIndicator (five tones), DataList (table and cards), TypeText, and player navigation primitives (bottom bar, 96px rail, 240px sidebar). The admin sidebar sticker is not implemented here.

**Quirk:** Three drawings were extracted from inline images in the Stitch HTML without editing that HTML: thinking, encouraging, and welcome. Celebrating and cheering exist only as remote URLs that did not return image bytes, so they are not bundled. Material Symbols Outlined is not bundled because React Native does not render its ligatures. Navigation uses the designed text labels.

**Checks actually run:**

- `pnpm typecheck`, `pnpm lint` (including dependency boundaries), and `pnpm format:check` succeeded.
- `pnpm test` succeeded: 5 token tests, 5 player-ui style and interaction tests, 1 game-engine test, and 2 API foundation tests.
- `pnpm build` succeeded, including the Next.js admin app and the player-web Expo export. The web bundle includes the six font files and the three Quirk images.
- `@brainarena/player-mobile` typechecks against the same components. It still has no native binary build script.
- A browser click-through and a device launch were not run. The player-web export is the web rendering check.

**Exit:** Later player screens can import these components. No gameplay, scoring, authentication, admin screens, AWS resources, or GitHub Actions were added. The Stitch export was not modified. Phase 4 has not started.

**Decisions used here:**

- Player styling uses token objects and React Native styles. NativeWind was not added. Admin Tailwind generation waits until admin components are in scope.
- Icon controls use a 44px target. The icon sticker draws 40px.
- The game-key depth is 5px in `#C2410C`, from the design system. One card sticker draws 4px.
- Soft card shadows use deep ink. The stickers say `shadow-sm` and `shadow-lg` without pixel values.
- Widths from 1024px through 1279px use the tablet rail. Desktop sidebar starts at 1280px.
- Dialogs use a deep-ink scrim at 45% opacity. The sticker shows the card without a page scrim.

## Phase 4 — Player shell and navigation

**Status:** Approved. Both player apps mount `PlayerShell` from `packages/player-ui`. The component showcase is no longer the home screen. Every inventory route resolves to a clearly marked placeholder. No gameplay, scoring, authentication, or admin UI was added.

**Shells:** Phone root routes use the bottom bar (Home, Explore, Ranks, Profile). Challenge and other pushed routes use a back header and hide that bar. Tablet core play uses the 96px rail from 768px through 1279px, including 1024px. Account and safety routes at tablet width are a single column with a back header and no rail. Desktop from 1280px uses the 240px sidebar (Home, Game Zones, Leaderboards, Achievements, Profile, Settings) and a guest chip that does not pretend anyone is signed in. Challenge routes add the Quirk panel only at desktop width. Logged-out web `/` uses the browser header and does not use the sidebar or bottom bar. Native `/` is the welcome entry.

**Quirk:** Welcome pose on welcome, web home, guest entry, and transfer. Thinking pose on zones and on challenge. The cheering and celebrating poses are still unavailable, so home, leaderboards, achievements, and completion do not show a substitute character.

**Checks actually run:**

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, and `pnpm build` succeeded. Player-ui tests are 10, including 5 navigation tests.
- Player web was opened at `http://localhost:8081`. Checked widths 390, 768, 834, 1024, 1279, and 1280, plus a wide logged-out desktop. Clicked the logged-out Play Now control, the desktop sidebar destinations, the phone bottom tabs, and the challenge back header. Unknown `/not-a-route` shows the not-found placeholder. No horizontal overflow was measured at those widths. Metro logged no bundle error.
- A device or emulator was not launched.

**Exit:** Every player route has a destination. Later screens stayed placeholders until their phase.

## Phase 5 — Player screens and gameplay

**Status:** Approved, including Group 3. The leaderboard scoring reminder now says "−5 bonus points per extra miss". The scoring preview formula was not changed. Phase 6 Step 1 has started from that approval.

**Group 1 screens:** Welcome, guest entry with sign-in and registration, guest progress transfer, home dashboard, and game zone discovery. Both player apps render them through `PlayerShell`. Web `/` stays the logged-out browser home. Native `/` is the deep-ink welcome. Home figures, the transfer ledger, and the logged-out season line are development preview copy. Sign-in, registration, verification, reset, guest entry, and transfer confirmation do not create a session or write progress.

**Shells kept from Phase 4:** Phone bottom navigation on home and zones. Tablet rail from 768px through 1279px. Desktop sidebar from 1280px. Entry and transfer keep the back header and do not use the sidebar or rail. Logged-out pages do not use the signed-in sidebar.

**Quirk:** Welcome pose on welcome, logged-out home, guest entry, transfer, and the tablet home (that artboard's alt is the mascot). Thinking pose on phone and tablet zone discovery. Phone and desktop home ask for the cheering pose, which is still not bundled, so those widths do not show a substitute.

**Checks actually run:**

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, and `pnpm build` succeeded. Player-ui tests are 15, including journey, validation, zone navigation, and shell-arrangement tests.
- Player web was opened at `http://localhost:8081`. Clicked Sign In, empty and filled sign-in, Play as Guest, Explore All 5 Zones, the Mystery card, empty registration, and Confirm and Transfer Progress. Checked 390, 768, 834, 1024, 1280, and 1440. No horizontal overflow was measured. The page error listener stayed empty, and Metro logged no bundle error.
- The deep-ink native welcome was not opened in a browser. `adb` is not installed, and no emulator was launched.

**Exit for Group 1:** Welcome can reach guest entry, sign-in, and registration. Guest preview opens home without a server session. Home opens zone discovery, and a zone card opens the existing zone placeholder. Transfer confirmation states that nothing was merged.

**Group 2 screens:** Challenge gameplay, the hint ledger, incorrect-answer feedback, solution reveal, and completion points. The only playable case is the development preview "The Missing Mango Cake". It is labelled as a preview and is not the live library. Unknown challenge ids show an error and a route back to zones. Preview totals are not written to a ledger, a rank, or a player record.

**Gameplay state:** A typed reducer covers the open case, a submitted answer, a correct completion, an incorrect attempt, an open hint ledger, a used hint, a revealed solution, and replay or practice. Accuse locks until retry, so a second press cannot add another miss. Hints stop at two. Reveal, replay, and practice award zero, and a later accusation cannot turn a reveal into a scored solve.

**Scoring preview:** A ranked solve uses `60 + max(0, 40 − penalties)`. Each hint costs 15 bonus points. The first miss is free. Each extra miss costs 5 bonus points. Bonus cannot fall below zero, so a valid ranked solve is 60 to 100. The header shows that preview while the case is open. The API does not score the attempt.

**Quirk:** Thinking on the desktop and tablet play panel, and on the phone solution reveal. Encouraging after a hint or a miss. Phone play has no mascot, matching that artboard. The completion celebrating pose is not in the local set, so the completion frame stays empty and says so.

**Checks actually run for Group 2:**

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, and `pnpm build` succeeded after the gameplay work. Player-ui tests are 21, including the preview score, hint cap, bonus floor, reveal, replay, practice, and duplicate-accuse cases.
- Player web was opened at `http://localhost:8081`. The mango case was played at a 1920 desktop window and checked again at 390, 768, 834, 1280, and 1440. The pass clicked a suspect, Accuse, Try Again, Use Hint, Reveal, Share Result, Replay for Practice, Next Mystery Case, Go back, Play Daily Case, and an unknown id. No horizontal overflow was measured. The page error listener stayed empty.
- `adb` is not installed, and no emulator was launched. Player mobile typechecks with the shared screens and was not opened on a device.

**Exit for Group 2:** The preview case can be answered, hinted at most twice, retried after a miss, revealed for zero, or completed with a development-only points breakdown. Replay returns to the case at zero ranking points.

**Group 3 screens:** World and country leaderboards, the achievement shelf, profile, privacy, AI helper, notifications and quiet hours, security and devices, reports and appeals, account deletion, and the five zone catalogues. Every figure is a development preview. Rank, trophies, settings, mail, sessions, reports, and deletion are not written anywhere.

**Routes:** Existing player paths render these screens. Phone account screens keep the back header. Tablet privacy and AI stay in the rail. Desktop privacy and AI share one page. Only Mystery's featured case opens the mango-cake preview. The other catalogue rows do not start a challenge.

**Checks actually run for Group 3:**

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test`, and `pnpm build` succeeded. Player-ui tests are 30, including leaderboard filters, the achievement shelf, local settings, quiet hours, revoke and password previews, report and appeal validation, deletion confirmation, and zone navigation.
- Player web was opened at `http://localhost:8081`. Clicked world and country boards, all-time, achievements, profile, privacy and Strict Solo, notification read state, quiet hours, revoke confirmation, report validation, the sample decision, deletion request and cancel, Funny Zone, Open Case File, Idea Lab, Puzzle Zone, and What If. Checked 390, 768, 834, 1280, and 1440. No horizontal overflow was measured. The page error listener stayed empty.
- `adb` is not installed, and no emulator was launched. Player mobile typechecks with these screens and was not opened on a device.

**Still later:** The admin shell. No player inventory screen from the route table remains a placeholder except unknown paths. The leaderboard deduction sentence was corrected after this group was approved.

**Exit for Group 3:** A player can browse the preview boards, shelf, profile, and account screens, change local switches, and open the mango-cake case from Mystery Zone. None of those actions update a rank, award a trophy, send mail, revoke a session, file a report, or delete an account.

## Phase 6 — Backend contracts, then the admin shell

**Status:** Steps 1 through 9 are approved. The admin shell is approved. Phase 7 Step 1, Content Studio, includes review and is approved. Phase 7 Step 2, Game Management, is approved. Phase 7 Step 3, Achievements, is approved. Phase 7 is approved. All 12 admin routes are approved. Phase 8 Step 1, points ledger and gameplay integrity, is approved. Phase 8 Step 2, mastery and progression, is approved. Phase 8 Step 3, achievement system foundation, is approved. Phase 8 Step 4, season and daily challenge lifecycle foundations, is approved. Phase 8 Step 5, world and country leaderboards, is approved. Phase 8 Step 6, challenge content lifecycle and publishing integrity, is approved. Phase 8 Step 7, gameplay edge cases and end-to-end integrity, is approved.

**Step 1 delivered:** Domain types in `packages/shared-types`. Zod contracts in `packages/shared-validation`. Scoring-v1 and the challenge-session reducer in `packages/game-engine`. Pure guest-merge, session-expiry, account, appeal, quiet-hour, audit, and RBAC rules under `services/api/src/modules`, plus repository interfaces with no adapter. `GET /health` is still the only registered route. `POST /guest-sessions` returns the foundation 404. No DynamoDB table, Cognito client, SAM template, or GitHub workflow was added.

**Step 1 documents:** `docs/architecture/domain-model.md`, `docs/architecture/lifecycles.md`, `docs/architecture/security-boundaries.md`, `docs/api/contracts.md`, and `docs/api/conventions.md`.

**Step 1 checks:** `pnpm typecheck`, `pnpm lint` (including dependency boundaries), `pnpm format:check`, `pnpm test`, and `pnpm build` succeeded. Tests at the end of Step 1: 5 token, 31 player-ui, 19 game-engine, and 28 API.

**Step 2 delivered:** `createGuestSessionService` and `createChallengeAttemptService`, with injected clock, id source, and repositories. The in-memory adapters live in `services/api/src/adapters/memory.ts` and are created per application instance. Registered HTTP routes are guest-session create and read, published-challenge read, and challenge-session start, answer, hint, reveal, and complete. Scoring stays in `@brainarena/game-engine`. Guest merge is implemented in the service and is not exposed over HTTP. `GET /health` remains available and now reports `productRoutesEnabled: true`.

**Step 2 checks:** `pnpm typecheck`, `pnpm lint` (including dependency boundaries), `pnpm format:check`, `pnpm test`, and `pnpm build` succeeded. Tests: 5 token, 31 player-ui, 19 game-engine, and 42 API.

**Step 3 delivered:** Cognito access-token verification in `services/api/src/auth`, registered-player resolution in `player-identity-service`, and HTTP routes for `POST /players`, `GET /players/me`, and `POST /guest-sessions/current/merge`. Challenge sessions can be owned by the verified player or by a guest credential. Admin routes are not registered. No user pool, DynamoDB table, or deployment resource was created.

**Step 3 checks:** `pnpm typecheck`, `pnpm lint` (including dependency boundaries), `pnpm format:check`, `pnpm test`, and `pnpm build` succeeded. Tests: 5 token, 31 player-ui, 19 game-engine, and 53 API.

**Step 4 delivered:** `createPlayerAccountService` for display-name updates, privacy preferences, and deletion request, read, and cancel. The grace duration is `DeletionPolicy`. The default is unset, and a request then returns `policy_unconfigured` without inventing a deadline or erasing the player. Audit records cover the request and the cancellation. Notifications, reports, appeals, leaderboards, and admin routes stay unregistered.

**Step 4 checks:** `pnpm typecheck`, `pnpm lint` (including dependency boundaries), `pnpm format:check`, `pnpm test`, and `pnpm build` succeeded. Tests: 5 token, 31 player-ui, 19 game-engine, and 59 API.

**Step 5 delivered:** DynamoDB adapters behind the existing repository interfaces, an in-process port for tests, and `infrastructure/template.yaml` for one application table. Registration, guest merge, ranked award, and deletion commits are conditional transactions. Guest credentials are stored as a SHA-256 hash. TTL is housekeeping only. The grace duration is still unset, and `deleted` is not stored. The default server remains the in-memory adapter. No table was created and no region was chosen.

**Step 5 checks:** `pnpm typecheck`, `pnpm lint` (including dependency boundaries), `pnpm format:check`, `pnpm test`, and `pnpm build` succeeded. Tests: 5 token, 31 player-ui, 19 game-engine, and 63 API.

**Step 6 delivered:** `GET` and `PATCH /players/me/ai-preferences`, and `GET` and `PATCH /players/me/notification-preferences`. Both updates merge the submitted fields onto the verified player's profile. Quiet hours keep a stored timezone label when the patch omits it. A missing preference object reads back as the registration defaults. The inbox path `/players/me/notifications` stays unregistered. No scheduler, delivery, or AI runtime was added.

**Step 6 checks:** `pnpm typecheck`, `pnpm lint` (including dependency boundaries), `pnpm format:check`, `pnpm test`, and `pnpm build` succeeded. The first test run failed because two preference audits shared one DynamoDB sort suffix. That test now uses a unique suffix. The follow-up suite passed. Tests: 5 token, 31 player-ui, 19 game-engine, and 66 API.

**Step 7 delivered:** `GET /players/me/sessions`, `GET /players/me/sessions/current`, and `POST /players/me/sessions/:sessionId/revoke`. The session id is the verified `origin_jti`. Revocation updates the application record and is enforced on later protected player requests for that id. Cognito refresh-token revocation is not connected. No new table was added.

**Step 7 checks:** `pnpm typecheck`, `pnpm lint` (including dependency boundaries), `pnpm format:check`, `pnpm test`, and `pnpm build` succeeded. Tests: 5 token, 31 player-ui, 19 game-engine, and 70 API.

**Step 8 delivered:** `POST /reports`, `GET /reports`, `GET /reports/:reportId`, `POST /appeals`, `GET /appeals`, and `GET /appeals/:appealId` for the verified player. The established `/reports` and `/appeals` paths are used. A report starts at `submitted`. An appeal can be filed only against that player's report in `actioned` or `dismissed`, with `slaDueAt` set to the server submit time plus 72 hours. `outcome` stays null. The validated appeal `explanation` is stored on `StoredAppeal` and returned to the owning player. Review, action, dismissal, and appeal decisions are not registered. No new table or index was added.

**Step 8 checks:** `pnpm typecheck`, `pnpm lint` (including dependency boundaries), `pnpm format:check`, `pnpm test`, and `pnpm build` succeeded. Tests: 5 token, 31 player-ui, 19 game-engine, and 75 API.

**Step 9 delivered:** `GET /admin/reports`, `GET /admin/reports/:reportId`, `POST /admin/reports/:reportId/review`, `POST /admin/reports/:reportId/act`, `POST /admin/reports/:reportId/dismiss`, `GET /admin/appeals`, `GET /admin/appeals/:appealId`, `POST /admin/appeals/:appealId/review`, and `POST /admin/appeals/:appealId/resolve`. The role comes from the verified Cognito groups through `adminRoleFromVerifiedGroups` and `authorizeAdmin`. Content Manager and Reviewer can read the queues. Operations Manager and Super Admin record report transitions. No role, including Super Admin, can decide an appeal of its own moderation action. `moderatedBy` is stored on the report and omitted from player responses. Player `/reports` and `/appeals` routes are unchanged. No new table or index was added.

**Step 9 correction:** `StoredAppeal.outcome` is typed only as `null`. No approved appeal outcome values, and no administrative decision reason, exist in the domain model or lifecycle. `transitionAppeal` rejects `resolve` with `policy_unconfigured`. The resolve route stays registered, writes nothing, and does not add an audit record. `start_review`, the 72-hour submit SLA, report transitions, and the four-role map are unchanged.

**Step 9 checks:** `pnpm typecheck`, `pnpm lint` (including dependency boundaries), `pnpm format:check`, `pnpm test`, and `pnpm build` succeeded. Tests: 5 token, 31 player-ui, 19 game-engine, and 77 API.

**Admin shell approved.** The Next.js shell in `apps/admin-web` loads `/login`, `/`, `/content`, `/games`, `/achievements`, `/players`, `/moderation`, `/appeals`, `/operations`, `/dlq`, `/audit`, and `/platform`. Appeals and DLQ stay separate routes. The 13 desktop overview labels are navigation groups and in-page sections, not extra routes.

**Responsive behaviour:** Below 768px the shell uses a drawer. From 768px through 1279px it keeps a top bar and opens the same drawer for the routes. At 1280px and above it uses a 240px sidebar and hides the menu button. The drawer starts below the top bar, closes on Escape, on the backdrop, and after navigation, and the pages do not scroll sideways.

**Fixture authentication:** Cognito is not connected. There is no password store and no session. The fixtures `content-manager`, `reviewer`, `operations-manager`, and `super-admin` are development-only labels. A `role` query is rejected through `authorizeAdmin` with `roleSource: "client"`. A known fixture id can be selected only when the environment is not `PROD`, and the resolution identity stays `none`. In `PROD`, every fixture and role query is closed and the selector is hidden. The development preview reads the unchanged map so the screen can show allowed and denied states. That preview is not an authenticated administrator, and the shell performs no privileged action.

**Authorization:** The development preview calls the existing `authorizeAdmin` map through `@brainarena/api/admin-access`. The map is unchanged. Production does not run that preview. Content Manager can draft and cannot approve or publish. Reviewer can approve another author's content and cannot approve their own or publish. Super Admin can draft, approve another author, and publish, and cannot approve their own content. Content Manager and Reviewer can view moderation and cannot record an action. Operations Manager and Super Admin are allowed by the map to record a moderation action, and this shell does not perform it. The operations-manager fixture is the sample appeal's original actor, so the conflict lock is shown and `decide_appeal` is denied. No role can decide its own appeal. DLQ override stays Super Admin only and is not executed. Preview results are labelled as a development map preview. They are not buttons.

**Environment:** `NEXT_PUBLIC_BRAINARENA_ENVIRONMENT` accepts only exact `DEV` or `PROD`. A missing or invalid value renders `UNCONFIGURED`. The badge does not default to `PROD`.

**Checks:** `pnpm typecheck`, `pnpm lint` (including dependency boundaries), `pnpm format:check`, `pnpm test`, and `pnpm build` succeeded. Tests: 5 token, 31 player-ui, 19 game-engine, 77 API, and 14 admin-web. The browser pass at 390px, 834px, and 1280px covered the 12 routes, the drawer, the sidebar, the tablet menu, the environment badge, the fixture states, access denied, the appeals conflict lock, and the five login visual states.

**Limitations:** Appeals, operations, DLQ, audit, and platform remain placeholders. DLQ redrive, the audit hash chain, mastery jobs, leaderboard management, email delivery, and player mutation are not in the shell. The moderation queue is loaded on `/moderation`. Appeal outcomes remain undefined. The login states do not authenticate. Development fixtures are closed when the environment is `PROD` and do not authorize Content Studio, Game Management, Achievements, Players, or Moderation. Live Cognito authorization is not connected. The shell is approved.

**Route list confirmed:** The shell uses the design-inventory table: `/login`, `/`, `/content`, `/games`, `/achievements`, `/players`, `/moderation`, `/appeals`, `/operations`, `/dlq`, `/audit`, and `/platform`. `/appeals` and `/dlq` stay separate modules. The desktop overview artboard's 13 sidebar entries are in-page anchors, not extra routes. Seasons & Rewards is a label for season content on `/games` and the mastery catalogue on `/achievements`. Leaderboards, Notifications, Email Marketing, Analytics, and System Settings are sections of `/platform`. `/login` is a route and is not one of those 13 labels.

## Phase 7 — Admin modules

**Status:** Step 1, Content Studio, includes draft, edit, submit, review, approval, rejection, and publish. It is approved. There is no separate Content Review module. Step 2, Game Management, is approved. Step 3, Achievements, is approved. Step 4, Players, is approved. Step 5, Moderation, is approved. Step 6, Appeals, is approved. Step 7, Operations, is approved. Step 8, DLQ, is approved. Step 9, Audit, is approved. Step 10, Platform, is approved. Phase 7 is approved. Phase 8 Step 1, points ledger and gameplay integrity, is approved. Phase 8 Step 2, mastery and progression, is approved. Phase 8 Step 3, achievement system foundation, is approved. Phase 8 Step 4, season and daily challenge lifecycle foundations, is approved. Phase 8 Step 5, world and country leaderboards, is approved. Phase 8 Step 6, challenge content lifecycle and publishing integrity, is approved. Phase 8 Step 7, gameplay edge cases and end-to-end integrity, is approved.

**Step 1 delivered:** `/content` lists, filters, and opens stored content. Authorized roles create and save drafts, submit them, approve or reject another author's submission, and publish an approved version. Rejection requires a reason and leaves the version submitted. Published version items stay immutable; a later edit opens the next version. The answer key is stored for the catalogue and is omitted from the public challenge. Version reads return it only to the drafting author, a reviewer of another author's version, or a super admin. A rejected submission stays `submitted` and is labelled Rejected from its stored review decision. Writes use the verified admin token and `authorizeAdmin`. A local access token is forwarded only when the environment is exact `DEV`.

**Step 2 delivered:** `/games` lists the five zones, filters the stored challenge catalogue, and opens a challenge without its answer key. Authoring stays on `/content`. The daily schedule reports the 00:00 UTC reset and does not assign a challenge. Seasons stay global and unstored. Ledger lookup reads one award and cannot edit points.

**Step 3 delivered:** `/achievements` reports that no achievement definition is stored. Categories, criteria, versions, publication state, rewards, and award rules are not defined, so create and edit stay unregistered. Player award history reads one player's stored server-issued awards and cannot grant, edit, or delete one. Mastery thresholds stay unset. Content Manager and Reviewer are forbidden from recalculation. Operations Manager and Super Admin receive `policy_unconfigured` because no threshold or job record exists. No job history is stored. No table or key was added.

**Step 4 delivered:** `/players` looks up one stored player by id. A player list remains unavailable. Each profile is its own `PLAYER#<id>` partition, and the table has no shared directory partition, GSI, or scan permission. A future list needs a summary item under one partition, written at registration. The lookup result shows player id, display name, country, age category, and account status. Country, display name, and account status are not filters. The profile shows age category, privacy, AI helper, and notification preferences, and does not show a date of birth. Device sessions, deletion state, server-issued awards, reports, and appeals are read from the existing player records. Challenge history, mastery, and leaderboard rank stay unavailable. No ban, deletion, score, or award action is registered. Players is approved.

**Step 5 delivered:** `/moderation` reads the stored report queue with cursor pagination and opens one report. The page shows the reporter id, target type, reason, explanation, submission time, status, and `moderatedBy`. A reported player id and a challenge or content id are not stored, so the page does not invent them. Status is not a queue filter. An empty queue stays separate from an unavailable or restricted response. Operations Manager and Super Admin can start review, record an action, or dismiss, and only after confirmation. The decision body is empty. The verified administrator is stored as `moderatedBy`. Content Manager and Reviewer can read and cannot record a decision. Appeal review and resolution stay on `/appeals`. Resolve still returns `policy_unconfigured` and writes nothing. No table or key was added. Moderation is approved.

**Step 7 delivered:** `/operations` reads one snapshot for any verified administrator. Queue depth, age, latency, and errors are unconfigured because no queue metric is stored. Job history is the empty mastery job list. Notification delivery and email delivery are not recorded. Execution history states the latest five and 30-day retention and returns no records. API product-route status comes from the health payload and is not shown as AWS health. An unreachable snapshot keeps the queue, job, and execution structure and says unavailable. A forbidden read says access restricted. Forged identity, clock, and metric fields are rejected. An empty action returns not found and writes nothing, including no audit record. No table or key was added. DLQ override is not on this page. Operations is approved.

**Step 8 delivered:** `/dlq` reads one snapshot for any verified administrator. No dead-letter message, replacement, or retry count is stored. The page shows the approved 14-day retention, the depth-3 stop, and the three error categories without counts. Final override stays unavailable. Content Manager, Reviewer, and Operations Manager are forbidden. Super Admin receives `policy_unconfigured`. A client role, job id, status, clock, or reason is rejected. Nothing is written and no audit record is created. The page does not call the action. No table or key was added. DLQ is approved.

**Step 9 delivered:** `/audit` reads one status for any verified administrator. Stored audit items stay `action`, `actorId`, `at`, and `clockSource` under one actor partition. The read does not list those partitions, because a global ledger would scan. No sequence, `previousHash`, or `currentHash` is stored, and the hash chain is not implemented. Integrity is not verified, including when no record is returned. A client actor, action, hash, status, or time is rejected. The mutation route returns not found, appends nothing, and does not rewrite a stored record. The page does not call it. No table or key was added. Audit is approved.

**Step 10 delivered:** `/platform` reads one status for any verified administrator. Leaderboards, email delivery, analytics, budget spend, and privileged settings have no operational source. Drift and spend are not calculated. The permission map is the result of `authorizeAdmin` for the four roles. It does not grant or edit a role. A client role, time, or metric is rejected. The mutation route returns not found and writes no audit record. The page does not call it. No table or key was added. Platform is approved.

**Step 6 delivered:** `/appeals` reads the stored appeal queue with cursor pagination and opens one appeal. The page shows the player, the linked report, the stored explanation, the submission time, and the stored 72-hour deadline. An empty queue stays separate from an unavailable or restricted response. Operations Manager and Super Admin can start review when they did not record the original moderation action. Content Manager and Reviewer can read and cannot start review. No role can decide an appeal of its own moderation action. Resolution stays unavailable: the page does not offer an outcome, does not call resolve, and resolve still returns `policy_unconfigured` without writing an outcome, a resolved time, or an audit record. No table or key was added. Appeals is approved.

**Workspace layout correction:** Every workspace route uses the Overview shell at full viewport width. The sidebar starts at the left edge, and the workspace uses the remaining width. Page headers, module bodies, appeals, and operations use the Overview content inset. Login is unchanged. This correction is approved with Phase 7.

**Correction:** `/api/content`, `/api/games`, `/api/achievements`, `/api/players`, and `/api/moderation` forward `BRAINARENA_ADMIN_ACCESS_TOKEN` only when `NEXT_PUBLIC_BRAINARENA_ENVIRONMENT` is exact `DEV`. `PROD`, a missing value, a blank value, and any other value do not forward it. An incoming Authorization header is left unchanged.

**Plan:** Build each remaining admin module against the three artboards for that module. Tables become cards under 768px. Drawers become full-screen pages on mobile. Mastery recalculation shows preview, progress, pause, cancel, and failure. Moderation and appeals show the action sets from the designs. Audit shows healthy and blocked states. Platform shows the permission matrix and the budget-alert copy.

**Checks:** Route-level tests for role-gated actions. Browser pass across overview, content studio, players, moderation, appeals, operations, DLQ, and audit at desktop width, plus one mobile-width pass of content studio and moderation.

**Exit:** Admin UI matches the inventory. Mutations still call typed interfaces, not a mock that claims a write succeeded against AWS.

## Phase 8 — Backend domain modules and APIs

**Status:** Step 1, points ledger and gameplay integrity, is approved. Step 2, mastery and progression, is approved. Step 3, achievement system foundation, is approved. Step 4, season and daily challenge lifecycle foundations, is approved. Step 5, world and country leaderboards, is approved. Step 6, challenge content lifecycle and publishing integrity, is approved. Step 7, gameplay edge cases and end-to-end integrity, is approved.

**Step 1 delivered:** A ranked solve is scored by scoring-v1 when the attempt is completed. The server stores one ledger award for the player or guest and the challenge version. The returned score is that award. Reveal, replay, practice, and an unsolved attempt do not write a ledger row and score zero. A second completion, a second ranked session, and two concurrent completions leave one award. Guest progress is recorded after that write and does not add the same challenge twice. Merge keeps the award on the guest owner and records that guest session on the player. The same challenge version cannot be awarded again to that player. A player-id lookup does not contain a copied row. Admin ledger lookup stays read-only. No table or key was added. This step is approved.

**Step 2 delivered:** A new ranked award adds one count and its points to that zone on the owner's progression row. The overall profile is the sum of the five zones. Replay, reveal, practice, an unsolved attempt, and a duplicate award do not add a count. Merge adds the guest counts to the player once. `GET /players/me/progress` and the admin player read return those counts. Mastery is `unconfigured` because no threshold or formula is approved. A missing row is not shown as zero. No season points, level, or percentage are stored. No table or index was added. This step is approved.

**Step 3 delivered:** Achievement definitions stay id and title, and none are stored. Categories, criteria, versions, publication, rewards, and award rules stay unconfigured. A stored award is a separate record for one player and one definition, with source `server`. The same definition cannot be stored twice for that player; the first award time is kept. `GET /players/me/achievements` returns only the signed-in player's stored awards and does not add a title. A player or guest request cannot grant an award. Admin award history stays read-only. Guest achievement ids copied at merge are not award records. Completing a challenge does not create an award, because no criteria are approved. Points and progression are unchanged by these reads and rejected grants. No table or index was added. This step is approved.

**Step 4 delivered:** `GET /daily` reports the server UTC day and the next 00:00 UTC reset. It does not assign a challenge. `GET /seasons/current` reports no active season and does not return season points. Season definitions stay separate from guest and player season-point totals. A challenge session keeps the published version it started. A later live version does not change that attempt's answer, ledger version, or progression zone. Client dates, season ids, assignment ids, difficulty, and versions are rejected and write nothing. Admin daily and season actions stay unavailable. The player home does not show a substitute daily case or a season total. No table or index was added. This step is approved.

**Step 5 delivered:** `GET /leaderboards/world` and `GET /leaderboards/countries/:countryCode` require a guest credential or a verified player. A season period returns no rows because no season is active. An all-time period returns no rows because a lifetime ranking is not configured. The response does not include a player id, email, or country inferred from other data. A client score, rank, player id, country, or cursor is rejected and writes nothing. Equal point totals would share a rank; that function is not used to order a live board. A merged guest is not a second ranking identity. Ages 15–17 and an opted-out player stay off a public world board. The existing `BOARD#` / `SCORE#` query is unchanged and is not called. No scan, table, or index was added. The player boards list no players. Admin platform still reports leaderboards unavailable and does not edit scores. This step is approved.

**Step 6 delivered:** Content studio keeps the approved draft, submit, review, reject, and publish workflow. A rejected version stays `submitted` with its review reason. A published version cannot be edited in place. A later draft does not change the live published pointer, an in-progress attempt, or the ledger version. `GET /challenges` lists one page of live published challenges and omits the answer key. The cursor is opaque and stays bound to the requested filter. A direct preview challenge id does not open a ranked attempt. The player zone screens show an empty catalogue because no published challenges are stored for that app. Publishing does not assign the daily case. No table or index was added. This step is approved.

**Step 7 delivered:** The approved attempt, ledger, progression, guest merge, and publication paths stay in place. A draft, a rejected version, and the mango preview id cannot start a ranked attempt. A repeated reveal, a completion after reveal, a completion after guest expiry, and a reused idempotency key with a different body write no award. One ranked award remains one ledger row. A failed award transaction leaves the session uncompleted and does not write progression, the idempotency record, or the award audit. An in-progress attempt keeps the version it started after a newer version is published. Guest progression transfers once, and a later registered award updates only the player. Public attempt responses omit the answer key. Scoring-v1 is unchanged. Mastery stays unconfigured. Opening a session, submitting an answer, and taking a hint now write the attempt and its idempotency record in one conditional transaction. A cancelled transaction leaves both unchanged, and a retry of the same request does not apply the change twice. No table or index was added. This step is approved.

**Plan:** Implement the domain modules from the architecture overview. Handlers validate with `shared-validation`, call services, and return one error envelope. Repositories are the only DynamoDB access, behind an interface so unit tests run without AWS. The game engine owns scoring. Attempt submission accepts events (answer, hint, reveal), never a client score. Guest transfer, ranked award, deletion, publish, mastery start, and DLQ redrive require idempotency keys. Pagination is cursor-based. Logs are structured and omit secrets, tokens, and dates of birth.

A local HTTP server hosts the same services so the apps can integrate without SAM or Docker.

**Checks:** Game-engine tests for the scoring edge cases below. Service tests for RBAC, self-approval, appeal conflict, idempotent transfer, and reveal awarding 0. Repository tests against DynamoDB Local only if Docker is available; otherwise the in-memory repository contract tests are the required gate, and DynamoDB Local is documented as optional.

**Scoring cases the engine must cover:**

- No hints and no misses: 100.
- First miss only: 100.
- One hint and the free first miss: 85.
- Two hints and no misses: 70.
- Two hints and two extra misses: 60. The bonus floor is confirmed. The attempt service covers it through the engine. Leaderboard reads are registered and do not project a season or lifetime ranking.
- A third hint request is rejected.
- Reveal: 0.
- Replay and practice: 0.
- A second ranked award for the same player and challenge is rejected.

**Decisions required first:** Content Manager approval scope stays open, and the encoded rule is author-and-submit only. The bonus floor and the server-issued guest session are confirmed. Email transport can stay behind an interface until Phase 10. Quirk text generation stays unwired. The DynamoDB table design is in place and is not deployed. Cognito resources are still not created. The AWS region is still open.

## Phase 9 — Authentication and data integration

**Status:** Step 1, the Cognito player authentication lifecycle, is approved. Step 2, email delivery, is approved. Step 3, push notification delivery, is approved. Step 4, the push queue and worker, is approved. Step 5, product event integration, is approved. Step 6, authentication and communications integration hardening, is implemented and waiting for review. It is not approved. Phase 10 has not started.

**Step 1 delivered:** `POST /auth/sign-up`, `POST /auth/confirm`, `POST /auth/sign-in`, `POST /auth/forgot-password`, `POST /auth/confirm-forgot-password`, and `POST /auth/sign-out` call a player directory. The Cognito adapter uses the public app client over HTTPS only when region, user pool id, and app client id are configured. Missing configuration fails closed. The in-memory directory is a test double and is not the production store. Sign-in returns a Cognito access token only after email confirmation. Passwords and recovery codes are not stored in plaintext and are not written to logs. Duplicate registration and password reset do not reveal whether an email exists. `POST /players` and `POST /guest-sessions/current/merge` are unchanged. Sign-out revokes the application session for `origin_jti` and reports refresh-token revocation as not connected. Admin authentication is separate and is not connected. No user pool, identity pool, table, or deployment was created. The player screens now collect the existing profile fields and call `POST /players` after sign-in. A held guest credential is then sent to the existing merge route. A first merge that applies no points stays a completed transfer. A later merge that adds nothing is reported as already transferred. This step is approved.

**Step 2 delivered:** Welcome email is the only application template. Cognito still sends verification and password-recovery mail, and this service does not accept or log those codes. A job carries a job id, recipient, template id, template data, creation time, and an idempotency key. `POST /players` enqueues that job only after a new profile is stored, and only when the verified access token includes an email address. A replay or an existing profile does not enqueue another job. The queue is an interface with an in-memory test double and an SQS send adapter. The template does not create a queue, a function, an SMTP account, or a dead-letter queue. The worker validates the job, renders the welcome template, and sends through Nodemailer when SMTP settings are complete. The SQS handler is `services/api/src/handlers/email-worker.ts`, separate from the API server in `main.ts`. Production composition requires DynamoDB mode, a region, a table name, and complete SMTP settings. It builds the document client, the durable ledger, and the Nodemailer transport, then uses the existing queue-event handler. Missing persistence or SMTP returns every message id in `batchItemFailures` and does not use the in-memory ledger. The in-memory ledger stays on the explicit local worker. Before sending, the worker claims `JOB#<idempotency key>` / `STATE` on the existing application table. A second worker that sees a live claim does not send. An expired `sending` claim can be reclaimed. `sent` and `failed` claims cannot. The claim lease is 120 seconds and is not extended during SMTP, so a send that lasts longer than the lease can overlap a second copy. A transient failure releases that claim so a later attempt can send. After SMTP accepts the message, the worker records `sent`. A permanent SMTP failure, an invalid job, and an invalid template are stored as `failed` with the job id, template id, and a failure code, and without the recipient or the message body. That row is written before the worker lets the queue delete the message. If the failure row cannot be written, the message id stays in `batchItemFailures`. SMTP acceptance and the `sent` write are not one transaction. A crash after acceptance and before that write leaves the claim in `sending` until the lease ends, and a later worker can send a second copy. This is not exactly-once delivery. When the queue is created later, it needs a redrive policy to a dead-letter queue, a visibility timeout longer than the claim lease, and a receive limit for messages that stay retryable. Replaying a `sent` or `failed` job does not send again. No admin redrive route is registered. Logs omit the recipient, passwords, tokens, and recovery codes. No message was sent to a real mailbox. This step is approved.

**Step 3 delivered:** Push delivery is a separate dispatcher from welcome email. A job carries a job id, player id, category, template id, template data, creation time, and an idempotency key. Categories stay `security`, `engagement`, `daily_case`, and `promotional`. `POST /players/me/push-devices` and `POST /players/me/push-devices/deactivate` store a device for the verified player. The body uses `pushToken`. A client `playerId` is rejected. The raw token is not a key and is not returned. The device item is `PLAYER#<id>` / `PUSH#<sha256>`, with the channel stored as `deliveryChannel`. A lock at `PUSH#<hash>` / `LOCK` stops another player from claiming that channel. Deactivation writes `inactive`. It does not delete the item. Authentication sessions stay on `DEVICE#<origin_jti>`. Before a send, the dispatcher reads the stored preferences. Security ignores quiet hours and the optional flags. Engagement and the daily case follow the stored flags and, when quiet hours are enabled, `deliversNotification` at the server UTC minute only if the stored label is `UTC`. Any other label returns `policy_unconfigured`. Promotional push does not read `promotionalEmail`. With quiet hours disabled, or outside a UTC quiet window, it returns `policy_unconfigured`. Inside that window it is suppressed. Provider choice is one route: web uses Web Push, an Expo token uses Expo, other Android tokens use FCM, and other iOS tokens use APNs. Missing provider configuration returns `not_configured` and does not mark the job sent. A claim is `JOB#<idempotency key>` / `PUSH` on the existing table, with the same 120-second lease as email and a different sort key. Transient provider errors release the claim. An invalid token deactivates that device. A permanent failure, or a job whose every device is invalid, is stored as `failed`. A later copy of a `sent` or `failed` job does not call the provider. Provider acceptance and the `sent` write are separate, so this is not exactly-once delivery. Player mobile passes an Expo Notifications source for Android and iOS. Player web passes the browser Notification and Web Push source. Permission is requested only after a saved authenticated profile. A denial is remembered and is not requested again. Without an Expo project id, the mobile source asks the device for a token and treats a failure as a missing token. Without `EXPO_PUBLIC_BRAINARENA_PUSH_WEB_PUBLIC_KEY`, the web source is unsupported and does not prompt or subscribe. A missing token or a rejected server registration is a failure, and saving the profile again retries it. Promotional push has no approved consent field, so it stays `policy_unconfigured` except when an enabled UTC quiet window suppresses it. No Expo, FCM, APNs, or Web Push credential is configured, and no notification was sent. A later local browser pass used the player web UI, a loopback API with the in-memory player directory, and mocked Notification and Web Push objects installed before the bundle ran. Sign-up, confirmation, sign-in, profile creation, and both device registrations were real requests to that API. Permission stayed at zero while signed out, after confirmation, and after sign-in while the profile was still missing. `Notification.requestPermission` ran only after `POST /players` returned 201. The mocked subscription then called `POST /players/me/push-devices`. The harness rejected that first registration once, the API returned 409, and the screen showed the retry sentence without the registration success sentence. Saving the profile again stored the device, the API returned 200, and only then did the screen say the device is registered. The permission request was not repeated. No Cognito pool, push service, or notification send was used. Android and iOS were not run on a device. This step is approved.

**Step 4 delivered:** Push jobs use the existing job contract and the existing dispatcher. `PushQueue` validates a job before enqueue. An invalid job is not queued. The same process does not enqueue one idempotency key twice. A restart can enqueue it again, and the delivery ledger then stops a second send after `sent` or `failed`. The in-memory queue is the local and test double. The SQS adapter sends through the existing injected SQS port, with FIFO deduplication set to the idempotency key and message group `push`. Email keeps message group `email`. No queue is created. The Lambda entry is `services/api/src/handlers/push-worker.ts`, separate from `main.ts`. Production composition requires DynamoDB mode, a region, a table name, and at least one provider setting. Any missing piece returns every message id in `batchItemFailures` and does not open the in-memory ledger or a live Expo, FCM, APNs, or Web Push client. A complete provider setting constructs that provider's HTTP client: the Expo Push API, FCM HTTP v1 with a service-account JWT, APNs with an ES256 provider token over HTTP/2, and Web Push with VAPID and aes128gcm encryption. Tests inject the HTTP client, so no provider is contacted. An incomplete setting does not construct a client and is not replaced with a refusing placeholder. The worker calls the existing dispatcher, which applies the approved preference and quiet-hours rules, claims `JOB#<idempotency key>` / `PUSH` for 120 seconds, and routes web to Web Push, an Expo token to Expo, other Android tokens to FCM, and other iOS tokens to APNs. A live claim stays in `batchItemFailures`. An expired claim can be sent once. Transient provider failures release the claim and stay retryable. Permanent failures and invalid tokens are stored as `failed` and are not reported as sent. An invalid token deactivates that device. Promotional push is still not delivered. Security still ignores disabled preferences and quiet hours. Provider acceptance and the `sent` write remain separate, so this is not exactly-once delivery. Logs omit the push token, the message text, and provider secrets. No queue, function, credential, or notification was created. This step is approved.

**Step 5 delivered:** A notification is enqueued only after the business write commits, and only for an event that already exists. `POST /players` enqueues the existing welcome email after a new profile is stored, when the verified token has an email address. The job key is that request's idempotency key. A replay of the same key enqueues again: the queue keeps one job, and a failed enqueue is recovered by the replay. A different key for an existing profile does not enqueue another welcome. A queue rejection does not change the successful profile response. A device session that is stored for the first time commits with a `NOTICE#` intent on the same player partition. The intent key is a hash. It does not store the session id. The summary does not include a location, a token, or the session id. The intent stays `pending` until the push queue accepts the job, including when the queue is absent or rejects the enqueue. The session response still succeeds. A later admission, once a queue is present, enqueues that same key. A failed retry leaves the intent `pending`. After acceptance the intent is `queued`, and another admission does not enqueue it again. There is no sweeper. No new table or index was added. Achievement grants, daily assignment, password change, promotional messages, unpublished challenges, and guest sessions do not enqueue. Welcome remains the only email template. The security push reuses `security_alert`. Disabled engagement and an enabled UTC quiet window still do not block that security push. Promotional push is not inferred from `promotionalEmail`. Cognito still sends verification and password-recovery mail. No queue, credential, or notification was created. This step is approved.

**Step 6 delivered:** The Phase 9 paths were reviewed together. Sign-up, confirmation, sign-in, profile creation, guest merge, and sign-out stay on the existing routes. A missing Cognito configuration still fails closed. Welcome mail is still queued only after a profile commit, and only for a new profile or a replay of that registration key. A missing email queue leaves the profile response successful. A later process with a queue enqueues that same key once. A different key does not. Cognito still sends verification and password-recovery mail. A new device session still commits its `NOTICE#` intent as `pending` when the push queue is absent or rejects the job. A later admission enqueues that same key and then marks it `queued`. Another admission does not enqueue it again. Push registration still requires the verified player's profile, rejects a client player id, and keeps promotional push off `promotionalEmail`. Security still bypasses disabled engagement and quiet hours. Email and push workers still use their separate claims, and acceptance of SMTP or a provider is still separate from the `sent` write. That remains at-least-once delivery. `/operations` and `/audit` stay read-only. They do not read delivery claims, publication intents, queue depth, or send counts, and they do not report those queues as operational. No table, index, sweeper, admin action, or metric was added. No pool, queue, mailbox, provider, or notification was created. This step is waiting for review. It is not approved.

**Plan:** Cognito User Pools for players and admins, with groups for the four admin roles. Player registration stores age category and country, not the raw date of birth. Guest sessions follow the approved approach from Phase 1 review. Apps replace fixture gateways with the local API, then with deployed APIs only after Phase 10 is approved and deployed. Deletion, device revoke, quiet hours, and notification preferences persist. Leaderboard reads come from ledger projections. Admin sign-in is a later step.

**Checks:** Integration tests for sign-in, a guest merge, a ranked attempt, and an admin role denial. Browser pass of player web sign-in against the local API, and admin login against the local API. No test uses production credentials.

**Exit:** A scored attempt in the UI matches the engine result stored by the API. The UI cannot override it.

## Phase 10 — AWS SAM, Amplify hosting, and environment separation

**Plan:** Extend the SAM application beyond the table from Step 5. Add functions, HTTP APIs, user pools, and log groups. The backend stays on SAM and CloudFormation: API Gateway HTTP APIs, Lambda, DynamoDB, and Cognito User Pools. Keep DEV and PROD names separate. IAM stays least privilege per function. Secrets are references, never values. Budget alarms are email-only, matching the design.

Player web and admin web are two Amplify Hosting applications so one can deploy without the other and without the SAM stack. Player web publishes the Expo web export. Admin web publishes the Next.js app. The first public addresses are the HTTPS URLs Amplify generates. Custom domains are a later connection on those same applications, with DNS and HTTPS. Domain names are not chosen here.

Android and iOS use EAS Build and EAS Submit. Phase 10 records the build profiles. A compatible JavaScript change can later ship as an OTA update. A native change requires a new store build. This phase does not submit to Google Play or the App Store.

Do not deploy, and do not create Amplify, EAS, or AWS resources, unless deployment is explicitly approved.

**Decision required first:** AWS region. The table design is already one application table. Deployment itself needs a separate explicit approval. Until that approval, the phase ends at a template that `sam validate` accepts and at the hosting and mobile-build definitions above.

**Checks:** `sam validate`. A checklist diff of DEV versus PROD resource names. Secret scanning on the template. The two Amplify apps and the EAS profiles are named separately from the SAM stack.

## Phase 11 — Testing, security review, and CI/CD

**Plan:** Fill gaps in unit and integration tests. Add GitHub Actions for pull-request checks, DEV deploy from `dev`, and PROD deploy from `main` with a required reviewer. AWS auth for the SAM workflow is the shared IAM deployment user and GitHub repository secrets. Workflows do not contain long-lived keys. Review authorisation on every mutating route. Confirm admin responses still omit private email, date of birth, and tokens.

Backend workflows deploy only the SAM stack. Player web and admin web each have their own Amplify deployment, so a change to one frontend does not deploy the other or the API. A compatible JavaScript change for the mobile app uses an OTA update. A native change starts EAS Build and is not shipped as OTA.

**Checks:** CI green on a pull request. Deploy workflows present and limited to the correct branch and the correct target: SAM, player-web Amplify, or admin-web Amplify. A short security pass over auth, RBAC, idempotency, and PII in logs.

**Exit:** DEV deploy is ready to run when deployment is approved. PROD cannot run without the manual approval step. Frontend deploys stay independent of each other and of the backend.

## Phase 12 — Production readiness

**Plan:** Load owned fonts and images, remove fixture gateways from production builds, set environment badges from config, verify empty/loading/error/success on the main journeys, and write the operator notes for DEV versus PROD. Confirm the grace-period length, season calendar, and missing mastery thresholds are real configuration, not artboard samples.

Operator notes record the Amplify-generated URLs and the later custom-domain connection, including DNS and HTTPS. Android release is Google Play internal testing, then production. iOS release is TestFlight, then App Store production. OTA updates cover compatible JavaScript changes. Native changes wait for a new EAS build and a new store release.

**Checks:** Production build of all three apps. Player web browser pass on the main journey against the approved environment. Admin browser pass for a Content Manager, a Reviewer, an Operations Manager, and a Super Admin. `pnpm test` and `pnpm typecheck` clean. Store listings for internal testing and TestFlight are present before production release is marked done.

**Exit:** The running system matches this roadmap's completed phases. Anything still blocked by an open decision is listed, not marked done.

## Cross-phase rules

- Do not edit or delete files under `design/stitch-export/`.
- Do not commit credentials, sample passwords, or production player data.
- Do not mark a screen complete if its viewport variant or its drawn error state is missing.
- Do not add a database, framework, or cloud service that is not in the approved table without stopping for approval.
- After each phase, summarise files created or changed, checks run, and decisions still open.

## Review gate

Phases 1, 2, 3, 4, and 5 are approved. Phase 6 Steps 1 through 9 are approved. The admin shell is approved. Phase 7 Step 1, Content Studio, includes review and is approved. Phase 7 Step 2, Game Management, is approved. Phase 7 Step 3, Achievements, is approved. Phase 7 is approved. All 12 admin routes are approved. Phase 8 Step 1, points ledger and gameplay integrity, is approved. Phase 8 Step 2, mastery and progression, is approved. Phase 8 Step 3, achievement system foundation, is approved. Phase 8 Step 4, season and daily challenge lifecycle foundations, is approved. Phase 8 Step 5, world and country leaderboards, is approved. Phase 8 Step 6, challenge content lifecycle and publishing integrity, is approved. Phase 8 Step 7, gameplay edge cases and end-to-end integrity, is approved. Phase 9 Step 1, the Cognito player authentication lifecycle, is approved. Phase 9 Step 2, email delivery, is approved. Phase 9 Step 3, push notification delivery, is approved. Phase 9 Step 4, the push queue and worker, is approved. Step 5, product event integration, is approved. Step 6, authentication and communications integration hardening, is implemented and waiting for review. It is not approved. Phase 10 has not started.

1. Bonus formula, including the floor at 60 for a real solve. Confirmed as scoring-v1.
2. Content Manager is author-and-submit only. Still open. The encoded rule follows this safe reading.
3. Guest sessions are server-issued application sessions, not a Cognito Identity Pool. Confirmed as the approach. The DynamoDB table is not created.
4. `packages/player-ui` is accepted.
5. The 12 admin routes are the navigation source. Confirmed from the design inventory. `/appeals` and `/dlq` stay separate. The overview artboard does not add a route.
6. Region, mastery thresholds, and the nudge provider remain open. Puzzle Zone and What If? thresholds are not invented. No zone's artboard mastery numbers are seeded. Email transport is Nodemailer over configurable SMTP. Delivery claims use the existing application table. The queue, its dead-letter queue, and the SMTP account are not created by this repository.
