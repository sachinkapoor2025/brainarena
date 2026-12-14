import { GUEST_INACTIVITY_MS } from "../../modules/identity/session-policy.js";

/**
 * Housekeeping epoch for a guest item. DynamoDB TTL deletion is asynchronous
 * and is not the business expiry decision. Session policy uses the server clock.
 */
export function guestHousekeepingEpoch(lastActivityAt: string): number | null {
  const activity = Date.parse(lastActivityAt);
  if (Number.isNaN(activity)) {
    return null;
  }
  return Math.floor((activity + GUEST_INACTIVITY_MS) / 1000);
}

export function deviceHousekeepingEpoch(absoluteExpiresAt: string): number | null {
  const expires = Date.parse(absoluteExpiresAt);
  if (Number.isNaN(expires)) {
    return null;
  }
  return Math.floor(expires / 1000);
}
