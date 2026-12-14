import type {
  AccountState,
  AchievementAward,
  AdminRole,
  PlayerDeviceSession,
  PlayerReport,
  RegisteredPlayer,
  StoredAppeal,
  ZoneSlug,
} from "@brainarena/shared-types";
import { achievementHistorySchema } from "@brainarena/shared-validation";
import { registeredSessionExpired } from "../identity/session-policy.js";
import type { Clock } from "../clock.js";
import { isPersistenceConflict, PersistenceRejectedError } from "../persistence-error.js";
import { presentProgression } from "../progression/progression.js";
import type {
  AchievementRepository,
  AppealRepository,
  DeletionRepository,
  DeviceSessionRepository,
  PageRequest,
  PlayerRepository,
  ProgressionRepository,
  ReportRepository,
} from "../repositories.js";
import { serviceError, type ServiceResult } from "../result.js";

export interface PlayerAdminActor {
  readonly subject: string;
  readonly role: AdminRole;
}

export interface PlayerAdministrationDeps {
  readonly players: PlayerRepository;
  readonly deletion: DeletionRepository;
  readonly devices: DeviceSessionRepository;
  readonly achievements: AchievementRepository;
  readonly reports: ReportRepository;
  readonly appeals: AppealRepository;
  readonly progression: ProgressionRepository;
  readonly clock: Clock;
}

export interface AdminPlayerProfile {
  readonly playerId: string;
  readonly displayName: string;
  readonly countryCode: string;
  readonly ageCategory: RegisteredPlayer["ageCategory"];
  readonly emailVerified: boolean;
  readonly status: RegisteredPlayer["status"];
  readonly privacy: RegisteredPlayer["privacy"];
  readonly aiHelper: RegisteredPlayer["aiHelper"];
  readonly notifications: RegisteredPlayer["notifications"];
}

export interface AdminDeviceSession {
  readonly id: string;
  readonly playerId: string;
  readonly createdAt: string;
  readonly lastActiveAt: string;
  readonly absoluteExpiresAt: string;
  readonly revokedAt: string | null;
  readonly status: "active" | "expired" | "revoked";
}

export interface PlayerLookupSummary {
  readonly playerId: string;
  readonly displayName: string;
  readonly countryCode: string;
  readonly ageCategory: RegisteredPlayer["ageCategory"];
  readonly status: RegisteredPlayer["status"];
}

export interface PlayerDirectory {
  readonly available: boolean;
  readonly items: readonly PlayerLookupSummary[];
  readonly nextCursor: null;
  readonly reason: string;
}

export interface PlayerActivity {
  readonly challengesAvailable: false;
  readonly masteryAvailable: false;
  readonly mastery: "unconfigured";
  readonly leaderboardAvailable: false;
  readonly progressionAvailable: boolean;
  readonly overall: {
    readonly completedCount: number | null;
    readonly points: number | null;
    readonly mastery: "unconfigured";
  };
  readonly zones: readonly {
    readonly slug: ZoneSlug;
    readonly name: string;
    readonly completedCount: number | null;
    readonly points: number | null;
    readonly thresholds: null;
  }[];
  readonly reason: string;
}

export interface PlayerDetail {
  readonly player: AdminPlayerProfile;
  readonly deletion: AccountState | null;
  readonly devices: {
    readonly items: readonly AdminDeviceSession[];
    readonly nextCursor: string | null;
  };
  readonly awards: {
    readonly items: readonly AchievementAward[];
    readonly nextCursor: string | null;
  };
  readonly reports: { readonly items: readonly PlayerReport[]; readonly nextCursor: string | null };
  readonly appeals: { readonly items: readonly StoredAppeal[]; readonly nextCursor: string | null };
  readonly activity: PlayerActivity;
}

export const playerDirectoryReason =
  "Player listing is unavailable. Each profile is its own partition, PLAYER#<id> / PROFILE, and the table has no shared directory partition or index. A player is opened by id. A future list needs a summary item under one partition, written at registration, before a bounded query can page players. Display name, country, and account status are not filters.";

export const playerActivityReason =
  "No progression record is stored for this player. Ranked-award counts are not shown as zero. Mastery thresholds are unset, so mastery is unconfigured. Challenge history and leaderboard rank are not listed.";

export const playerProgressReason =
  "Ranked-award counts are stored for each zone and as an overall total. Mastery thresholds are unset, so mastery is unconfigured. These counts are not a level or a percentage.";

const identityFields = ["role", "actorId", "subject", "sub", "groups", "id"] as const;
const clockFields = [
  "dateOfBirth",
  "createdAt",
  "graceEndsAt",
  "awardedAt",
  "at",
  "startsAt",
  "endsAt",
] as const;
const scoreFields = [
  "points",
  "score",
  "finalScore",
  "rank",
  "rankedAward",
  "thresholds",
  "mastery",
  "completedCount",
] as const;
const directoryFilters = [
  "country",
  "countryCode",
  "status",
  "q",
  "displayName",
  "limit",
  "cursor",
] as const;

