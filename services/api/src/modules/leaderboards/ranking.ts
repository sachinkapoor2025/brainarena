import type { RegisteredPlayer } from "@brainarena/shared-types";

export interface BoardVisibility {
  readonly eligible: boolean;
  readonly worldVisible: boolean;
  readonly countryCode: string | null;
  readonly displayName: string;
}

export function boardVisibility(player: RegisteredPlayer): BoardVisibility {
  const eligible = player.emailVerified && player.status === "active";
  return {
    eligible,
    worldVisible: eligible && player.privacy.worldLeaderboardVisibility,
    countryCode:
      eligible && player.privacy.showRegisteredCountry && player.countryCode.trim() !== ""
        ? player.countryCode
        : null,
    displayName: player.displayName,
  };
}

export function mergedRankingIdentity(input: {
  readonly playerId: string;
  readonly guestSessionId: string;
}): { readonly ownerId: string; readonly guestRanked: false } {
  void input.guestSessionId;
  return { ownerId: input.playerId, guestRanked: false };
}

export function ranksForPointTotals(points: readonly number[]): readonly number[] {
  const ranks: number[] = [];
  for (let index = 0; index < points.length; index += 1) {
    const value = points[index];
    const previous = index === 0 ? undefined : points[index - 1];
    const priorRank = ranks[index - 1];
    if (previous !== undefined && previous === value && priorRank !== undefined) {
      ranks.push(priorRank);
    } else {
      ranks.push(index + 1);
    }
  }
  return ranks;
}
