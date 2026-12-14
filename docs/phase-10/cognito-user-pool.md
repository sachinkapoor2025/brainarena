# Phase 10 Step 4 — Cognito player user pool

The SAM template now defines one player user pool and one public app client for the stack stage. This repository does not deploy the template. No user pool, app client, or user was created in AWS.

DEV and PROD are separate stacks. Both are approved for `us-east-1`, and that region is chosen at deploy time. The template reads `AWS::Region`. Application code does not hardcode it.

## User pool

`PlayerUserPool` is named `brainarena-${Stage}-players`.

- Sign-in is the email address. The username is not case sensitive, matching the API's normalized email.
- Email is auto-verified. Cognito sends the verification message. The API does not send or log that code.
- Self-service sign-up is enabled. `AllowAdminCreateUserOnly` is false.
- Password recovery uses the verified email only. There is no phone recovery.
- The password policy minimum length is 8. It does not require an uppercase letter, a lowercase letter, a number, or a symbol. That matches `authPassword`, which accepts 8 to 128 characters, including a passphrase.
- MFA is off. The existing sign-in route expects an access token, not an MFA challenge.
- No date of birth, age category, or custom attribute is defined. Age category and privacy stay on the player profile.
- No social identity provider and no identity pool.
- No admin group and no admin user. Self-registration cannot grant `cognito:groups`. Admin authentication stays a separate, unconnected path.
- Production stacks set deletion protection to `ACTIVE`. DEV stacks set it to `INACTIVE`.

## App client

`PlayerUserPoolClient` is named `brainarena-${Stage}-player-client`. It belongs to that stack's pool.

- `GenerateSecret` is false. The directory sends `ClientId` and does not send a secret.
- The only explicit auth flow is `ALLOW_USER_PASSWORD_AUTH`, which `InitiateAuth` uses.
- `ALLOW_ADMIN_USER_PASSWORD_AUTH`, custom auth, and OAuth callback flows are not enabled.
- The supported identity provider is `COGNITO` only.
- `PreventUserExistenceErrors` is `ENABLED`.
- Access and ID tokens last 1 hour. The refresh token lifetime is 30 days. The API returns only the access token and `expiresIn`.
- `EnableTokenRevocation` is false.

The access token issuer is `https://cognito-idp.<region>.amazonaws.com/<user pool id>`. The verifier accepts `token_use` `access` when `client_id` equals `BRAINARENA_COGNITO_APP_CLIENT_ID` and the signature matches that pool's JWKS. This client produces those access tokens.

## Stage separation and API configuration

`parameters/dev.json` and `parameters/prod.json` set `Stage` to `dev` or `prod` and name that stage's table. They do not contain a pool id, a client id, a region, or a secret.

Each stack creates its own pool and client. The API Lambda receives:

- `BRAINARENA_COGNITO_REGION` from `AWS::Region`
- `BRAINARENA_COGNITO_USER_POOL_ID` from `PlayerUserPool`
- `BRAINARENA_COGNITO_APP_CLIENT_ID` from `PlayerUserPoolClient`

Those three values are what `readCognitoConfig` requires. If any is missing or invalid, authentication routes return `503` `policy_unconfigured` and token verification fails closed. The local `.env.example` still uses placeholders. It does not name a real pool.

Player and admin frontends do not receive the pool id or client id. They call the API. The execution role is unchanged: it has no Cognito IAM action and no `AdministratorAccess`. Sign-up, confirmation, sign-in, recovery, and global sign-out use the public client over HTTPS.

## Refresh revocation

`POST /auth/sign-out` still calls Cognito `GlobalSignOut` with the access token and revokes the application session for `origin_jti`. The refresh-session port stays disconnected. Revoking one device session does not call Cognito to revoke that refresh token. `EnableTokenRevocation` stays false until that path exists end to end. The app client allows only `ALLOW_USER_PASSWORD_AUTH`, so this client cannot redeem a refresh token. Sign-out still reports `refreshRevocation: "not_connected"`. Production stack deletion retains the pool.

## Deploy prerequisites

A later approved deploy in `us-east-1` creates one stack for DEV and another for PROD. It must not reuse one pool for both stages. Cognito's default email sender has a low daily limit. A custom email domain is not configured. No users should be created until that deploy is approved.
