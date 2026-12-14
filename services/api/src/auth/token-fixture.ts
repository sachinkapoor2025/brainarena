import { createSign, generateKeyPairSync, type KeyObject } from "node:crypto";
import type { CognitoAuthConfig } from "./cognito-config.js";
import { cognitoIssuer } from "./cognito-config.js";
import type { JwksSource, RsaJwk } from "./jwks.js";

/**
 * Local signing keys for tests. The server never imports this module.
 */
export function createTokenFixture(config: CognitoAuthConfig) {
  const primary = keyPair("test-key");
  const other = keyPair("other-key");
  const jwks: JwksSource = {
    async keys() {
      return [primary.jwk];
    },
  };
  return {
    jwks,
    primaryJwk: primary.jwk,
    sign(claims: Readonly<Record<string, unknown>>, kid = "test-key"): string {
      const signing = kid === primary.jwk.kid ? primary.privateKey : other.privateKey;
      return signJwt(signing, { alg: "RS256", kid }, claims);
    },
    accessClaims(overrides: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
      const issuedAt = Math.floor(Date.parse("2026-06-01T00:00:00.000Z") / 1000);
      return {
        iss: cognitoIssuer(config),
        token_use: "access",
        client_id: config.appClientId,
        sub: "subject-1",
        iat: issuedAt,
        exp: issuedAt + 3600,
        ...overrides,
      };
    },
  };
}

function keyPair(kid: string): { jwk: RsaJwk; privateKey: KeyObject } {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const exported = publicKey.export({ format: "jwk" });
  if (typeof exported.n !== "string" || typeof exported.e !== "string") {
    throw new Error("The test key did not export RSA components.");
  }
  return {
    privateKey,
    jwk: { kid, kty: "RSA", n: exported.n, e: exported.e, alg: "RS256", use: "sig" },
  };
}

function signJwt(
  privateKey: KeyObject,
  header: Readonly<Record<string, unknown>>,
  payload: Readonly<Record<string, unknown>>,
): string {
  const encodedHeader = Buffer.from(JSON.stringify(header)).toString("base64url");
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createSign("RSA-SHA256")
    .update(`${encodedHeader}.${encodedPayload}`)
    .sign(privateKey)
    .toString("base64url");
  return `${encodedHeader}.${encodedPayload}.${signature}`;
}
