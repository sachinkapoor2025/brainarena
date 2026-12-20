import { adminRoles, type AdminRole } from "@brainarena/shared-types";

const maxTokenLength = 8192;

export interface AccessTokenClaims {
  readonly exp: number | null;
  readonly groups: readonly string[];
}

export function readAccessTokenClaims(token: string): AccessTokenClaims | null {
  if (token.length === 0 || token.length > maxTokenLength) {
    return null;
  }
  const parts = token.split(".");
  if (parts.length !== 3 || parts[1] === undefined || parts[1].length === 0) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as unknown;
    if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
      return null;
    }
    const record = payload as Record<string, unknown>;
    return {
      exp: typeof record.exp === "number" && Number.isFinite(record.exp) ? record.exp : null,
      groups: readGroups(record["cognito:groups"]),
    };
  } catch {
    return null;
  }
}

export function adminRoleFromGroups(groups: readonly string[]): AdminRole | null {
  const matches = adminRoles.filter((role) => groups.includes(role));
  if (matches.length !== 1) {
    return null;
  }
  return matches[0] ?? null;
}

export function sessionMaxAge(input: {
  readonly expiresIn: number;
  readonly exp: number | null;
  readonly nowSeconds: number;
}): number | null {
  if (!Number.isInteger(input.expiresIn) || input.expiresIn <= 0) {
    return null;
  }
  if (input.exp === null) {
    return input.expiresIn;
  }
  const remaining = Math.floor(input.exp - input.nowSeconds);
  if (remaining <= 0) {
    return null;
  }
  return Math.min(input.expiresIn, remaining);
}

function readGroups(value: unknown): readonly string[] {
  if (typeof value === "string" && value.length > 0) {
    return [value];
  }
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}
