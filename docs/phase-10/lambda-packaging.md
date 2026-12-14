# Phase 10 Step 3 — Lambda packaging

The API Lambda artifact is built from the existing pnpm workspace. `sam build` produces a directory that contains the compiled handler and the runtime dependencies it loads. It does not deploy, and it does not contact AWS.

The approved region remains `us-east-1` for DEV and PROD. The artifact does not hardcode that region. DEV and PROD stay separate through the template `Stage` parameter.

## Packaging architecture

`pnpm-workspace.yaml` uses the hoisted linker, so `services/api` does not contain its own `node_modules`. Publishing that directory would resolve packages from the developer machine.

`scripts/package-api.mjs` builds a directory that does not depend on that layout:

1. Remove the previous compile output for the API, game engine, shared types, and shared validation.
2. Compile those packages with the existing `tsc -b` project references (`pnpm --filter @brainarena/api build`).
3. Install production dependencies with `pnpm deploy --prod --ignore-scripts --node-linker=hoisted`. Versions come from the workspace lockfile. Lifecycle scripts are not run.
4. Copy only runtime files into the destination. The pnpm virtual store (`.pnpm`) is not copied. Files are copied, not linked.
5. Remove the deploy scratch directory `infrastructure/.api-deploy`.

The root command is `pnpm package:api`. It writes `infrastructure/build/api`. SAM calls the same script. `services/api/Makefile` target `build-ApiFunction` resolves the script from the Makefile location, because SAM runs make from a scratch copy of `services/api`.

Direct runtime dependencies:

| Package | Role |
| --- | --- |
| `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb` | DynamoDB adapter |
| `@aws-sdk/client-sqs` | Optional queue clients. No queue URL is set on the function. |
| `nodemailer` | Email transport used by the notification modules |
| `@brainarena/game-engine` | Scoring and session rules |
| `@brainarena/shared-types` | Shared runtime values |
| `@brainarena/shared-validation` | Request schemas. It brings `zod`. |

`@brainarena/config` is a development dependency used for TypeScript and ESLint presets. It is not installed into the artifact. Email and push worker entry points, the local `main` listener, tests, declaration files, and source maps are omitted. The handler remains `dist/handlers/api.handler`.

## Commands

From the repository root, after `pnpm install`:

```text
pnpm package:api
sam validate --lint --template-file infrastructure/template.yaml
sam build --template-file infrastructure/template.yaml
node scripts/verify-api-artifact.mjs .aws-sam/build/ApiFunction
```

`sam validate` and `sam build` do not need AWS credentials. `sam build` recompiles and redeploys nothing. Its output is `.aws-sam/build/ApiFunction`, and the built template sets that function's `CodeUri` to `ApiFunction` with the same handler.

## Artifact layout

```text
package.json
dist/handlers/api.js
dist/**/*.js
node_modules/@aws-sdk/
node_modules/@smithy/
node_modules/@brainarena/game-engine/dist/
node_modules/@brainarena/shared-types/dist/
node_modules/@brainarena/shared-validation/dist/
node_modules/nodemailer/
node_modules/zod/
```

`package.json` sets `"type": "module"` and lists concrete dependency versions. It does not contain `workspace:`, `catalog:`, or `file://` paths. Workspace packages inside `node_modules` keep their compiled `dist` and a small manifest. Their devDependencies and build scripts are removed.

The local `sam build` output and `pnpm package:api` output each contained 2164 files and 11,104,669 bytes. Generated directories are gitignored: `infrastructure/build/`, `infrastructure/.api-deploy/`, and `.aws-sam/`.

## Verification

`scripts/verify-api-artifact.mjs` loads `dist/handlers/api.js` from the artifact and imports the runtime packages through a resolver hook. The hook rejects a module URL outside the artifact. A successful run means the handler loaded and those imports did not fall through to the repository `node_modules` or the pnpm store.

The check does not call the handler, so it does not contact DynamoDB, SQS, Cognito, or email providers.

## Known limitations

- A clean checkout needs `pnpm install` before packaging so the lockfile packages are available to `pnpm deploy`.
- `sam build` requires `make` and `pnpm` on the path. The Makefile uses `cmd.exe` on Windows.
- The artifact is the directory SAM would zip. This step does not run `sam package` or `sam deploy`.
- The API artifact omits the email and push worker entry files. Those functions are packaged with `email` and `push` entries. See [communications-infrastructure.md](communications-infrastructure.md).
- Source files keep `sourceMappingURL` comments. The `.map` files are not in the artifact.
- Log retention, Cognito, deletion grace, and public CORS are unchanged from Step 2.
