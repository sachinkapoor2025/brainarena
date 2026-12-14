import type { AchievementAward, AdminRole, ZoneSlug } from "@brainarena/shared-types";
import { zoneSlugs } from "@brainarena/shared-types";
import { achievementHistorySchema } from "@brainarena/shared-validation";
import { authorizeAdmin } from "../admin-access/permissions.js";
import { isPersistenceConflict, PersistenceRejectedError } from "../persistence-error.js";
import type { AchievementRepository } from "../repositories.js";
import { serviceError, type ServiceResult } from "../result.js";

export interface AchievementActor {
  readonly subject: string;
  readonly role: AdminRole;
}

export interface AchievementManagementDeps {
  readonly achievements: AchievementRepository;
}

export interface DefinitionCatalogue {
  readonly items: readonly [];
  readonly nextCursor: null;
  readonly available: false;
  readonly reason: string;
}

export interface AwardHistory {
  readonly playerId: string;
  readonly items: readonly AchievementAward[];
  readonly nextCursor: string | null;
}

export interface MasteryZone {
  readonly slug: ZoneSlug;
  readonly name: string;
  readonly thresholds: null;
}

export interface MasteryManagement {
  readonly zones: readonly MasteryZone[];
  readonly jobs: readonly [];
  readonly available: false;
  readonly reason: string;
}

const zoneNames: Record<ZoneSlug, string> = {
  mystery: "Mystery",
  funny: "Funny",
  "idea-lab": "Idea Lab",
  puzzle: "Puzzle",
  "what-if": "What If?",
};

export const definitionCatalogueReason =
  "No achievement definition is stored. The stored shape is an id and a title. Categories, criteria, versions, publication state, rewards, and award rules are not defined, so none are created.";

export const masteryRecalculationReason =
  "Mastery thresholds are unset for every zone, and no job record exists. Recalculation is not run, and no mastery value is calculated.";

const identityFields = [
  "role",
  "actorId",
  "subject",
  "sub",
  "groups",
  "authorId",
  "reviewerId",
  "id",
] as const;
const clockFields = ["startsAt", "endsAt", "publishedAt", "resetAt", "at", "awardedAt"] as const;
const masteryFields = [
  "points",
  "score",
  "finalScore",
  "rank",
  "rankedAward",
  "thresholds",
  "mastery",
  "completedCount",
] as const;
const recalculateFields = ["zone", "idempotencyKey"] as const;

export function createAchievementManagementService(deps: AchievementManagementDeps) {
  return {
    definitions(
      actor: AchievementActor,
      query: Readonly<Record<string, string | undefined>>,
    ): ServiceResult<DefinitionCatalogue> {
      void actor;
      const rejected = rejectQuery(query, ["q", "limit", "cursor"]);
      if (rejected !== null) {
        return rejected;
      }
      if (query.cursor !== undefined) {
        return serviceError("validation_error", "The page cursor is not valid.");
      }
      const page = readLimit(query.limit);
      if (!page.ok) {
        return page;
      }
      if (query.q !== undefined) {
        const title = query.q.trim();
        if (title.length < 1 || title.length > 120) {
          return serviceError("validation_error", "The request is not valid.");
        }
      }
      return { ok: true, data: emptyCatalogue() };
    },
    definition(actor: AchievementActor, id: string): ServiceResult<never> {
      void actor;
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) {
        return serviceError("validation_error", "The request is not valid.");
      }
      return serviceError("not_found", "No achievement definition is stored.");
    },
    awards(
      actor: AchievementActor,
      query: Readonly<Record<string, string | undefined>>,
    ): Promise<ServiceResult<AwardHistory>> {
      return readAwards(deps, actor, query);
    },
    mastery(
      actor: AchievementActor,
      query: Readonly<Record<string, string | undefined>>,
    ): ServiceResult<MasteryManagement> {
      void actor;
      const rejected = rejectQuery(query, []);
      if (rejected !== null) {
        return rejected;
      }
      return { ok: true, data: masteryState() };
    },
    recalculate(actor: AchievementActor, untrusted: unknown): ServiceResult<never> {
      const rejected = rejectRecalculate(untrusted);
      if (rejected !== null) {
        return rejected;
      }
      const decision = authorizeAdmin({
        role: actor.role,
        roleSource: "server",
        capability: "recalculate_mastery",
        actorId: actor.subject,
      });
      if (!decision.allowed) {
        return serviceError("forbidden", "This role cannot recalculate mastery.");
      }
      return serviceError("policy_unconfigured", masteryRecalculationReason);
    },
  };
}

