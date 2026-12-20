import { timingSafeEqual } from "node:crypto";
import { adminCsrfCookie, readCookie } from "./admin-cookies.ts";
import { readTrustedAdminOrigin } from "./admin-origin.ts";

export const adminCsrfHeader = "x-brainarena-csrf";

export function createCsrfToken(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

export function csrfRejected(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return false;
  }
  return !mutationCsrfValid(request);
}

export function mutationCsrfValid(
  request: Request,
  trustedOrigin: string | null = readTrustedAdminOrigin(),
): boolean {
  if (!originAllowed(request, trustedOrigin)) {
    return false;
  }
  const cookieHeader = request.headers.get("cookie");
  const cookieToken = readCookie(cookieHeader, adminCsrfCookie);
  const headerToken = request.headers.get(adminCsrfHeader);
  return cookieToken !== null && headerToken !== null && tokensEqual(cookieToken, headerToken);
}

export function originAllowed(
  request: Request,
  trustedOrigin: string | null = readTrustedAdminOrigin(),
): boolean {
  if (trustedOrigin === null) {
    return false;
  }
  const origin = request.headers.get("origin");
  if (origin === null) {
    return false;
  }
  const trimmed = origin.trim();
  if (trimmed.length === 0 || trimmed.toLowerCase() === "null") {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.origin === "null") {
      return false;
    }
    return parsed.origin === trustedOrigin;
  } catch {
    return false;
  }
}

function tokensEqual(left: string, right: string): boolean {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  if (leftBytes.length !== rightBytes.length) {
    return false;
  }
  return timingSafeEqual(leftBytes, rightBytes);
}
