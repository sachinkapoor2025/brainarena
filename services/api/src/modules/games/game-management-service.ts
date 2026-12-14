import type {
  AdminRole,
  ContentSummary,
  PublishedChallenge,
  StoredAward,
  ZoneSlug,
} from "@brainarena/shared-types";
import { zoneSlugs } from "@brainarena/shared-types";
import { contentListSchema, ledgerLookupSchema } from "@brainarena/shared-validation";
import type { Clock } from "../clock.js";
import { isPersistenceConflict, PersistenceRejectedError } from "../persistence-error.js";
import type {
  ChallengeCatalogueRepository,
  ContentListFilter,
  ContentRepository,
  LedgerRepository,
  PageRequest,
} from "../repositories.js";
import { serviceError, type ServiceResult } from "../result.js";
import { utcDayFromServer } from "./utc-day.js";

export interface GameActor {
  readonly subject: string;
  readonly role: AdminRole;
}

export interface GameManagementDeps {
  readonly content: ContentRepository;
  readonly catalogue: ChallengeCatalogueRepository;
  readonly ledger: LedgerRepository;
  readonly clock: Clock;
}

export interface GameZone {
  readonly slug: ZoneSlug;
  readonly name: string;
  readonly thresholds: null;
}

export interface GameChallenge extends ContentSummary {
  readonly publishedVersion: number | null;
}

export interface GameChallengeDetail {
  readonly challenge: GameChallenge;
  readonly published: PublishedChallenge | null;
}

export interface DailySchedule {
  readonly scope: "global";
  readonly reset: "00:00:00Z";
  readonly utcDay: string;
  readonly nextResetAt: string;
  readonly challengeId: null;
  readonly assignmentId: null;
  readonly difficulty: null;
  readonly available: false;
  readonly reason: string;
}

