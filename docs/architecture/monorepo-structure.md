# Monorepo Structure

This is the Phase 2 target. Phase 1 does not create it. The tree follows the approved layout, plus one package that exists so the two player apps can share React Native screens.

## Target tree

```text
brainarena/
  apps/
    player-mobile/          Expo app for iOS and Android
    player-web/             React Native Web entry for the browser
    admin-web/              Next.js admin console
  services/
    api/                    Lambda handlers and domain modules
  packages/
    shared-types/           API and domain types used by apps and the API
    shared-validation/      Input schemas shared by clients and handlers
    game-engine/            Pure scoring and attempt rules
    ui-tokens/              Colour, type, space, radius, motion, elevation
    player-ui/              React Native screens and components
    config/                 Shared TypeScript, ESLint, and Prettier presets
  infrastructure/           SAM template and per-environment parameter files
  design/                   Stitch export, preserved unchanged
  docs/
    architecture/
    implementation/
```

`packages/player-ui` is the only addition to the approved list. Player mobile and player web both render React Native. Admin web renders DOM. A shared React component package cannot serve both. Putting player screens in `packages/player-ui` keeps `apps/player-mobile` and `apps/player-web` as thin entrypoints instead of two copies of every screen. Admin components live in `apps/admin-web` because only one app consumes them.

If that package is rejected during review, the fallback is to keep screens in `apps/player-mobile` and point `apps/player-web` at the same Expo project. The two app directories still exist either way.

## Workspace and tooling

Phase 2 adds, and does not deploy:

- `pnpm-workspace.yaml` covering `apps/*`, `services/*`, and `packages/*`.
- Root `package.json` with `packageManager` pinned, and `"private": true`.
- `turbo.json` with pipelines for `lint`, `typecheck`, `test`, and `build`.
- TypeScript strict mode in every package, via `packages/config`.
- Node.js 22 for local tooling and as the intended Lambda runtime, reconfirmed against AWS Lambda's supported runtimes when the SAM template is written.
- Zod in `packages/shared-validation`. Handlers and clients import the same schemas. This is a library choice, not a framework change.
- ESLint and Prettier presets in `packages/config`. No unused frameworks.

`design/` is not a workspace package. Turborepo does not build it.

## Dependency direction

```text
apps/player-mobile  -->  packages/player-ui, ui-tokens, shared-types, shared-validation
apps/player-web     -->  packages/player-ui, ui-tokens, shared-types, shared-validation
apps/admin-web      -->  packages/ui-tokens, shared-types, shared-validation
services/api        -->  packages/shared-types, shared-validation, game-engine, config
packages/player-ui  -->  packages/ui-tokens, shared-types
packages/game-engine -->  no React, no AWS SDK, no I/O
packages/ui-tokens  -->  no React, no NativeWind, no Tailwind
```

Apps do not import `services/api` source. They call the HTTP API. The game engine is imported by the API and by tests. Player UI may import the engine only to preview a breakdown that the server has already authorised; the preview is never submitted back as a score.

`infrastructure/` may reference built handler paths. It does not become a TypeScript dependency of the apps.

## App responsibilities

### `apps/player-mobile`

Expo app. Targets iOS and Android. Navigation is a native stack plus a bottom tab bar on Home, Explore, Ranks, and Profile. Tablet window sizes use the 768px rail layouts from `packages/player-ui`. Fonts and Quirk images are bundled. No Tailwind CDN.

### `apps/player-web`

React Native Web host for the same `packages/player-ui` screens. Logged-out routes use the responsive-web designs (top browser header). Logged-in routes select the 390px, 768/834px, or 1280px layout from viewport width. This app does not reimplement screens in DOM React.

### `apps/admin-web`

Next.js App Router application. Desktop, tablet, and mobile admin artboards are responsive layouts of the same routes. Role gates in the UI match the API. A forbidden API response renders the access-denied state from the admin login designs. Tailwind, configured from `packages/ui-tokens`, is appropriate here because the source artboards are Tailwind and this app is DOM. Player apps do not take a Tailwind dependency unless NativeWind is approved later. The default player styling plan is typed token objects and React Native styles, so the token package stays framework-free.

### `services/api`

```text
services/api/src/
  handlers/          HTTP handlers, plus the separate SQS email worker entry
  modules/           identity, players, catalogue, attempts, leaderboards,
                     achievements, notifications, content, moderation,
                     jobs, audit, admin-access
  http/              response envelope, errors, pagination, idempotency
  auth/              Cognito JWT verification and role checks
  logging/           structured logs, no secrets or raw dates of birth
```

Each module has a service, a repository, and domain types. Repositories are the only DynamoDB access. A local Node server in this package mounts the same services for development without Docker.

### Shared packages

| Package | Owns | Must not own |
| --- | --- | --- |
| `shared-types` | Request and response types, role enum, ledger and attempt types | Runtime validation, React, AWS clients |
| `shared-validation` | Zod schemas and inferred types re-exported next to `shared-types` | Database access |
| `game-engine` | Scoring function, hint and miss limits, reveal and replay outcomes, edge-case tests | Clocks, network, persistence |
| `ui-tokens` | The design-system values as typed constants, plus the game-key shadow `#C2410C` | Components |
| `player-ui` | Shells, the 11 component concepts, and player screens | Next.js, admin layouts, API handlers |
| `config` | `tsconfig` bases, ESLint, Prettier | Product code |

## Infrastructure layout

```text
infrastructure/
  template.yaml
  parameters/
    dev.json
    prod.json
  statemachines/     only if a later phase needs Step Functions; not assumed now
```

DEV and PROD parameter files differ in table names, user-pool names, stage names, and budget alarms. They do not contain secrets. Secrets are references to the account's secret store. Phase 10 writes this layout. Phase 10 does not deploy it unless deployment is explicitly approved.

## CI layout

```text
.github/workflows/
  ci.yml             format, lint, typecheck, test, and build on pull requests and on dev and main
  deploy.yml         DEV after CI on dev; PROD after CI on main, held for production approval
```

Workflows are Phase 11 work. They are described here so the repo root stays predictable. Backend workflows deploy the SAM stack only. Player web and admin web deploy as separate Amplify Hosting applications. Android and iOS use EAS Build and EAS Submit. Those hosting and store tasks are Phase 10 through Phase 12. This document does not create the applications or connect an account.

## Design directory

```text
design/stitch-export/brainarena-uiux-export.zip
design/stitch-export/source/stitch_brainarena_score_and_share_fixes/
  brainarena_2.0_color_burst_universe.md
  <screen-or-component>/code.html
```

Owned image extracts, when Phase 3 creates them, go in `design/assets/` or `packages/player-ui/assets/`. They are copies. The HTML files and the zip stay byte-for-byte intact.

## Naming

- Package names use the scope `@brainarena/*`, for example `@brainarena/game-engine`.
- Route names and folder names use the words already used in the designs: `mystery`, `funny`, `idea-lab`, `puzzle`, `what-if`.
- Roles in code use `super_admin`, `content_manager`, `reviewer`, `operations_manager`.
- Ledger amounts are integers. There is no floating-point score.
