export const GUEST_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
export const GUEST_INACTIVITY_MS = 30 * 24 * 60 * 60 * 1000;
export const UNFINISHED_CHALLENGE_MS = 7 * 24 * 60 * 60 * 1000;
export const REGISTERED_INACTIVITY_MS = 30 * 24 * 60 * 60 * 1000;
export const REGISTERED_ABSOLUTE_MS = 90 * 24 * 60 * 60 * 1000;
export const ADMIN_IDLE_MS = 30 * 60 * 1000;

export interface GuestClockSession {
  readonly issuedAt: string;
  readonly lastActivityAt: string;
  readonly tokenExpiresAt: string;
}

export function guestSessionExpired(session: GuestClockSession, now: string): boolean {
  const nowMs = Date.parse(now);
  const activity = Date.parse(session.lastActivityAt);
  const token = Date.parse(session.tokenExpiresAt);
  if ([nowMs, activity, token].some((value) => Number.isNaN(value))) {
    return true;
  }
  return nowMs - activity >= GUEST_INACTIVITY_MS || nowMs >= token;
}

export function unfinishedChallengeExpired(
  session: { readonly phase: string; readonly startedAt?: string },
  now: string,
): boolean {
  if (session.phase === "completed" || session.phase === "revealed") {
    return false;
  }
  if (session.startedAt === undefined) {
    return false;
  }
  const started = Date.parse(session.startedAt);
  const nowMs = Date.parse(now);
  if (Number.isNaN(started) || Number.isNaN(nowMs)) {
    return true;
  }
  return nowMs - started >= UNFINISHED_CHALLENGE_MS;
}

export function renewGuestToken(session: GuestClockSession, now: string): GuestClockSession | null {
  const nowMs = Date.parse(now);
  const activity = Date.parse(session.lastActivityAt);
  if (Number.isNaN(nowMs) || Number.isNaN(activity) || nowMs - activity >= GUEST_INACTIVITY_MS) {
    return null;
  }
  return {
    ...session,
    lastActivityAt: new Date(nowMs).toISOString(),
    tokenExpiresAt: new Date(nowMs + GUEST_TOKEN_TTL_MS).toISOString(),
  };
}

export function registeredSessionExpired(
  session: { readonly createdAt: string; readonly lastActiveAt: string },
  now: string,
): boolean {
  const nowMs = Date.parse(now);
  const created = Date.parse(session.createdAt);
  const activity = Date.parse(session.lastActiveAt);
  if ([nowMs, created, activity].some((value) => Number.isNaN(value))) {
    return true;
  }
  return nowMs - activity >= REGISTERED_INACTIVITY_MS || nowMs - created >= REGISTERED_ABSOLUTE_MS;
}

export function adminSessionIdle(lastActiveAt: string, now: string): boolean {
  const nowMs = Date.parse(now);
  const activity = Date.parse(lastActiveAt);
  if (Number.isNaN(nowMs) || Number.isNaN(activity)) {
    return true;
  }
  return nowMs - activity >= ADMIN_IDLE_MS;
}
