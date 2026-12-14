# BrainArena 2.0

pnpm workspace for the player apps, admin app, and API. Product screens, authentication, scoring, and AWS resources are not part of the current foundation.

## Requirements

- Node.js 22 or newer. The intended Lambda runtime is Node.js 22. Local checks for this foundation were run on the installed Node.js 24 toolchain, which satisfies `engines.node`.
- pnpm 12.29.0 (`packageManager` in the root `package.json`).

## Commands

```bash
pnpm install
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm build
```

`pnpm lint` also runs `scripts/check-boundaries.mjs`.

Start one app at a time:

```bash
pnpm dev:player-mobile
pnpm dev:player-web
pnpm dev:admin
pnpm --filter @brainarena/api build
pnpm dev:api
```

The API listens on `127.0.0.1:4000` and exposes `GET /health` only. Other paths return 404. Build the API before starting it.

## Toolchain pins

| Tool             | Version | Reason                                                                          |
| ---------------- | ------- | ------------------------------------------------------------------------------- |
| Expo SDK         | 58.1.2  | Current stable SDK                                                              |
| React            | 19.3.0  | Version paired with the Expo SDK 58 template                                    |
| React Native     | 0.88.2  | Version paired with Expo SDK 58.1.2                                             |
| React Native Web | 0.21.4  | Web renderer for `apps/player-web`                                              |
| Next.js          | 16.5.1  | Admin web                                                                       |
| TypeScript       | 6.0.3   | Newest 6.x accepted by `typescript-eslint` (`<6.1`) and the Expo template       |
| ESLint           | 10.16.0 | Current supported release. `@eslint/js` is pinned at 10.0.1, its latest release |
| Zod              | 4.6.7   | Shared validation                                                               |
| Turborepo        | 2.11.14 | Task runner                                                                     |
| pnpm             | 12.29.0 | Workspace package manager, with a hoisted node linker for Expo                  |

TypeScript 7 is current on npm and is not used. `typescript-eslint` 8.75 and the Expo template do not accept it.

## Layout

Shared player UI lives in `packages/player-ui` and is mounted by `apps/player-mobile` and `apps/player-web`. Admin UI stays in `apps/admin-web`. The API in `services/api` does not import either UI. `infrastructure/` is reserved for the Phase 10 SAM template and currently contains no deployable resources. The Stitch export under `design/` is unchanged.
