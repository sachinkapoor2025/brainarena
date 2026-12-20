import { createPublicKey, createVerify } from "node:crypto";
import type { Clock } from "../modules/clock.js";
import { logInfo } from "../logging/log.js";
import { cognitoIssuer, type CognitoAuthConfig } from "./cognito-config.js";
import type { JwksSource, RsaJwk } from "./jwks.js";

export interface VerifiedAccessToken {
  readonly subject: string;
  readonly username: string | null;
  readonly clientId: string;
  readonly issuer: string;
  readonly expiresAt: number;
  readonly email: string | null;
  readonly emailVerified: boolean;
  readonly groups: readonly string[];
  readonly originJti: string | null;
}

export const tokenFailureReasons = [
  "malformed",
  "invalid_signature",
  "expired",
  "wrong_issuer",
  "wrong_client",
  "wrong_token_use",
  "id_token",
  "missing_configuration",
] as const;

export type TokenFailureReason = (typeof tokenFailureReasons)[number];

export type TokenVerification =
  | { readonly ok: true; readonly token: VerifiedAccessToken }
  | { readonly ok: false; readonly reason: TokenFailureReason };

export interface AccessTokenVerifier {
  verify(token: string): Promise<TokenVerification>;
}

const maxTokenLength = 8192;
const subjectPattern = /^[A-Za-z0-9_-]{1,128}$/;
const originJtiPattern = /^[A-Za-z0-9_.:@+-]{1,128}$/;

export function createCognitoAccessTokenVerifier(input: {
  readonly config: CognitoAuthConfig | null;
  readonly jwks: JwksSource;
  readonly clock: Clock;
}): AccessTokenVerifier {
  return {
    async verify(token: string): Promise<TokenVerification> {
      if (input.config === null) {
        return { ok: false, reason: "missing_configuration" };
      }
      return verifyAccessToken(token, input.config, input.jwks, input.clock);
    },
  };
}

export function accessTokenFailureMessage(reason: TokenFailureReason): string {
  switch (reason) {
    case "missing_configuration":
      return "Authentication is not configured.";
    case "expired":
      return "The access token is expired.";
    case "id_token":
    case "wrong_token_use":
      return "An access token is required.";
    case "malformed":
    case "invalid_signature":
    case "wrong_issuer":
    case "wrong_client":
      return "The access token is not valid.";
    default: {
      const unreachable: never = reason;
      return unreachable;
    }
  }
}

async function verifyAccessToken(
  token: string,
  config: CognitoAuthConfig,
  jwks: JwksSource,
  clock: Clock,
): Promise<TokenVerification> {
  if (token.length === 0 || token.length > maxTokenLength) {
    return { ok: false, reason: "malformed" };
  }
  const parts = token.split(".");
  if (parts.length !== 3) {
    return { ok: false, reason: "malformed" };
  }
  const encodedHeader = parts[0];
  const encodedPayload = parts[1];
  const encodedSignature = parts[2];
  if (
    encodedHeader === undefined ||
    encodedPayload === undefined ||
    encodedSignature === undefined
  ) {
    return { ok: false, reason: "malformed" };
  }
  const header = decodeJson(encodedHeader);
  if (!isRecord(header) || header["alg"] !== "RS256" || typeof header["kid"] !== "string") {
    return { ok: false, reason: "malformed" };
  }
  const kid = header["kid"];
  if (kid.length === 0 || kid.length > 128) {
    return { ok: false, reason: "malformed" };
  }
  let key: RsaJwk | null;
  try {
    key = await matchingKey(jwks, kid);
  } catch {
    logInfo("jwks_unavailable", {});
    return { ok: false, reason: "invalid_signature" };
  }
  if (key === null || !signatureMatches(encodedHeader, encodedPayload, encodedSignature, key)) {
    return { ok: false, reason: "invalid_signature" };
  }
  const payload = decodeJson(encodedPayload);
  if (!isRecord(payload)) {
    return { ok: false, reason: "malformed" };
  }
  return claims(payload, config, clock);
}

