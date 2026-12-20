import assert from "node:assert/strict";
import test from "node:test";
import { adminRoleFromVerifiedGroups } from "./admin-groups.js";
import {
  accessTokenFailureMessage,
  createCognitoAccessTokenVerifier,
} from "./access-token-verifier.js";
import { authorizeAdmin } from "../modules/admin-access/permissions.js";
import { cognitoIssuer, cognitoJwksUrl, readCognitoConfig } from "./cognito-config.js";
import { createCognitoJwksSource } from "./jwks.js";
import { createTokenFixture } from "./token-fixture.js";

const config = {
  region: "us-east-1",
  userPoolId: "us-east-1_examplepool",
  appClientId: "exampleappclientid",
};

const clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };

test("a signed access token verifies and other tokens are rejected", async () => {
  const fixture = createTokenFixture(config);
  const verifier = createCognitoAccessTokenVerifier({ config, jwks: fixture.jwks, clock });
  const validToken = fixture.sign(fixture.accessClaims());
  const valid = await verifier.verify(validToken);
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.token.subject, "subject-1");
    assert.equal(valid.token.username, null);
    assert.equal(valid.token.clientId, config.appClientId);
    assert.equal(valid.token.issuer, cognitoIssuer(config));
    assert.equal(valid.token.emailVerified, false);
    assert.equal(valid.token.originJti, null);
    assert.equal(JSON.stringify(valid.token).includes(validToken), false);
  }
  const ignoredJti = await verifier.verify(
    fixture.sign(fixture.accessClaims({ jti: "token-jti" })),
  );
  assert.equal(ignoredJti.ok && ignoredJti.token.originJti, null);
  const stable = await verifier.verify(
    fixture.sign(fixture.accessClaims({ jti: "token-jti", origin_jti: "origin-session-1" })),
  );
  assert.equal(stable.ok && stable.token.originJti, "origin-session-1");
  const malformedOrigin = await verifier.verify(
    fixture.sign(fixture.accessClaims({ origin_jti: "not a session" })),
  );
  assert.equal(malformedOrigin.ok, false);
  const verifiedEmail = await verifier.verify(
    fixture.sign(fixture.accessClaims({ email_verified: true })),
  );
  assert.equal(verifiedEmail.ok && verifiedEmail.token.emailVerified, true);
  const signed = fixture.sign(fixture.accessClaims());
  const badSignature = await verifier.verify(tamper(signed));
  assert.equal(badSignature.ok, false);
  if (!badSignature.ok) {
    assert.equal(badSignature.reason, "invalid_signature");
  }
  const expired = await verifier.verify(
    fixture.sign(fixture.accessClaims({ exp: Math.floor(Date.parse(clock.nowIso()) / 1000) })),
  );
  assert.equal(expired.ok, false);
  if (!expired.ok) {
    assert.equal(expired.reason, "expired");
  }
  const issuer = await verifier.verify(
    fixture.sign(
      fixture.accessClaims({
        iss: "https://cognito-idp.eu-west-1.amazonaws.com/eu-west-1_examplepool",
      }),
    ),
  );
  assert.equal(issuer.ok, false);
  if (!issuer.ok) {
    assert.equal(issuer.reason, "wrong_issuer");
  }
  const client = await verifier.verify(
    fixture.sign(fixture.accessClaims({ client_id: "differentclient" })),
  );
  assert.equal(client.ok, false);
  if (!client.ok) {
    assert.equal(client.reason, "wrong_client");
  }
  const refresh = await verifier.verify(
    fixture.sign(fixture.accessClaims({ token_use: "refresh" })),
  );
  assert.equal(refresh.ok, false);
  if (!refresh.ok) {
    assert.equal(refresh.reason, "wrong_token_use");
  }
  const idToken = await verifier.verify(
    fixture.sign(
      fixture.accessClaims({ token_use: "id", aud: config.appClientId, client_id: undefined }),
    ),
  );
  assert.equal(idToken.ok, false);
  if (!idToken.ok) {
    assert.equal(idToken.reason, "id_token");
    assert.equal(accessTokenFailureMessage(idToken.reason), "An access token is required.");
  }
  const malformed = await verifier.verify("not-a-token");
  assert.equal(malformed.ok, false);
  if (!malformed.ok) {
    assert.equal(malformed.reason, "malformed");
  }
  const noneAlg = Buffer.from(JSON.stringify({ alg: "none", kid: "test-key" })).toString(
    "base64url",
  );
  const nonePayload = Buffer.from(JSON.stringify(fixture.accessClaims())).toString("base64url");
  const unsigned = await verifier.verify(`${noneAlg}.${nonePayload}.`);
  assert.equal(unsigned.ok, false);
  if (!unsigned.ok) {
    assert.equal(unsigned.reason, "malformed");
  }
});

