export const leaderboardPreviewKind = "unconfigured" as const;

export const leaderboardScoringReminder =
  "100 max for a valid solve (60 base + 40 bonus). Each hint deducts 15 bonus points, maximum two. The first miss is free. −5 bonus points per extra miss. Reveals, replays, and practice award 0. This reminder does not calculate a result.";

export type LeaderboardScope = "world" | "country";
export type LeaderboardPeriod = "season" | "all-time";

export interface RankRow {
  rank: string;
  name: string;
  detail: string;
  points: string;
  self: boolean;
}

export const registeredRank = {
  country: "India",
  worldRank: "#3,412",
  countryRank: "#212",
  seasonPoints: "12,480",
  allTimePoints: "41,230",
  handle: "Ananya Rao (You)",
} as const;

export const seasonBoardReason =
  "No season is active. Season rankings are not shown, and this board does not list players.";

export const lifetimeBoardReason =
  "A lifetime ranking is not configured. This board does not list players.";

export function leaderboardPath(scope: LeaderboardScope): string {
  return scope === "world" ? "/leaderboards" : "/leaderboards/country";
}

export function selectLeaderboard(input: { scope: LeaderboardScope; period: LeaderboardPeriod }) {
  return {
    kind: leaderboardPreviewKind,
    live: false as const,
    updatesPlayerRank: false as const,
    scope: input.scope,
    period: input.period,
    rows: [] as readonly RankRow[],
    changesRegisteredCountry: false as const,
    reason: input.period === "season" ? seasonBoardReason : lifetimeBoardReason,
    notice:
      "World and country boards are separate from season rankings. No season is active, and a lifetime ranking is not configured.",
  };
}