export interface SeasonManagement {
  readonly scope: "global";
  readonly seasons: readonly [];
  readonly active: null;
  readonly seasonPoints: null;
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

export const dailyScheduleReason =
  "A daily challenge cannot be assigned. The reset is 00:00 UTC and a previous daily case stays playable in practice for 0 ranking points, but no schedule record, replacement rule, or difficulty field exists. This response does not select a challenge.";

export const seasonManagementReason =
  "Seasons are global and are not the season-point total on a guest or player. Dates, duration, reset rules, historical leaderboards, and reward distribution are not defined, so no season is stored.";

const identityFields = [
  "role",
  "actorId",
  "subject",
  "sub",
  "groups",
  "authorId",
  "reviewerId",
] as const;
const clockFields = [
  "startsAt",
  "endsAt",
  "publishedAt",
  "resetAt",
  "at",
  "awardedAt",
  "date",
] as const;
const scoreFields = ["points", "score", "finalScore", "rank", "rankedAward"] as const;
const attemptedFields = [
  "challengeId",
  "difficulty",
  "seasonId",
  "assignmentId",
  "challengeVersion",
  "version",
  "idempotencyKey",
] as const;

export function createGameManagementService(deps: GameManagementDeps) {
  return {
    zones(actor: GameActor): ServiceResult<readonly GameZone[]> {
      void actor;
      return { ok: true, data: zoneSlugs.map((slug) => zoneOf(slug)) };
    },
    zone(
      actor: GameActor,
      slug: string,
      page: PageRequest,
    ): Promise<
      ServiceResult<{
        readonly zone: GameZone;
        readonly challenges: readonly GameChallenge[];
        readonly nextCursor: string | null;
      }>
    > {
      return readZone(deps, actor, slug, page);
    },
    challenges(
      actor: GameActor,
      query: Readonly<Record<string, string | undefined>>,
      page: PageRequest,
    ): Promise<
      ServiceResult<{
        readonly items: readonly GameChallenge[];
        readonly nextCursor: string | null;
        readonly viewer: GameActor;
      }>
    > {
      return listChallenges(deps, actor, query, page);
    },
    challenge(actor: GameActor, id: string): Promise<ServiceResult<GameChallengeDetail>> {
      return readChallenge(deps, actor, id);
    },
    daily(actor: GameActor): ServiceResult<DailySchedule> {
      void actor;
      return dailyScheduleFromClock(deps.clock);
    },
    dailySchedule(): ServiceResult<DailySchedule> {
      return dailyScheduleFromClock(deps.clock);
    },
    seasons(actor: GameActor): ServiceResult<SeasonManagement> {
      void actor;
      return { ok: true, data: seasonManagement() };
    },
    seasonStatus(): ServiceResult<SeasonManagement> {
      return { ok: true, data: seasonManagement() };
    },
    assignDaily(actor: GameActor, untrusted: unknown): ServiceResult<never> {
      void actor;
      return unavailable(untrusted, dailyScheduleReason);
    },
    createSeason(actor: GameActor, untrusted: unknown): ServiceResult<never> {
      void actor;
      return unavailable(untrusted, seasonManagementReason);
    },
    ledger(
      actor: GameActor,
      query: Readonly<Record<string, string | undefined>>,
    ): Promise<ServiceResult<StoredAward>> {
      return readLedger(deps, actor, query);
    },
  };
}

export type GameManagementService = ReturnType<typeof createGameManagementService>;

function zoneOf(slug: ZoneSlug): GameZone {
  return { slug, name: zoneNames[slug], thresholds: null };
}

function dailyScheduleFromClock(clock: Clock): ServiceResult<DailySchedule> {
  const day = utcDayFromServer(clock.nowIso());
  if (day === null) {
    return serviceError("validation_error", "The server clock is not a UTC instant.");
  }
  return {
    ok: true,
    data: {
      scope: "global",
      reset: "00:00:00Z",
      utcDay: day.utcDay,
      nextResetAt: day.nextResetAt,
      challengeId: null,
      assignmentId: null,
      difficulty: null,
      available: false,
      reason: dailyScheduleReason,
    },
  };
}

function seasonManagement(): SeasonManagement {
  return {
    scope: "global",
    seasons: [],
    active: null,
    seasonPoints: null,
    available: false,
    reason: seasonManagementReason,
  };
}

async function readZone(
  deps: GameManagementDeps,
  actor: GameActor,
  slug: string,
  page: PageRequest,
): Promise<
  ServiceResult<{
    readonly zone: GameZone;
    readonly challenges: readonly GameChallenge[];
    readonly nextCursor: string | null;
  }>
> {
  void actor;
  if (!zoneSlugs.includes(slug as ZoneSlug)) {
    return serviceError("not_found", "The zone is unknown.");
  }
  const zone = slug as ZoneSlug;
  try {
    const listed = await deps.content.list({ zone }, page);
    const challenges = await decorate(deps, listed.items);
    return { ok: true, data: { zone: zoneOf(zone), challenges, nextCursor: listed.nextCursor } };
  } catch (error) {
    return persistenceResult(error);
  }
}

async function listChallenges(
  deps: GameManagementDeps,
  actor: GameActor,
  query: Readonly<Record<string, string | undefined>>,
  page: PageRequest,
): Promise<
  ServiceResult<{
    readonly items: readonly GameChallenge[];
    readonly nextCursor: string | null;
    readonly viewer: GameActor;
  }>
> {
  const parsed = contentListSchema.safeParse(definedQuery(query));
  if (!parsed.success) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const filter: ContentListFilter = {
    status: parsed.data.status,
    zone: parsed.data.zone,
    title: parsed.data.q,
  };
  try {
    const listed = await deps.content.list(filter, page);
    return {
      ok: true,
      data: {
        items: await decorate(deps, listed.items),
        nextCursor: listed.nextCursor,
        viewer: { subject: actor.subject, role: actor.role },
      },
    };
  } catch (error) {
    return persistenceResult(error);
  }
}

async function readChallenge(
  deps: GameManagementDeps,
  actor: GameActor,
  id: string,
): Promise<ServiceResult<GameChallengeDetail>> {
  void actor;
  const record = await deps.content.findLatest(id);
  if (record === null) {
    return serviceError("not_found", "The challenge is unknown.");
  }
  const published = await deps.catalogue.findPublished(id);
  const [challenge] = await decorate(deps, [
    {
      id: record.version.id,
      version: record.version.version,
      zone: record.version.zone,
      title: record.version.title,
      status: record.version.status,
      reviewDecision: record.version.review?.decision ?? null,
      authorId: record.version.authorId,
      updatedAt: record.version.updatedAt,
    },
  ]);
  if (challenge === undefined) {
    return serviceError("not_found", "The challenge is unknown.");
  }
  return { ok: true, data: { challenge, published } };
}

async function readLedger(
  deps: GameManagementDeps,
  actor: GameActor,
  query: Readonly<Record<string, string | undefined>>,
): Promise<ServiceResult<StoredAward>> {
  void actor;
  const rejected = rejectQuery(query);
  if (rejected !== null) {
    return rejected;
  }
  const version = Number(query.version);
  const parsed = ledgerLookupSchema.safeParse({
    playerId: query.playerId,
    challengeId: query.challengeId,
    version,
  });
  if (!parsed.success) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const award = await deps.ledger.findAward(
    parsed.data.playerId,
    parsed.data.challengeId,
    parsed.data.version,
  );
  if (award === null) {
    return serviceError("not_found", "No ledger award is stored for that lookup.");
  }
  return { ok: true, data: award };
}

function unavailable(untrusted: unknown, reason: string): ServiceResult<never> {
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
      return serviceError("client_clock_rejected", "The server does not accept that time.");
    }
  }
  for (const field of scoreFields) {
    if (field in untrusted) {
      return serviceError("client_score_rejected", "The server scores the attempt.");
    }
  }
  for (const field of Object.keys(untrusted)) {
    if (!attemptedFields.includes(field as (typeof attemptedFields)[number])) {
      return serviceError("validation_error", "The request is not valid.");
    }
  }
  return serviceError("policy_unconfigured", reason);
}

async function decorate(
  deps: GameManagementDeps,
  items: readonly ContentSummary[],
): Promise<GameChallenge[]> {
  return Promise.all(
    items.map(async (item) => {
      const published = await deps.catalogue.findPublished(item.id);
      return { ...item, publishedVersion: published?.version ?? null };
    }),
  );
}

function definedQuery(query: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const defined: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) {
      defined[key] = value;
    }
  }
  return defined;
}

function rejectQuery(
  query: Readonly<Record<string, string | undefined>>,
): ServiceResult<never> | null {
  for (const key of Object.keys(query)) {
    if (identityFields.includes(key as (typeof identityFields)[number]) || key === "id") {
      return serviceError("client_identity_rejected", "The server assigns identity.");
    }
    if (scoreFields.includes(key as (typeof scoreFields)[number])) {
      return serviceError("client_score_rejected", "The server scores the attempt.");
    }
    if (clockFields.includes(key as (typeof clockFields)[number])) {
      return serviceError("client_clock_rejected", "The server does not accept that time.");
    }
    if (key !== "playerId" && key !== "challengeId" && key !== "version") {
      return serviceError("validation_error", "The request is not valid.");
    }
  }
  return null;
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
