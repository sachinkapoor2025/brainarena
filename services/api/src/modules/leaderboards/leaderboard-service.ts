import type { LeaderboardPeriod } from "@brainarena/shared-types";
import { leaderboardReadSchema } from "@brainarena/shared-validation";
import { serviceError, type ServiceResult } from "../result.js";

export interface LeaderboardPage {
  readonly scope: "world" | "country";
  readonly countryCode: string | null;
  readonly period: LeaderboardPeriod;
  readonly available: false;
  readonly seasonActive: false;
  readonly items: readonly [];
  readonly nextCursor: null;
  readonly changesRegisteredCountry: false;
  readonly reason: string;
}

export const seasonRankingReason =
  "No season is active. Season rankings are not shown. This read does not list players.";

export const lifetimeRankingReason =
  "A lifetime ranking period is not configured. This read does not list players.";

const identityFields = ["playerId", "guestId", "role", "subject", "sub"] as const;
const scoreFields = ["points", "score", "finalScore", "rank", "rankedAward"] as const;

export function createLeaderboardService() {
  return {
    world(query: Readonly<Record<string, string | undefined>>): ServiceResult<LeaderboardPage> {
      return readBoard("world", null, query);
    },
    country(
      countryCode: string,
      query: Readonly<Record<string, string | undefined>>,
    ): ServiceResult<LeaderboardPage> {
      if (!/^[A-Z]{2}$/.test(countryCode)) {
        return serviceError("validation_error", "The request is not valid.");
      }
      return readBoard("country", countryCode, query);
    },
  };
}

export type LeaderboardService = ReturnType<typeof createLeaderboardService>;

function readBoard(
  scope: "world" | "country",
  countryCode: string | null,
  query: Readonly<Record<string, string | undefined>>,
): ServiceResult<LeaderboardPage> {
  const rejected = rejectQuery(query);
  if (rejected !== null) {
    return rejected;
  }
  const parsed = leaderboardReadSchema.safeParse({ period: query.period });
  if (!parsed.success) {
    return serviceError("validation_error", "The request is not valid.");
  }
  return {
    ok: true,
    data: {
      scope,
      countryCode,
      period: parsed.data.period,
      available: false,
      seasonActive: false,
      items: [],
      nextCursor: null,
      changesRegisteredCountry: false,
      reason: parsed.data.period === "season" ? seasonRankingReason : lifetimeRankingReason,
    },
  };
}

function rejectQuery(
  query: Readonly<Record<string, string | undefined>>,
): ServiceResult<never> | null {
  for (const key of Object.keys(query)) {
    if (identityFields.includes(key as (typeof identityFields)[number])) {
      return serviceError("client_identity_rejected", "The server assigns identity.");
    }
    if (scoreFields.includes(key as (typeof scoreFields)[number])) {
      return serviceError("client_score_rejected", "The server records ranking points.");
    }
    if (key !== "period") {
      return serviceError("validation_error", "The request is not valid.");
    }
  }
  return null;
}