export function createPlayerAdministrationService(deps: PlayerAdministrationDeps) {
  return {
    directory(
      actor: PlayerAdminActor,
      query: Readonly<Record<string, string | undefined>>,
    ): Promise<ServiceResult<PlayerDirectory>> {
      return readDirectory(deps, actor, query);
    },
    player(
      actor: PlayerAdminActor,
      playerId: string,
      query: Readonly<Record<string, string | undefined>>,
    ): Promise<ServiceResult<PlayerDetail>> {
      return readPlayer(deps, actor, playerId, query);
    },
    devices(
      actor: PlayerAdminActor,
      playerId: string,
      query: Readonly<Record<string, string | undefined>>,
    ): Promise<
      ServiceResult<{
        readonly items: readonly AdminDeviceSession[];
        readonly nextCursor: string | null;
      }>
    > {
      return readSection(deps, actor, playerId, "devices", query);
    },
    awards(
      actor: PlayerAdminActor,
      playerId: string,
      query: Readonly<Record<string, string | undefined>>,
    ): Promise<
      ServiceResult<{
        readonly items: readonly AchievementAward[];
        readonly nextCursor: string | null;
      }>
    > {
      return readSection(deps, actor, playerId, "awards", query);
    },
    reports(
      actor: PlayerAdminActor,
      playerId: string,
      query: Readonly<Record<string, string | undefined>>,
    ): Promise<
      ServiceResult<{ readonly items: readonly PlayerReport[]; readonly nextCursor: string | null }>
    > {
      return readSection(deps, actor, playerId, "reports", query);
    },
    appeals(
      actor: PlayerAdminActor,
      playerId: string,
      query: Readonly<Record<string, string | undefined>>,
    ): Promise<
      ServiceResult<{ readonly items: readonly StoredAppeal[]; readonly nextCursor: string | null }>
    > {
      return readSection(deps, actor, playerId, "appeals", query);
    },
  };
}

export type PlayerAdministrationService = ReturnType<typeof createPlayerAdministrationService>;

async function readDirectory(
  deps: PlayerAdministrationDeps,
  actor: PlayerAdminActor,
  query: Readonly<Record<string, string | undefined>>,
): Promise<ServiceResult<PlayerDirectory>> {
  void actor;
  const rejected = rejectQuery(query, ["playerId", ...directoryFilters]);
  if (rejected !== null) {
    return rejected;
  }
  if (directoryFilters.some((field) => query[field] !== undefined)) {
    return serviceError("policy_unconfigured", playerDirectoryReason);
  }
  if (query.playerId === undefined) {
    return { ok: true, data: emptyDirectory() };
  }
  const parsed = achievementHistorySchema.safeParse({ playerId: query.playerId });
  if (!parsed.success) {
    return serviceError("validation_error", "The request is not valid.");
  }
  try {
    const player = await deps.players.findById(parsed.data.playerId);
    if (player === null) {
      return serviceError("not_found", "The player is unknown.");
    }
    return {
      ok: true,
      data: {
        available: true,
        items: [presentLookup(player)],
        nextCursor: null,
        reason: playerDirectoryReason,
      },
    };
  } catch (error) {
    return persistenceResult(error);
  }
}

async function readPlayer(
  deps: PlayerAdministrationDeps,
  actor: PlayerAdminActor,
  playerId: string,
  query: Readonly<Record<string, string | undefined>>,
): Promise<ServiceResult<PlayerDetail>> {
  void actor;
  const rejected = rejectQuery(query, []);
  if (rejected !== null) {
    return rejected;
  }
  if (Object.keys(query).length > 0) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const parsed = achievementHistorySchema.safeParse({ playerId });
  if (!parsed.success) {
    return serviceError("validation_error", "The request is not valid.");
  }
  try {
    const player = await deps.players.findById(parsed.data.playerId);
    if (player === null) {
      return serviceError("not_found", "The player is unknown.");
    }
    const [deletion, devices, awards, reports, appeals] = await Promise.all([
      deps.deletion.findByPlayer(player.playerId),
      deps.devices.listForPlayer(player.playerId),
      deps.achievements.findAwards(player.playerId),
      deps.reports.listForPlayer(player.playerId),
      deps.appeals.listForPlayer(player.playerId),
    ]);
    return {
      ok: true,
      data: {
        player: presentPlayer(player),
        deletion,
        devices: {
          items: devices.items.map((session) => presentDevice(session, deps.clock.nowIso())),
          nextCursor: devices.nextCursor,
        },
        awards,
        reports,
        appeals,
        activity: await activityState(deps, player.playerId),
      },
    };
  } catch (error) {
    return persistenceResult(error);
  }
}

