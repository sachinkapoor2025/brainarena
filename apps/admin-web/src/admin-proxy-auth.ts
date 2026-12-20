import { adminAccessCookie, readCookie } from "./admin-cookies.ts";

export function adminProxyAuthorization(input: {
  readonly sessionToken?: string | null;
}): string | null {
  if (input.sessionToken === undefined || input.sessionToken === null) {
    return null;
  }
  const token = input.sessionToken.trim();
  if (token.length === 0) {
    return null;
  }
  return `Bearer ${token}`;
}

export function adminProxyAuthorizationFromRequest(request: Request): string | null {
  return adminProxyAuthorization({
    sessionToken: readCookie(request.headers.get("cookie"), adminAccessCookie),
  });
}
