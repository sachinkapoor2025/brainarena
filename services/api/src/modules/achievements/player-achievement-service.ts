import type { AchievementAward } from "@brainarena/shared-types";
import { isPersistenceConflict, PersistenceRejectedError } from "../persistence-error.js";
import type { AchievementRepository } from "../repositories.js";
import { serviceError, type ServiceResult } from "../result.js";

export interface PlayerAchievementShelf {
  readonly playerId: string;
  readonly items: readonly AchievementAward[];
  readonly nextCursor: string | null;
  readonly definitionsAvailable: false;
  readonly criteriaAvailable: false;
  readonly reason: string;
}

export const playerAchievementReason =
  "No achievement definition, category, criteria, version, or reward is stored. This list contains only server-issued awards already stored for the signed-in player. It does not grant an award.";

export const achievementGrantReason =
  "No achievement grant is registered. Definitions, criteria, and rewards are not configured.";

const identityFields = [
  "playerId",
  "guestId",
  "role",
  "actorId",
  "subject",
  "sub",
  "groups",
  "id",
] as const;
const clockFields = ["awardedAt", "at", "timestamp", "createdAt"] as const;
const grantFields = [
  "definitionId",
  "title",
  "category",
  "criteria",
  "source",
  "points",
  "score",
  "reward",
] as const;

export function createPlayerAchievementService(deps: {
  readonly achievements: AchievementRepository;
}) {
  return {
    list(
      playerId: string,
      query: Readonly<Record<string, string | undefined>>,
    ): Promise<ServiceResult<PlayerAchievementShelf>> {
      return readShelf(deps, playerId, query);
    },
    rejectGrant(untrusted: unknown): ServiceResult<never> {
      const rejected = rejectGrantBody(untrusted);
      if (rejected !== null) {
        return rejected;
      }
      return serviceError("not_found", achievementGrantReason);
    },
  };
}

export type PlayerAchievementService = ReturnType<typeof createPlayerAchievementService>;

async function readShelf(
  deps: { readonly achievements: AchievementRepository },
  playerId: string,
  query: Readonly<Record<string, string | undefined>>,
): Promise<ServiceResult<PlayerAchievementShelf>> {
  const rejected = rejectShelfQuery(query);
  if (rejected !== null) {
    return rejected;
  }
  const page = readLimit(query.limit);
  if (!page.ok) {
    return page;
  }
  if (query.cursor !== undefined && (query.cursor.length === 0 || query.cursor.length > 1024)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  try {
    const listed = await deps.achievements.findAwards(playerId, {
      limit: page.data,
      cursor: query.cursor ?? null,
    });
    return {
      ok: true,
      data: {
        playerId,
        items: listed.items,
        nextCursor: listed.nextCursor,
        definitionsAvailable: false,
        criteriaAvailable: false,
        reason: playerAchievementReason,
      },
    };
  } catch (error) {
    return persistenceResult(error);
  }
}

function rejectShelfQuery(
  query: Readonly<Record<string, string | undefined>>,
): ServiceResult<never> | null {
  for (const key of Object.keys(query)) {
    if (
      identityFields.includes(key as (typeof identityFields)[number]) ||
      key === "definitionId" ||
      key === "source"
    ) {
      return serviceError("client_identity_rejected", "The server assigns identity.");
    }
    if (clockFields.includes(key as (typeof clockFields)[number])) {
      return serviceError("client_clock_rejected", "The server sets the award time.");
    }
    if (grantFields.includes(key as (typeof grantFields)[number])) {
      return serviceError("validation_error", "The request is not valid.");
    }
    if (key !== "limit" && key !== "cursor") {
      return serviceError("validation_error", "The request is not valid.");
    }
  }
  return null;
}

function rejectGrantBody(untrusted: unknown): ServiceResult<never> | null {
  if (!isRecord(untrusted)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  for (const field of identityFields) {
    if (field in untrusted) {
      return serviceError("client_identity_rejected", "The server assigns identity.");
    }
  }
  for (const field of clockFields) {
    if (field in untrusted) {
      return serviceError("client_clock_rejected", "The server sets the award time.");
    }
  }
  if (
    "source" in untrusted ||
    "points" in untrusted ||
    "score" in untrusted ||
    "reward" in untrusted
  ) {
    return serviceError("validation_error", "The request is not valid.");
  }
  return null;
}

function readLimit(limit: string | undefined): ServiceResult<number | undefined> {
  if (limit === undefined) {
    return { ok: true, data: undefined };
  }
  if (!/^(?:[1-9]|[1-9][0-9]|100)$/.test(limit)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  return { ok: true, data: Number(limit) };
}

function persistenceResult(error: unknown): ServiceResult<never> {
  if (error instanceof PersistenceRejectedError) {
    return serviceError("validation_error", error.message);
  }
  if (isPersistenceConflict(error)) {
    return serviceError("conflict", "The request conflicted with stored data.");
  }
  throw error;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