async function readSection<T>(
  deps: PlayerAdministrationDeps,
  actor: PlayerAdminActor,
  playerId: string,
  section: "devices" | "awards" | "reports" | "appeals",
  query: Readonly<Record<string, string | undefined>>,
): Promise<ServiceResult<T>> {
  void actor;
  const rejected = rejectQuery(query, ["limit", "cursor"]);
  if (rejected !== null) {
    return rejected;
  }
  const page = readPage(query);
  if (!page.ok) {
    return page;
  }
  const parsed = achievementHistorySchema.safeParse({ playerId });
  if (!parsed.success) {
    return serviceError("validation_error", "The request is not valid.");
  }
  try {
    const player = await deps.players.findById(parsed.data.playerId);
    if (player === null) {
      return serviceError("not_found", "The player is unknown.");
    }
    if (section === "devices") {
      const listed = await deps.devices.listForPlayer(player.playerId, page.data);
      return {
        ok: true,
        data: {
          items: listed.items.map((session) => presentDevice(session, deps.clock.nowIso())),
          nextCursor: listed.nextCursor,
        },
      } as ServiceResult<T>;
    }
    if (section === "awards") {
      return {
        ok: true,
        data: await deps.achievements.findAwards(player.playerId, page.data),
      } as ServiceResult<T>;
    }
    if (section === "reports") {
      return {
        ok: true,
        data: await deps.reports.listForPlayer(player.playerId, page.data),
      } as ServiceResult<T>;
    }
    return {
      ok: true,
      data: await deps.appeals.listForPlayer(player.playerId, page.data),
    } as ServiceResult<T>;
  } catch (error) {
    return persistenceResult(error);
  }
}

function emptyDirectory(): PlayerDirectory {
  return { available: false, items: [], nextCursor: null, reason: playerDirectoryReason };
}

async function activityState(
  deps: PlayerAdministrationDeps,
  playerId: string,
): Promise<PlayerActivity> {
  const view = presentProgression(playerId, await deps.progression.find(playerId));
  return {
    challengesAvailable: false,
    masteryAvailable: false,
    mastery: "unconfigured",
    leaderboardAvailable: false,
    progressionAvailable: view.recorded,
    overall: view.overall,
    zones: view.zones.map((zone) => ({
      slug: zone.zone,
      name: zone.name,
      completedCount: zone.completedCount,
      points: zone.points,
      thresholds: null,
    })),
    reason: view.recorded ? playerProgressReason : playerActivityReason,
  };
}

function presentLookup(player: RegisteredPlayer): PlayerLookupSummary {
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    countryCode: player.countryCode,
    ageCategory: player.ageCategory,
    status: player.status,
  };
}

function presentPlayer(player: RegisteredPlayer): AdminPlayerProfile {
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    countryCode: player.countryCode,
    ageCategory: player.ageCategory,
    emailVerified: player.emailVerified,
    status: player.status,
    privacy: player.privacy,
    aiHelper: player.aiHelper,
    notifications: player.notifications,
  };
}

function presentDevice(session: PlayerDeviceSession, now: string): AdminDeviceSession {
  return {
    id: session.id,
    playerId: session.playerId,
    createdAt: session.createdAt,
    lastActiveAt: session.lastActiveAt,
    absoluteExpiresAt: session.absoluteExpiresAt,
    revokedAt: session.revokedAt,
    status:
      session.revokedAt !== null
        ? "revoked"
        : registeredSessionExpired(session, now)
          ? "expired"
          : "active",
  };
}

function rejectQuery(
  query: Readonly<Record<string, string | undefined>>,
  allowed: readonly string[],
): ServiceResult<never> | null {
  for (const key of Object.keys(query)) {
    if (
      identityFields.includes(key as (typeof identityFields)[number]) ||
      (key === "playerId" && !allowed.includes("playerId"))
    ) {
      return serviceError("client_identity_rejected", "The server assigns identity.");
    }
    if (scoreFields.includes(key as (typeof scoreFields)[number])) {
      return serviceError("client_score_rejected", "The server scores the attempt.");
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

function readPage(query: Readonly<Record<string, string | undefined>>): ServiceResult<PageRequest> {
  let limit: number | undefined;
  if (query.limit !== undefined) {
    if (!/^(?:[1-9]|[1-9][0-9]|100)$/.test(query.limit)) {
      return serviceError("validation_error", "The request is not valid.");
    }
    limit = Number(query.limit);
  }
  if (query.cursor !== undefined && (query.cursor.length === 0 || query.cursor.length > 1024)) {
    return serviceError("validation_error", "The page cursor is not valid.");
  }
  return { ok: true, data: { limit, cursor: query.cursor ?? null } };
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