test("missing configuration fails closed", async () => {
  assert.equal(readCognitoConfig({}), null);
  assert.equal(readCognitoConfig({ BRAINARENA_COGNITO_REGION: "us-east-1" }), null);
  assert.equal(
    readCognitoConfig({
      BRAINARENA_COGNITO_REGION: "us-east-1",
      BRAINARENA_COGNITO_USER_POOL_ID: "eu-west-1_examplepool",
      BRAINARENA_COGNITO_APP_CLIENT_ID: "exampleappclientid",
    }),
    null,
  );
  const read = readCognitoConfig({
    BRAINARENA_COGNITO_REGION: config.region,
    BRAINARENA_COGNITO_USER_POOL_ID: config.userPoolId,
    BRAINARENA_COGNITO_APP_CLIENT_ID: config.appClientId,
  });
  assert.deepEqual(read, config);
  assert.equal(cognitoJwksUrl(config), `${cognitoIssuer(config)}/.well-known/jwks.json`);
  const fixture = createTokenFixture(config);
  const verifier = createCognitoAccessTokenVerifier({
    config: null,
    jwks: fixture.jwks,
    clock,
  });
  const missing = await verifier.verify(fixture.sign(fixture.accessClaims()));
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.reason, "missing_configuration");
    assert.equal(accessTokenFailureMessage(missing.reason), "Authentication is not configured.");
  }
});

test("the JWKS source uses the configured Cognito URL and does not trust a token issuer", async () => {
  const fixture = createTokenFixture(config);
  let requested = "";
  const source = createCognitoJwksSource(config, async (url) => {
    requested = url;
    return new Response(JSON.stringify({ keys: [fixture.primaryJwk] }), { status: 200 });
  });
  const verifier = createCognitoAccessTokenVerifier({ config, jwks: source, clock });
  const verified = await verifier.verify(fixture.sign(fixture.accessClaims()));
  assert.equal(verified.ok, true);
  assert.equal(requested, cognitoJwksUrl(config));
  const failed = createCognitoAccessTokenVerifier({
    config,
    jwks: createCognitoJwksSource(config, async () => {
      throw new Error("network");
    }),
    clock,
  });
  const unavailable = await failed.verify(fixture.sign(fixture.accessClaims()));
  assert.equal(unavailable.ok, false);
  if (!unavailable.ok) {
    assert.equal(unavailable.reason, "invalid_signature");
  }
});

test("Cognito groups become an admin role only from a verified token", () => {
  assert.equal(adminRoleFromVerifiedGroups({ groups: ["super_admin"], source: "client" }), null);
  assert.equal(
    adminRoleFromVerifiedGroups({ groups: ["players"], source: "verified_access_token" }),
    null,
  );
  assert.equal(
    adminRoleFromVerifiedGroups({
      groups: ["super_admin", "reviewer"],
      source: "verified_access_token",
    }),
    null,
  );
  const role = adminRoleFromVerifiedGroups({
    groups: ["players", "reviewer"],
    source: "verified_access_token",
  });
  assert.equal(role, "reviewer");
  const decision = authorizeAdmin({
    role,
    roleSource: "server",
    capability: "publish",
    actorId: "admin-1",
  });
  assert.equal(decision.allowed, false);
  assert.equal(
    authorizeAdmin({
      role: "super_admin",
      roleSource: "client",
      capability: "publish",
      actorId: "admin-1",
    }).code,
    "client_role_rejected",
  );
});

function tamper(token: string): string {
  const [header, payload, signature] = token.split(".");
  if (header === undefined || payload === undefined || signature === undefined) {
    return `${token}x`;
  }
  const index = Math.min(10, signature.length - 1);
  const current = signature[index] ?? "A";
  const replacement = current === "A" ? "B" : "A";
  return `${header}.${payload}.${signature.slice(0, index)}${replacement}${signature.slice(index + 1)}`;
}