export type AchievementManagementService = ReturnType<typeof createAchievementManagementService>;

function emptyCatalogue(): DefinitionCatalogue {
  return {
    items: [],
    nextCursor: null,
    available: false,
    reason: definitionCatalogueReason,
  };
}

function masteryState(): MasteryManagement {
  return {
    zones: zoneSlugs.map((slug) => ({ slug, name: zoneNames[slug], thresholds: null })),
    jobs: [],
    available: false,
    reason: masteryRecalculationReason,
  };
}

async function readAwards(
  deps: AchievementManagementDeps,
  actor: AchievementActor,
  query: Readonly<Record<string, string | undefined>>,
): Promise<ServiceResult<AwardHistory>> {
  void actor;
  const rejected = rejectQuery(query, ["playerId", "limit", "cursor"]);
  if (rejected !== null) {
    return rejected;
  }
  const page = readLimit(query.limit);
  if (!page.ok) {
    return page;
  }
  if (query.cursor !== undefined && (query.cursor.length === 0 || query.cursor.length > 1024)) {
    return serviceError("validation_error", "The page cursor is not valid.");
  }
  const parsed = achievementHistorySchema.safeParse({ playerId: query.playerId });
  if (!parsed.success) {
    return serviceError("validation_error", "The request is not valid.");
  }
  try {
    const listed = await deps.achievements.findAwards(parsed.data.playerId, {
      limit: page.data,
      cursor: query.cursor ?? null,
    });
    return {
      ok: true,
      data: {
        playerId: parsed.data.playerId,
        items: listed.items,
        nextCursor: listed.nextCursor,
      },
    };
  } catch (error) {
    return persistenceResult(error);
  }
}

function rejectRecalculate(untrusted: unknown): ServiceResult<never> | null {
  if (!isRecord(untrusted)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  if ("playerId" in untrusted) {
    return serviceError("client_identity_rejected", "The server assigns identity.");
  }
  for (const field of identityFields) {
    if (field in untrusted) {
      return serviceError("client_identity_rejected", "The server assigns identity.");
    }
  }
  for (const field of clockFields) {
    if (field in untrusted) {
      return serviceError("client_clock_rejected", "The server does not accept that time.");
    }
  }
  for (const field of masteryFields) {
    if (field in untrusted) {
      return serviceError("client_score_rejected", "The server does not accept a mastery value.");
    }
  }
  for (const field of Object.keys(untrusted)) {
    if (!recalculateFields.includes(field as (typeof recalculateFields)[number])) {
      return serviceError("validation_error", "The request is not valid.");
    }
  }
  return null;
}

function rejectQuery(
  query: Readonly<Record<string, string | undefined>>,
  allowed: readonly string[],
): ServiceResult<never> | null {
  for (const key of Object.keys(query)) {
    if (identityFields.includes(key as (typeof identityFields)[number])) {
      return serviceError("client_identity_rejected", "The server assigns identity.");
    }
    if (masteryFields.includes(key as (typeof masteryFields)[number])) {
      return serviceError("client_score_rejected", "The server does not accept a mastery value.");
    }
    if (clockFields.includes(key as (typeof clockFields)[number])) {
      return serviceError("client_clock_rejected", "The server does not accept that time.");
    }
    if (!allowed.includes(key)) {
      return serviceError("validation_error", "The request is not valid.");
    }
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
