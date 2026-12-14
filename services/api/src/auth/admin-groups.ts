import { adminRoles, type AdminRole } from "@brainarena/shared-types";

/**
 * Maps Cognito groups only when they were read from a verified access token.
 * A client-supplied role or group list is never an admin role.
 * More than one known role is ambiguous and stays unauthorized.
 */
export function adminRoleFromVerifiedGroups(input: {
  readonly groups: readonly string[];
  readonly source: "verified_access_token" | "client";
}): AdminRole | null {
  if (input.source !== "verified_access_token") {
    return null;
  }
  const matches = adminRoles.filter((role) => input.groups.includes(role));
  if (matches.length !== 1) {
    return null;
  }
  return matches[0] ?? null;
}