function claims(
  payload: Readonly<Record<string, unknown>>,
  config: CognitoAuthConfig,
  clock: Clock,
): TokenVerification {
  const now = Math.floor(Date.parse(clock.nowIso()) / 1000);
  if (!Number.isFinite(now)) {
    return { ok: false, reason: "malformed" };
  }
  const issuer = payload["iss"];
  if (issuer !== cognitoIssuer(config)) {
    return { ok: false, reason: "wrong_issuer" };
  }
  const expiresAt = payload["exp"];
  const issuedAt = payload["iat"];
  if (!isUnixTime(expiresAt) || !isUnixTime(issuedAt)) {
    return { ok: false, reason: "malformed" };
  }
  if (issuedAt > now) {
    return { ok: false, reason: "malformed" };
  }
  if (expiresAt <= now) {
    return { ok: false, reason: "expired" };
  }
  const tokenUse = payload["token_use"];
  if (tokenUse === "id") {
    return { ok: false, reason: "id_token" };
  }
  if (tokenUse !== "access") {
    return { ok: false, reason: "wrong_token_use" };
  }
  if (payload["client_id"] !== config.appClientId) {
    return { ok: false, reason: "wrong_client" };
  }
  const subject = payload["sub"];
  if (typeof subject !== "string" || !subjectPattern.test(subject)) {
    return { ok: false, reason: "malformed" };
  }
  const originJti = readOriginJti(payload);
  if (!originJti.ok) {
    return { ok: false, reason: "malformed" };
  }
  return {
    ok: true,
    token: {
      subject,
      username: readUsernameClaim(payload["username"]),
      clientId: config.appClientId,
      issuer: cognitoIssuer(config),
      expiresAt,
      email: readEmailClaim(payload["email"]),
      emailVerified: payload["email_verified"] === true,
      groups: readGroups(payload["cognito:groups"]),
      originJti: originJti.value,
    },
  };
}

function readUsernameClaim(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const username = value.trim();
  if (username.length === 0 || username.length > 128 || hasUnsafeUsernameCharacter(username)) {
    return null;
  }
  return username;
}

function hasUnsafeUsernameCharacter(username: string): boolean {
  for (const character of username) {
    const code = character.charCodeAt(0);
    if (code <= 32 || code === 127) {
      return true;
    }
  }
  return false;
}

function readEmailClaim(value: unknown): string | null {
  if (typeof value !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return null;
  }
  return value;
}

function readOriginJti(
  payload: Readonly<Record<string, unknown>>,
): { readonly ok: true; readonly value: string | null } | { readonly ok: false } {
  if (!Object.hasOwn(payload, "origin_jti")) {
    return { ok: true, value: null };
  }
  const value = payload["origin_jti"];
  if (typeof value !== "string" || !originJtiPattern.test(value)) {
    return { ok: false };
  }
  return { ok: true, value };
}

async function matchingKey(jwks: JwksSource, kid: string): Promise<RsaJwk | null> {
  const found = findKey(await jwks.keys(), kid);
  if (found !== null || jwks.refresh === undefined) {
    return found;
  }
  return findKey(await jwks.refresh(), kid);
}

function findKey(keys: readonly RsaJwk[], kid: string): RsaJwk | null {
  return keys.find((key) => key.kid === kid && key.kty === "RSA") ?? null;
}

function signatureMatches(
  encodedHeader: string,
  encodedPayload: string,
  encodedSignature: string,
  jwk: RsaJwk,
): boolean {
  const signature = decode(encodedSignature);
  if (signature === null) {
    return false;
  }
  try {
    const key = createPublicKey({ key: { kty: "RSA", n: jwk.n, e: jwk.e }, format: "jwk" });
    const verifier = createVerify("RSA-SHA256");
    verifier.update(`${encodedHeader}.${encodedPayload}`);
    verifier.end();
    return verifier.verify(key, signature);
  } catch {
    return false;
  }
}

function isUnixTime(value: unknown): value is number {
  return Number.isInteger(value);
}

function readGroups(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((group): group is string => typeof group === "string").slice(0, 20);
}

function decodeJson(segment: string): unknown {
  const decoded = decode(segment);
  if (decoded === null) {
    return null;
  }
  try {
    return JSON.parse(decoded.toString("utf8")) as unknown;
  } catch {
    return null;
  }
}

function decode(segment: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) {
    return null;
  }
  const decoded = Buffer.from(segment, "base64url");
  if (decoded.length === 0) {
    return null;
  }
  return decoded;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
