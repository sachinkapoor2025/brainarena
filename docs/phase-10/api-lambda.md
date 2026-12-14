# Phase 10 Step 2 — API Lambda and API Gateway foundation

The existing API can run as one Lambda behind an API Gateway HTTP API. Local development still starts the Node listener in `services/api/src/main.ts`. No AWS resource was created or changed by this step. Packaging is recorded in [lambda-packaging.md](lambda-packaging.md).

The approved region for both DEV and PROD is `us-east-1`. That decision belongs in the deploy command and this document. Application code reads `BRAINARENA_AWS_REGION` and does not hardcode a region.

## Runtime

The repository uses Node.js 22 (`.nvmrc` and `package.json` engines). The function runtime is `nodejs22.x`. Node.js 24 is not the project runtime, so it is not the Lambda runtime.

`services/api/src/handlers/api.ts` exports `handler`. API Gateway calls `dist/handlers/api.handler`. The handler does not call `listen`.

One warm container builds the application once and reuses it. Initialization requires `BRAINARENA_PERSISTENCE=dynamodb`, a valid `BRAINARENA_AWS_REGION`, and a valid `BRAINARENA_DYNAMODB_TABLE_NAME`. Memory mode, an unknown mode, or a missing table setting returns HTTP 503 `policy_unconfigured` with the message "The API is not configured." The log event is `api_not_configured` and does not include the environment values. There is no in-memory persistence fallback on this path.

`services/api/src/main.ts` still accepts memory mode for local development. Queue wiring is shared through `services/api/src/runtime.ts`. Missing queue settings leave the queues unset. A present but invalid queue URL logs `email_queue_not_configured` or `push_queue_not_configured` and continues. Queue URLs are not set on the function in this step, and the role cannot send to SQS. A later queue URL would fail at send time until a later step grants that specific queue. Existing profile and session routes still succeed when enqueue fails.

Cognito settings stay optional at process start. Auth routes still fail closed with `policy_unconfigured` when the pool is not configured. The Lambda process does not refuse to start only because Cognito is unset.

## Request path

`services/api/src/handlers/api-gateway.ts` accepts API Gateway HTTP API payload format 2.0. It builds the same request shape the local server uses and calls `application.handle`. CORS stays in `applyLoopbackCors`. Loopback origins are allowed. Other origins receive no allow-origin header. API Gateway has no CORS configuration in the template, so no public origin is invented.

The event must have `version` `2.0`, an HTTP method, and `rawPath` starting with `/`. `rawPath` is the route. `pathParameters` does not replace it. `rawQueryString` is the query string. JSON bodies are passed through, including base64 bodies when `isBase64Encoded` is true. An event that does not match this shape returns 400 `validation_error` and is not echoed.

A malformed event returns 400 `validation_error`. An invalid JSON body is still rejected by the application as 400. An unexpected exception from `application.handle` returns 500 with `{"error":"internal_error","message":"An internal server error occurred."}`. The `request_failed` log records only `code` `internal_error`. It does not include the exception, a stack, credentials, tokens, email addresses, or player data. A missing production configuration still returns 503 `policy_unconfigured`.

Routes, authentication, authorization, validation, and error codes are unchanged. Client-supplied player IDs, admin roles, and identity claims are still rejected by the existing application.

## Template

`infrastructure/template.yaml` adds only the API foundation. The table stays on-demand, encrypted, with point-in-time recovery, TTL, and deletion protection when `Stage` is `prod`. Table names stay `brainarena-${Stage}-app`, which is `brainarena-dev-app` or `brainarena-prod-app`. The name is not a parameter. DEV and PROD remain separate stacks.

| Resource | Name | Purpose |
| --- | --- | --- |
| `HttpApi` | API Gateway HTTP API | Stage `$default`, so routes are not prefixed with `/dev` or `/prod`. |
| `ApiFunction` | `brainarena-${Stage}-api` | Node.js 22, x86_64, 256 MB, 10 second timeout. Handler `dist/handlers/api.handler`. |
| `ApiFunctionRole` | `brainarena-${Stage}-api` | Execution role trusted only by `lambda.amazonaws.com`. |

The function events are `ANY /` and `ANY /{proxy+}` with payload format 2.0. There is no JWT authorizer. The application verifies tokens.

Environment variables on the function:

- `BRAINARENA_PERSISTENCE` = `dynamodb`
- `BRAINARENA_AWS_REGION` = the stack region (`AWS::Region`), not a literal region in the template
- `BRAINARENA_DYNAMODB_TABLE_NAME` = the application table
- `BRAINARENA_COGNITO_REGION` = the stack region
- `BRAINARENA_COGNITO_USER_POOL_ID` = this stage's player user pool
- `BRAINARENA_COGNITO_APP_CLIENT_ID` = this stage's public player app client
- `BRAINARENA_EMAIL_QUEUE_URL` = this stage's email queue
- `BRAINARENA_PUSH_QUEUE_URL` = this stage's push queue

Deploy both stages in `us-east-1`. Do not put an account ID or a secret in the parameter files.

## IAM

The execution role is not `AdministratorAccess`. It attaches the existing `AppTablePolicy` and one inline log policy.

Table actions, limited to this stage's application table. The port issues `GetItem`, conditional `PutItem`, base-table `Query`, and `TransactWriteItems` of puts. There is no index.

- `dynamodb:GetItem`
- `dynamodb:PutItem`
- `dynamodb:Query`
- `dynamodb:TransactWriteItems`

There is no `dynamodb:*`, `Scan`, or `DeleteItem`.

Log actions, limited to `/aws/lambda/brainarena-${Stage}-api`. The log group is created by the template, so the role does not create it.

- `logs:CreateLogStream` and `logs:PutLogEvents` on that log group and its streams

The API role may send to the two work queues and has no Cognito IAM permission. Queue, worker, and dead-letter settings are in [communications-infrastructure.md](communications-infrastructure.md). Log retention, alarms, and the dashboard are in [monitoring-and-alerting.md](monitoring-and-alerting.md). The player user pool is in [cognito-user-pool.md](cognito-user-pool.md). No identity pool, Amplify app, domain, or budget is defined.

## Packaging

`CodeUri` remains `services/api/` because that directory holds the Makefile SAM runs. `sam build` writes a self-contained function directory. The commands, layout, and checks are in [lambda-packaging.md](lambda-packaging.md).

## Clients

Player web and player mobile read `EXPO_PUBLIC_BRAINARENA_API_BASE_URL`. Their example files now use that name. Player web also documents `EXPO_PUBLIC_BRAINARENA_PUSH_WEB_PUBLIC_KEY` as a comment. Player mobile documents `EXPO_PUBLIC_BRAINARENA_EAS_PROJECT_ID` as a comment. No values were invented. Admin web already uses `NEXT_PUBLIC_API_BASE_URL`.

## Still open

- The player pool has one public app client. Admin sign-in is not connected.
- Refresh-token revocation is not connected. Sign-out still reports `not_connected`.
- Deletion grace stays unset, so account deletion stays unavailable.
- SMTP and push provider secrets are not in the template. Workers fail closed until they are supplied outside source control.
- Browser CORS for a public origin waits until a hosting origin exists. Loopback CORS is unchanged.
- Log retention is not set.
