import type { PlayerAuthClient, PlayerAuthResult } from "../../auth/player-auth-client";

export interface PlaySnapshot {
  readonly points: number | null;
  readonly completed: boolean;
  readonly label: "Season points" | "Recorded points";
}

export function guestPlaySnapshot(
  progress: {
    readonly seasonPoints: number;
    readonly completedChallengeIds: readonly string[];
  },
  challengeId: string,
): PlaySnapshot {
  return {
    points: progress.seasonPoints,
    completed: progress.completedChallengeIds.includes(challengeId),
    label: "Season points",
  };
}

export function accountPlaySnapshot(
  progress: {
    readonly recorded: boolean;
    readonly points: number | null;
    readonly completedChallengeIds?: readonly string[];
  },
  challengeId: string,
): PlaySnapshot {
  return {
    points: progress.recorded ? progress.points : null,
    completed: (progress.completedChallengeIds ?? []).includes(challengeId),
    label: "Recorded points",
  };
}

export async function readPlaySnapshot(
  auth: PlayerAuthClient,
  challengeId: string,
): Promise<PlayerAuthResult<PlaySnapshot>> {
  if (auth.accessToken() !== null) {
    const account = await auth.readAccountProgress();
    if (!account.ok) {
      return account;
    }
    return { ok: true, data: accountPlaySnapshot(account.data, challengeId) };
  }
  const guest = await auth.readGuestProgress();
  if (!guest.ok) {
    return guest;
  }
  return { ok: true, data: guestPlaySnapshot(guest.data.progress, challengeId) };
}
