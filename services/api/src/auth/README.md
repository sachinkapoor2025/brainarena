# Authentication

Cognito User Pool access tokens are verified in this directory. There is no Identity Pool client, and this repository does not create a user pool.

`createCognitoAccessTokenVerifier` checks the RS256 signature, issuer, expiry, `token_use`, and app client. The player subject is the verified `sub`. ID tokens are rejected. Missing configuration fails closed.

Guest credentials stay on `Authorization: Guest <credential>`. They are not access tokens.

`adminRoleFromVerifiedGroups` can map one verified Cognito group onto the four admin roles. Player routes do not call it, and no admin route is registered. Role decisions that do not need a token live in `modules/admin-access/permissions.ts`. Those functions reject a role that did not come from the server.
