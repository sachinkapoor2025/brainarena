import type { PlayerAuthClient } from "../auth/player-auth-client";

export const guestGreeting = "Welcome, Guest!";

export function playerGreeting(displayName: string | null): string {
  if (displayName === null) {
    return guestGreeting;
  }
  const name = displayName.trim();
  if (name.length === 0) {
    return guestGreeting;
  }
  return `Welcome back, ${name}!`;
}

export async function loadAuthenticatedDisplayName(
  auth: PlayerAuthClient | undefined,
): Promise<string | null> {
  if (auth === undefined || auth.accessToken() === null) {
    return null;
  }
  const profile = await auth.readProfile();
  if (!profile.ok) {
    return null;
  }
  const name = profile.data.displayName.trim();
  return name.length === 0 ? null : name;
}
