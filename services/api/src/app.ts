import type { IncomingMessage, ServerResponse } from "node:http";
import type {
  AdminRole,
  ApiErrorCode,
  ApiFailure,
  PlayerProfileResponse,
} from "@brainarena/shared-types";
import {
  answerSubmissionSchema,
  challengeSessionCreateSchema,
  aiHelperUpdateSchema,
  deletionCancelSchema,
  deletionRequestSchema,
  guestSessionCreateSchema,
  idempotencySchema,
  notificationUpdateSchema,
  privacyUpdateSchema,
  profileUpdateSchema,
  registrationBoundarySchema,
} from "@brainarena/shared-validation";
import {
  accessTokenFailureMessage,
  createCognitoAccessTokenVerifier,
  type AccessTokenVerifier,
  type VerifiedAccessToken,
} from "./auth/access-token-verifier.js";
import { disconnectedCognitoRefreshSessionPort } from "./auth/cognito-refresh-revocation.js";
import { readCognitoConfig } from "./auth/cognito-config.js";
import { createCognitoUserPoolDirectory, type PlayerDirectory } from "./auth/player-directory.js";
import { createCognitoJwksSource } from "./auth/jwks.js";
import { createMemoryAdapters } from "./adapters/memory.js";
import { healthPayload } from "./handlers/health.js";
import { createPlayerAchievementService } from "./modules/achievements/player-achievement-service.js";
import { presentProgression } from "./modules/progression/progression.js";
import type { AchievementRepository, ProgressionRepository } from "./modules/repositories.js";
import {
  guestCredentialHeader,
  headerValue,
  isRecord,
  presentedCredential,
  readJson,
} from "./http/body.js";
import { statusForError } from "./http/errors.js";
import { writeJson } from "./http/json.js";
import {
  createChallengeAttemptService,
  type AttemptActor,
} from "./modules/attempts/challenge-attempt-service.js";
import type { Clock, IdSource } from "./modules/clock.js";
import { randomIds, systemClock } from "./modules/clock.js";
import { createGuestSessionService } from "./modules/identity/guest-session-service.js";
import { createPlayerAuthService } from "./modules/identity/player-auth-service.js";
import {
  createPlayerIdentityService,
  type PlayerIdentityService,
  type VerifiedPlayerIdentity,
} from "./modules/identity/player-identity-service.js";
import {
  createDeviceSessionService,
  type DeviceSessionService,
} from "./modules/players/device-session-service.js";
import { readDeletionPolicy, type DeletionPolicy } from "./modules/players/deletion-policy.js";
import {
  accountFieldRejection,
  createPlayerAccountService,
  preferenceScheduleRejection,
  type PlayerAccountService,
} from "./modules/players/player-account-service.js";
import type { AppRepositories } from "./modules/repositories.js";
import { createContentStudioService } from "./modules/content/content-studio-service.js";
import { createS3MediaStore } from "./modules/media/s3-media-store.js";
import { createAchievementManagementService } from "./modules/achievements/achievement-management-service.js";
import { createAuditReadService } from "./modules/audit/audit-read-service.js";
import { createPlatformService } from "./modules/platform/platform-service.js";
import { createDlqService } from "./modules/operations/dlq-service.js";
import { createOperationsService } from "./modules/operations/operations-service.js";
import { createPlayerAdministrationService } from "./modules/players/player-administration-service.js";
import { createGameManagementService } from "./modules/games/game-management-service.js";
import { createLeaderboardService } from "./modules/leaderboards/leaderboard-service.js";
import { createPlayerCatalogueService } from "./modules/catalogue/player-catalogue-service.js";
import {
  createAdminModerationService,
  resolveAdminRole,
} from "./modules/moderation/admin-moderation-service.js";
import { createPlayerModerationService } from "./modules/moderation/player-moderation-service.js";
import { serviceError, type ServiceResult } from "./modules/result.js";
import type { EmailQueue } from "./modules/notifications/email-queue.js";
import type { PushQueue } from "./modules/notifications/push-queue.js";
import {
  createPushDeviceService,
  type PushDeviceService,
} from "./modules/notifications/push-device-service.js";
import { queueWelcomeEmail } from "./modules/notifications/welcome-email.js";

export interface Application {
  readonly adapters: AppRepositories;
  handle(request: IncomingMessage, response: ServerResponse): Promise<void>;
}

export function createApplication(options?: {
  readonly adapters?: AppRepositories;
  readonly clock?: Clock;
  readonly ids?: IdSource;
  readonly verifier?: AccessTokenVerifier;
  readonly deletionPolicy?: DeletionPolicy;
  readonly playerDirectory?: PlayerDirectory | null;
  readonly emailQueue?: EmailQueue | null;
  readonly pushQueue?: PushQueue | null;
}): Application {
  const adapters = options?.adapters ?? createMemoryAdapters();
  const clock = options?.clock ?? systemClock;
  const ids = options?.ids ?? randomIds;
  const verifier = options?.verifier ?? defaultVerifier(clock);
  const deletionPolicy = options?.deletionPolicy ?? readDeletionPolicy(process.env);
  const emailQueue = options?.emailQueue ?? null;
  const pushQueue = options?.pushQueue ?? null;
  const guests = createGuestSessionService({
    guests: adapters.guests,
    players: adapters.players,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
  });
  const players = createPlayerIdentityService({
    players: adapters.players,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
  });
  const accounts = createPlayerAccountService({
    players: adapters.players,
    deletion: adapters.deletion,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    policy: deletionPolicy,
  });
  const playerDirectory =
    options?.playerDirectory === undefined ? defaultPlayerDirectory() : options.playerDirectory;
  const deviceSessions = createDeviceSessionService({
    players: adapters.players,
    devices: adapters.devices,
    audit: adapters.audit,
    clock,
    cognito: disconnectedCognitoRefreshSessionPort(),
    pushQueue,
  });
  const pushDevices = createPushDeviceService({
    players: adapters.players,
    devices: adapters.pushDevices,
    clock,
  });
  const playerAuth = createPlayerAuthService({
    directory: playerDirectory,
    deviceSessions,
  });
  const moderation = createPlayerModerationService({
    players: adapters.players,
    reports: adapters.reports,
    appeals: adapters.appeals,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
  });
  const adminModeration = createAdminModerationService({
    reports: adapters.reports,
    appeals: adapters.appeals,
    clock,
  });
  const media = mediaFromEnvironment();
  const contentStudio = createContentStudioService({
    content: adapters.content,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
    ...(media === undefined ? {} : { media }),
  });
  const games = createGameManagementService({
    content: adapters.content,
    catalogue: adapters.catalogue,
    ledger: adapters.ledger,
    clock,
  });
  const achievements = createAchievementManagementService({
    achievements: adapters.achievements,
  });
  const playerAdmin = createPlayerAdministrationService({
    players: adapters.players,
    deletion: adapters.deletion,
    devices: adapters.devices,
    achievements: adapters.achievements,
    reports: adapters.reports,
    appeals: adapters.appeals,
    progression: adapters.progression,
    clock,
  });
  const playerCatalogue = createPlayerCatalogueService({
    content: adapters.content,
    catalogue: adapters.catalogue,
  });
  const attempts = createChallengeAttemptService({
    guests,
    players: adapters.players,
    catalogue: adapters.catalogue,
    content: adapters.content,
    sessions: adapters.sessions,
    ledger: adapters.ledger,
    idempotency: adapters.idempotency,
    audit: adapters.audit,
    clock,
    ids,
  });
  return {
    adapters,
    async handle(request, response) {
      const path = request.url?.split("?")[0] ?? "/";
      const method = request.method ?? "GET";
      if (method === "GET" && path === "/health") {
        writeJson(response, 200, healthPayload());
        return;
      }
      const routed = await route(
        method,
        path,
        request,
        guests,
        players,
        accounts,
        attempts,
        verifier,
        deviceSessions,
        moderation,
        adminModeration,
        contentStudio,
        games,
        achievements,
        playerAdmin,
        adapters.progression,
        adapters.achievements,
        playerCatalogue,
        playerAuth,
        emailQueue,
        pushDevices,
        clock,
        ids,
      );
      if (routed === null) {
        writeJson(response, 404, notImplemented);
        return;
      }
      writeResult(response, routed.status, routed.result);
    },
  };
}

const notImplemented: ApiFailure = {
  ok: false,
  error: {
    code: "not_found",
    message: "This route is not implemented.",
  },
};

async function route(
  method: string,
  path: string,
  request: IncomingMessage,
  guests: ReturnType<typeof createGuestSessionService>,
  players: PlayerIdentityService,
  accounts: PlayerAccountService,
  attempts: ReturnType<typeof createChallengeAttemptService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  moderation: ReturnType<typeof createPlayerModerationService>,
  adminModeration: ReturnType<typeof createAdminModerationService>,
  contentStudio: ReturnType<typeof createContentStudioService>,
  games: ReturnType<typeof createGameManagementService>,
  achievements: ReturnType<typeof createAchievementManagementService>,
  playerAdmin: ReturnType<typeof createPlayerAdministrationService>,
  progression: ProgressionRepository,
  achievementRecords: AchievementRepository,
  playerCatalogue: ReturnType<typeof createPlayerCatalogueService>,
  playerAuth: ReturnType<typeof createPlayerAuthService>,
  emailQueue: EmailQueue | null,
  pushDevices: PushDeviceService,
  clock: Clock,
  ids: IdSource,
): Promise<{ status: number; result: ServiceResult<unknown> } | null> {
  if (method === "GET" && path === "/daily") {
    return readPublicDaily(request, games);
  }
  if (method === "GET" && path === "/seasons/current") {
    return readPublicSeason(request, games);
  }
  if (method === "GET" && path === "/leaderboards/world") {
    return readLeaderboard(request, players, verifier, deviceSessions, "world", null);
  }
  if (method === "GET" && path.startsWith("/leaderboards/countries/")) {
    const countryCode = decodeURIComponent(path.slice("/leaderboards/countries/".length));
    if (countryCode.length === 0 || countryCode.includes("/")) {
      return null;
    }
    return readLeaderboard(request, players, verifier, deviceSessions, "country", countryCode);
  }
  if (method === "POST" && path === "/auth/sign-up") {
    return authCommand(request, (body) => playerAuth.signUp(body), 200);
  }
  if (method === "POST" && path === "/auth/confirm") {
    return authCommand(request, (body) => playerAuth.confirm(body), 200);
  }
  if (method === "POST" && path === "/auth/sign-in") {
    return authCommand(request, (body) => playerAuth.signIn(body), 200);
  }
  if (method === "POST" && path === "/auth/forgot-password") {
    return authCommand(request, (body) => playerAuth.forgotPassword(body), 200);
  }
  if (method === "POST" && path === "/auth/confirm-forgot-password") {
    return authCommand(request, (body) => playerAuth.confirmForgotPassword(body), 200);
  }
  if (method === "POST" && path === "/auth/sign-out") {
    return signOut(request, playerAuth, verifier, deviceSessions);
  }
  if (method === "GET" && path === "/auth/account") {
    return readAccount(request, playerAuth, verifier, deviceSessions);
  }
  if (method === "POST" && path === "/guest-sessions") {
    return createGuest(request, guests);
  }
  if (method === "GET" && path === "/guest-sessions/current/progress") {
    return readGuestProgress(request, guests);
  }
  if (method === "GET" && path === "/guest-sessions/current") {
    return readGuest(request, guests);
  }
  if (method === "POST" && path === "/guest-sessions/current/merge") {
    return mergeGuest(request, guests, players, verifier, deviceSessions);
  }
  if (method === "POST" && path === "/players") {
    return registerPlayer(request, players, verifier, deviceSessions, {
      queue: emailQueue,
      clock,
      ids,
    });
  }
  if (method === "PATCH" && path === "/players/me") {
    return updateProfile(request, accounts, verifier, deviceSessions);
  }
  if (method === "GET" && path === "/players/me") {
    return readProfile(request, players, verifier, deviceSessions);
  }
  if (method === "GET" && path === "/players/me/progress") {
    return readProgress(request, progression, players, guests, verifier, deviceSessions);
  }
  if (path === "/players/me/achievements") {
    return method === "GET"
      ? readPlayerAchievements(request, achievementRecords, players, verifier, deviceSessions)
      : method === "POST"
        ? rejectPlayerAchievements(request, achievementRecords, verifier, deviceSessions)
        : null;
  }
  if (method === "GET" && path === "/players/me/sessions") {
    return listDeviceSessions(request, deviceSessions, verifier);
  }
  if (method === "GET" && path === "/players/me/sessions/current") {
    return currentDeviceSession(request, deviceSessions, verifier);
  }
  const revoke = path.match(/^\/players\/me\/sessions\/([^/]+)\/revoke$/);
  if (method === "POST" && revoke !== null) {
    const sessionId = revoke[1];
    if (sessionId === undefined) {
      return invalid();
    }
    return revokeDeviceSession(request, deviceSessions, verifier, decodeURIComponent(sessionId));
  }
  if (method === "GET" && path === "/players/me/privacy") {
    return readPrivacy(request, accounts, verifier, deviceSessions);
  }
  if (method === "PATCH" && path === "/players/me/privacy") {
    return updatePrivacy(request, accounts, verifier, deviceSessions);
  }
  if (method === "GET" && path === "/players/me/ai-preferences") {
    return readAiPreferences(request, accounts, verifier, deviceSessions);
  }
  if (method === "PATCH" && path === "/players/me/ai-preferences") {
    return updateAiPreferences(request, accounts, verifier, deviceSessions);
  }
  if (method === "GET" && path === "/players/me/notification-preferences") {
    return readNotificationPreferences(request, accounts, verifier, deviceSessions);
  }
  if (method === "PATCH" && path === "/players/me/notification-preferences") {
    return updateNotificationPreferences(request, accounts, verifier, deviceSessions);
  }
  if (method === "POST" && path === "/players/me/push-devices") {
    return registerPushDevice(request, pushDevices, verifier, deviceSessions);
  }
  if (method === "POST" && path === "/players/me/push-devices/deactivate") {
    return deactivatePushDevice(request, pushDevices, verifier, deviceSessions);
  }
  if (method === "POST" && path === "/players/me/deletion-requests") {
    return requestDeletion(request, accounts, verifier, deviceSessions);
  }
  if (method === "GET" && path === "/players/me/deletion-requests/current") {
    return currentDeletion(request, accounts, verifier, deviceSessions);
  }
  if (method === "POST" && path === "/players/me/deletion-requests/current/cancel") {
    return cancelDeletion(request, accounts, verifier, deviceSessions);
  }
  if (method === "POST" && path === "/reports") {
    return submitReport(request, moderation, verifier, deviceSessions);
  }
  if (method === "GET" && path === "/reports") {
    return listReports(request, moderation, verifier, deviceSessions);
  }
  const report = path.match(/^\/reports\/([^/]+)$/);
  if (method === "GET" && report !== null) {
    const reportId = report[1];
    if (reportId === undefined) {
      return invalid();
    }
    return readReport(request, moderation, verifier, deviceSessions, decodeURIComponent(reportId));
  }
  if (method === "POST" && path === "/appeals") {
    return submitAppeal(request, moderation, verifier, deviceSessions);
  }
  if (method === "GET" && path === "/appeals") {
    return listAppeals(request, moderation, verifier, deviceSessions);
  }
  const appeal = path.match(/^\/appeals\/([^/]+)$/);
  if (method === "GET" && appeal !== null) {
    const appealId = appeal[1];
    if (appealId === undefined) {
      return invalid();
    }
    return readAppeal(request, moderation, verifier, deviceSessions, decodeURIComponent(appealId));
  }
  if (method === "GET" && path === "/admin/content") {
    return listAdminContent(request, contentStudio, verifier, deviceSessions);
  }
  if (method === "POST" && path === "/admin/content") {
    return createAdminContent(request, contentStudio, verifier, deviceSessions);
  }
  const contentVersions = path.match(/^\/admin\/content\/([A-Za-z0-9_-]{1,80})\/versions$/);
  if (contentVersions !== null) {
    const contentId = contentVersions[1];
    if (contentId === undefined) {
      return invalid();
    }
    return method === "GET"
      ? readAdminContentVersions(request, contentStudio, verifier, deviceSessions, contentId)
      : method === "POST"
        ? openAdminContentVersion(request, contentStudio, verifier, deviceSessions, contentId)
        : null;
  }
  const contentAssets = path.match(/^\/admin\/content\/([A-Za-z0-9_-]{1,80})\/assets$/);
  if (method === "POST" && contentAssets !== null) {
    const contentId = contentAssets[1];
    if (contentId === undefined) {
      return invalid();
    }
    return receiveAdminAsset(request, contentStudio, verifier, deviceSessions, contentId);
  }
  const contentAction = path.match(
    /^\/admin\/content\/([A-Za-z0-9_-]{1,80})\/(submit|approve|reject|publish)$/,
  );
  if (method === "POST" && contentAction !== null) {
    const contentId = contentAction[1];
    const action = contentAction[2];
    if (contentId === undefined || action === undefined) {
      return invalid();
    }
    return actOnAdminContent(request, contentStudio, verifier, deviceSessions, contentId, action);
  }
  const contentItem = path.match(/^\/admin\/content\/([A-Za-z0-9_-]{1,80})$/);
  if (contentItem !== null) {
    const contentId = contentItem[1];
    if (contentId === undefined) {
      return invalid();
    }
    if (method === "GET") {
      return readAdminContent(request, contentStudio, verifier, deviceSessions, contentId);
    }
    if (method === "PATCH") {
      return saveAdminContent(request, contentStudio, verifier, deviceSessions, contentId);
    }
  }
  if (method === "GET" && path === "/admin/games/zones") {
    return listGameZones(request, games, verifier, deviceSessions);
  }
  const gameZone = path.match(/^\/admin\/games\/zones\/(mystery|funny|idea-lab|puzzle|what-if)$/);
  if (method === "GET" && gameZone !== null) {
    const slug = gameZone[1];
    if (slug === undefined) {
      return invalid();
    }
    return readGameZone(request, games, verifier, deviceSessions, slug);
  }
  if (method === "GET" && path === "/admin/games/challenges") {
    return listGameChallenges(request, games, verifier, deviceSessions);
  }
  const gameChallenge = path.match(/^\/admin\/games\/challenges\/([A-Za-z0-9_-]{1,80})$/);
  if (method === "GET" && gameChallenge !== null) {
    const challengeId = gameChallenge[1];
    if (challengeId === undefined) {
      return invalid();
    }
    return readGameChallenge(request, games, verifier, deviceSessions, challengeId);
  }
  if (path === "/admin/games/daily") {
    return method === "GET"
      ? readGameDaily(request, games, verifier, deviceSessions)
      : method === "POST"
        ? closeGameDaily(request, games, verifier, deviceSessions)
        : null;
  }
  if (path === "/admin/games/seasons") {
    return method === "GET"
      ? readGameSeasons(request, games, verifier, deviceSessions)
      : method === "POST"
        ? closeGameSeason(request, games, verifier, deviceSessions)
        : null;
  }
  if (method === "GET" && path === "/admin/games/ledger") {
    return readGameLedger(request, games, verifier, deviceSessions);
  }
  if (method === "GET" && path === "/admin/achievements/definitions") {
    return listAchievementDefinitions(request, achievements, verifier, deviceSessions);
  }
  const achievementDefinition = path.match(
    /^\/admin\/achievements\/definitions\/([A-Za-z0-9_-]{1,80})$/,
  );
  if (method === "GET" && achievementDefinition !== null) {
    const definitionId = achievementDefinition[1];
    if (definitionId === undefined) {
      return invalid();
    }
    return readAchievementDefinition(request, achievements, verifier, deviceSessions, definitionId);
  }
  if (method === "GET" && path === "/admin/achievements/awards") {
    return listAchievementAwards(request, achievements, verifier, deviceSessions);
  }
  if (path === "/admin/achievements/mastery") {
    return method === "GET"
      ? readAchievementMastery(request, achievements, verifier, deviceSessions)
      : method === "POST"
        ? closeAchievementMastery(request, achievements, verifier, deviceSessions)
        : null;
  }
  if (path === "/admin/operations") {
    return method === "GET"
      ? readOperations(request, verifier, deviceSessions)
      : method === "POST"
        ? rejectOperations(request, verifier, deviceSessions)
        : null;
  }
  if (path === "/admin/dlq") {
    return method === "GET"
      ? readDlq(request, verifier, deviceSessions)
      : method === "POST"
        ? rejectDlq(request, verifier, deviceSessions)
        : null;
  }
  if (path === "/admin/audit") {
    return method === "GET"
      ? readAudit(request, verifier, deviceSessions)
      : method === "POST"
        ? rejectAudit(request, verifier, deviceSessions)
        : null;
  }
  if (path === "/admin/platform") {
    return method === "GET"
      ? readPlatform(request, verifier, deviceSessions)
      : method === "POST"
        ? rejectPlatform(request, verifier, deviceSessions)
        : null;
  }
  if (method === "GET" && path === "/admin/players") {
    return listAdminPlayers(request, playerAdmin, verifier, deviceSessions);
  }
  const playerSection = path.match(
    /^\/admin\/players\/([A-Za-z0-9_-]{1,80})\/(devices|awards|reports|appeals)$/,
  );
  if (method === "GET" && playerSection !== null) {
    const playerId = playerSection[1];
    const section = playerSection[2];
    if (playerId === undefined || section === undefined) {
      return invalid();
    }
    return readPlayerSection(request, playerAdmin, verifier, deviceSessions, playerId, section);
  }
  const playerDetail = path.match(/^\/admin\/players\/([A-Za-z0-9_-]{1,80})$/);
  if (method === "GET" && playerDetail !== null) {
    const playerId = playerDetail[1];
    if (playerId === undefined) {
      return invalid();
    }
    return readAdminPlayer(request, playerAdmin, verifier, deviceSessions, playerId);
  }
  if (method === "GET" && path === "/admin/reports") {
    return listAdminReports(request, adminModeration, verifier, deviceSessions);
  }
  const adminReportAction = path.match(/^\/admin\/reports\/([^/]+)\/(review|act|dismiss)$/);
  if (method === "POST" && adminReportAction !== null) {
    const reportId = adminReportAction[1];
    const action = adminReportAction[2];
    if (reportId === undefined || action === undefined) {
      return invalid();
    }
    return decideAdminReport(
      request,
      adminModeration,
      verifier,
      deviceSessions,
      decodeURIComponent(reportId),
      action,
    );
  }
  const adminReport = path.match(/^\/admin\/reports\/([^/]+)$/);
  if (method === "GET" && adminReport !== null) {
    const reportId = adminReport[1];
    if (reportId === undefined) {
      return invalid();
    }
    return readAdminReport(
      request,
      adminModeration,
      verifier,
      deviceSessions,
      decodeURIComponent(reportId),
    );
  }
  if (method === "GET" && path === "/admin/appeals") {
    return listAdminAppeals(request, adminModeration, verifier, deviceSessions);
  }
  const adminAppealAction = path.match(/^\/admin\/appeals\/([^/]+)\/(review|resolve)$/);
  if (method === "POST" && adminAppealAction !== null) {
    const appealId = adminAppealAction[1];
    const action = adminAppealAction[2];
    if (appealId === undefined || action === undefined) {
      return invalid();
    }
    return decideAdminAppeal(
      request,
      adminModeration,
      verifier,
      deviceSessions,
      decodeURIComponent(appealId),
      action,
    );
  }
  const adminAppeal = path.match(/^\/admin\/appeals\/([^/]+)$/);
  if (method === "GET" && adminAppeal !== null) {
    const appealId = adminAppeal[1];
    if (appealId === undefined) {
      return invalid();
    }
    return readAdminAppeal(
      request,
      adminModeration,
      verifier,
      deviceSessions,
      decodeURIComponent(appealId),
    );
  }
  if (method === "GET" && path === "/challenges") {
    return readPlayerCatalogue(request, playerCatalogue, players, verifier, deviceSessions);
  }
  const challenge = path.match(/^\/challenges\/([A-Za-z0-9_-]{1,80})$/);
  if (method === "GET" && challenge !== null) {
    const challengeId = challenge[1];
    if (challengeId === undefined) {
      return invalid();
    }
    const actor = await requireActor(request, players, verifier, deviceSessions);
    if (!actor.ok) {
      return { status: statusForError(actor.code), result: actor };
    }
    const published = await attempts.published(actor.data, challengeId);
    return { status: published.ok ? 200 : statusForError(published.code), result: published };
  }
  if (method === "POST" && path === "/challenge-sessions") {
    return startSession(request, attempts, players, verifier, deviceSessions);
  }
  const sessionRead = path.match(/^\/challenge-sessions\/([A-Za-z0-9_-]{1,80})$/);
  if (method === "GET" && sessionRead !== null) {
    const sessionId = sessionRead[1];
    if (sessionId === undefined) {
      return invalid();
    }
    const actor = await requireActor(request, players, verifier, deviceSessions);
    if (!actor.ok) {
      return { status: statusForError(actor.code), result: actor };
    }
    const loaded = await attempts.get(actor.data, sessionId);
    return { status: loaded.ok ? 200 : statusForError(loaded.code), result: loaded };
  }
  const action = path.match(
    /^\/challenge-sessions\/([A-Za-z0-9_-]{1,80})\/(answers|hints|reveal|complete)$/,
  );
  if (method === "POST" && action !== null) {
    const sessionId = action[1];
    const name = action[2];
    if (sessionId === undefined || name === undefined) {
      return invalid();
    }
    return sessionAction(request, attempts, players, verifier, deviceSessions, sessionId, name);
  }
  return null;
}

async function authCommand(
  request: IncomingMessage,
  command: (body: unknown) => Promise<ServiceResult<unknown>>,
  status: number,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const body = await readBody(request);
  if (!body.ok) {
    return jsonFailure(body);
  }
  const untrusted = rejectAuthIdentity(body.value);
  if (untrusted !== null) {
    return { status: statusForError(untrusted.code), result: untrusted };
  }
  const result = await command(body.value);
  return { status: result.ok ? status : statusForError(result.code), result };
}

async function readAccount(
  request: IncomingMessage,
  playerAuth: ReturnType<typeof createPlayerAuthService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const presented = presentedCredential(request);
  if (presented.kind !== "bearer") {
    return unauthenticated("A Cognito access token is required.");
  }
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  if (actor.data.username === null) {
    return { status: 200, result: { ok: true, data: { name: null, createdAt: null } } };
  }
  const account = await playerAuth.readAccount(actor.data.username);
  return { status: 200, result: account };
}

async function signOut(
  request: IncomingMessage,
  playerAuth: ReturnType<typeof createPlayerAuthService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const presented = presentedCredential(request);
  if (presented.kind !== "bearer") {
    return unauthenticated("A Cognito access token is required.");
  }
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const signedOut = await playerAuth.signOut({
    identity: identity.data,
    accessToken: presented.token,
  });
  return { status: signedOut.ok ? 200 : statusForError(signedOut.code), result: signedOut };
}

async function createGuest(
  request: IncomingMessage,
  guests: ReturnType<typeof createGuestSessionService>,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const body = await readBody(request);
  if (!body.ok) {
    return jsonFailure(body);
  }
  const untrusted = rejectUntrusted(body.value);
  if (untrusted !== null) {
    return { status: statusForError(untrusted.code), result: untrusted };
  }
  const parsed = guestSessionCreateSchema.safeParse(body.value);
  if (!parsed.success) {
    return invalid();
  }
  const key = idempotencyKey(request);
  if (!key.ok) {
    return { status: statusForError(key.code), result: key };
  }
  const created = await guests.create(key.data);
  return { status: created.ok ? 201 : statusForError(created.code), result: created };
}

async function readGuestProgress(
  request: IncomingMessage,
  guests: ReturnType<typeof createGuestSessionService>,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const presented = presentedCredential(request);
  if (presented.kind !== "guest") {
    return unauthenticated("A guest credential is required.");
  }
  const progress = await guests.progress(presented.credential);
  return { status: progress.ok ? 200 : statusForError(progress.code), result: progress };
}

async function readGuest(
  request: IncomingMessage,
  guests: ReturnType<typeof createGuestSessionService>,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const presented = presentedCredential(request);
  if (presented.kind !== "guest") {
    return unauthenticated("A guest credential is required.");
  }
  const current = await guests.getByCredential(presented.credential);
  return { status: current.ok ? 200 : statusForError(current.code), result: current };
}

async function mergeGuest(
  request: IncomingMessage,
  guests: ReturnType<typeof createGuestSessionService>,
  players: PlayerIdentityService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const prepared = await readMutation(request);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const parsed = idempotencySchema.safeParse(prepared.body);
  if (!parsed.success || parsed.data.idempotencyKey !== prepared.key) {
    return invalid();
  }
  const player = await requirePlayable(request, players, verifier, deviceSessions);
  if (!player.ok) {
    return { status: statusForError(player.code), result: player };
  }
  const credential = guestCredentialHeader(request);
  if (credential === null) {
    return unauthenticated("A guest credential is required.");
  }
  const session = await guests.getByCredential(credential);
  if (!session.ok) {
    return { status: statusForError(session.code), result: session };
  }
  const merged = await guests.merge({
    guestSessionId: session.data.id,
    playerId: player.data.playerId,
    idempotencyKey: prepared.key,
  });
  return { status: merged.ok ? 200 : statusForError(merged.code), result: merged };
}

async function registerPlayer(
  request: IncomingMessage,
  players: PlayerIdentityService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  email: { readonly queue: EmailQueue | null; readonly clock: Clock; readonly ids: IdSource },
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const prepared = await readMutation(request);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const parsed = registrationBoundarySchema.safeParse(prepared.body);
  if (!parsed.success || parsed.data.idempotencyKey !== prepared.key) {
    return invalid();
  }
  const registered = await players.register({
    identity: identity.data,
    request: parsed.data,
    idempotencyKey: prepared.key,
    untrusted: prepared.body,
  });
  if (registered.ok && (registered.created || registered.replay)) {
    await queueWelcomeEmail({
      queue: email.queue,
      profileCreated: registered.created,
      recover: registered.replay,
      recipient: identity.data.email ?? null,
      displayName: registered.data.displayName,
      idempotencyKey: prepared.key,
      jobId: email.ids.next("email"),
      createdAt: email.clock.nowIso(),
    });
  }
  return {
    status: registered.ok ? 201 : statusForError(registered.code),
    result: registered.ok ? { ok: true, data: registered.data } : registered,
  };
}

async function updateProfile(
  request: IncomingMessage,
  accounts: PlayerAccountService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const body = await readRecord(request);
  if (!body.ok) {
    return body.failure;
  }
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const rejected = accountFieldRejection(body.value);
  if (rejected !== null) {
    return { status: statusForError(rejected.code), result: rejected };
  }
  const parsed = profileUpdateSchema.safeParse(body.value);
  if (!parsed.success) {
    return invalid();
  }
  const updated = await accounts.updateProfile({
    identity: identity.data,
    request: parsed.data,
    untrusted: body.value,
  });
  return { status: updated.ok ? 200 : statusForError(updated.code), result: updated };
}

async function readPrivacy(
  request: IncomingMessage,
  accounts: PlayerAccountService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const privacy = await accounts.privacy(identity.data);
  return { status: privacy.ok ? 200 : statusForError(privacy.code), result: privacy };
}

async function updatePrivacy(
  request: IncomingMessage,
  accounts: PlayerAccountService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const body = await readRecord(request);
  if (!body.ok) {
    return body.failure;
  }
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const rejected = accountFieldRejection(body.value);
  if (rejected !== null) {
    return { status: statusForError(rejected.code), result: rejected };
  }
  const parsed = privacyUpdateSchema.safeParse(body.value);
  if (!parsed.success) {
    return invalid();
  }
  const updated = await accounts.updatePrivacy({
    identity: identity.data,
    request: parsed.data,
    untrusted: body.value,
  });
  return { status: updated.ok ? 200 : statusForError(updated.code), result: updated };
}

async function readAiPreferences(
  request: IncomingMessage,
  accounts: PlayerAccountService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const preferences = await accounts.aiPreferences(identity.data);
  return { status: preferences.ok ? 200 : statusForError(preferences.code), result: preferences };
}

async function updateAiPreferences(
  request: IncomingMessage,
  accounts: PlayerAccountService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  return updatePreferences(
    request,
    verifier,
    deviceSessions,
    aiHelperUpdateSchema,
    (identity, body, untrusted) =>
      accounts.updateAiPreferences({ identity, request: body, untrusted }),
  );
}

async function readNotificationPreferences(
  request: IncomingMessage,
  accounts: PlayerAccountService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const preferences = await accounts.notificationPreferences(identity.data);
  return { status: preferences.ok ? 200 : statusForError(preferences.code), result: preferences };
}

async function registerPushDevice(
  request: IncomingMessage,
  pushDevices: PushDeviceService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  return changePushDevice(request, pushDevices, verifier, deviceSessions, "register");
}

async function deactivatePushDevice(
  request: IncomingMessage,
  pushDevices: PushDeviceService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  return changePushDevice(request, pushDevices, verifier, deviceSessions, "deactivate");
}

async function changePushDevice(
  request: IncomingMessage,
  pushDevices: PushDeviceService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  action: "register" | "deactivate",
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const body = await readBody(request);
  if (!body.ok) {
    return jsonFailure(body);
  }
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const changed =
    action === "register"
      ? await pushDevices.register(identity.data, body.value)
      : await pushDevices.deactivate(identity.data, body.value);
  return { status: changed.ok ? 200 : statusForError(changed.code), result: changed };
}

async function updateNotificationPreferences(
  request: IncomingMessage,
  accounts: PlayerAccountService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  return updatePreferences(
    request,
    verifier,
    deviceSessions,
    notificationUpdateSchema,
    (identity, body, untrusted) =>
      accounts.updateNotificationPreferences({ identity, request: body, untrusted }),
  );
}

async function updatePreferences<T>(
  request: IncomingMessage,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  update: (
    identity: VerifiedPlayerIdentity,
    body: T,
    untrusted: Readonly<Record<string, unknown>>,
  ) => Promise<ServiceResult<unknown>>,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const body = await readRecord(request);
  if (!body.ok) {
    return body.failure;
  }
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const scheduled = preferenceScheduleRejection(body.value);
  if (scheduled !== null) {
    return { status: statusForError(scheduled.code), result: scheduled };
  }
  const rejected = accountFieldRejection(body.value);
  if (rejected !== null) {
    return { status: statusForError(rejected.code), result: rejected };
  }
  const parsed = schema.safeParse(body.value);
  if (!parsed.success) {
    return invalid();
  }
  const updated = await update(identity.data, parsed.data, body.value);
  return { status: updated.ok ? 200 : statusForError(updated.code), result: updated };
}

async function requestDeletion(
  request: IncomingMessage,
  accounts: PlayerAccountService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const prepared = await readMutation(request);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const rejected = accountFieldRejection(prepared.body);
  if (rejected !== null) {
    return { status: statusForError(rejected.code), result: rejected };
  }
  const parsed = deletionRequestSchema.safeParse(prepared.body);
  if (!parsed.success || parsed.data.idempotencyKey !== prepared.key) {
    return invalid();
  }
  const requested = await accounts.requestDeletion({
    identity: identity.data,
    idempotencyKey: prepared.key,
    untrusted: prepared.body,
  });
  return { status: requested.ok ? 200 : statusForError(requested.code), result: requested };
}

async function currentDeletion(
  request: IncomingMessage,
  accounts: PlayerAccountService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const current = await accounts.currentDeletion(identity.data);
  return { status: current.ok ? 200 : statusForError(current.code), result: current };
}

async function cancelDeletion(
  request: IncomingMessage,
  accounts: PlayerAccountService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const body = await readRecord(request);
  if (!body.ok) {
    return body.failure;
  }
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const rejected = accountFieldRejection(body.value);
  if (rejected !== null) {
    return { status: statusForError(rejected.code), result: rejected };
  }
  const parsed = deletionCancelSchema.safeParse(body.value);
  if (!parsed.success) {
    return invalid();
  }
  const cancelled = await accounts.cancelDeletion({
    identity: identity.data,
    untrusted: body.value,
  });
  return { status: cancelled.ok ? 200 : statusForError(cancelled.code), result: cancelled };
}

async function readProgress(
  request: IncomingMessage,
  progression: ProgressionRepository,
  players: PlayerIdentityService,
  guests: ReturnType<typeof createGuestSessionService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const query = readQuery(request);
  if ("playerId" in query || "guestId" in query || "role" in query) {
    return jsonFailure({
      code: "client_identity_rejected",
      message: "The server assigns identity.",
    });
  }
  if ("points" in query || "score" in query || "finalScore" in query || "mastery" in query) {
    return jsonFailure({
      code: "client_score_rejected",
      message: "The server records progression.",
    });
  }
  if (Object.keys(query).length > 0) {
    return invalid();
  }
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const profile = await players.resolve(identity.data);
  if (!profile.ok) {
    return { status: statusForError(profile.code), result: profile };
  }
  const stored = await progression.find(profile.data.playerId);
  const achievementIds = await guests.mergedAchievementIds(profile.data.playerId);
  return {
    status: 200,
    result: {
      ok: true,
      data: {
        ...presentProgression(profile.data.playerId, stored),
        achievementIds,
        completedChallengeIds: stored?.completedChallengeIds ?? [],
      },
    },
  };
}

async function readPlayerAchievements(
  request: IncomingMessage,
  achievementRecords: AchievementRepository,
  players: PlayerIdentityService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const profile = await players.resolve(identity.data);
  if (!profile.ok) {
    return { status: statusForError(profile.code), result: profile };
  }
  const listed = await createPlayerAchievementService({
    achievements: achievementRecords,
  }).list(profile.data.playerId, readQuery(request));
  return { status: listed.ok ? 200 : statusForError(listed.code), result: listed };
}

async function rejectPlayerAchievements(
  request: IncomingMessage,
  achievementRecords: AchievementRepository,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const body = await readRecord(request);
  if (!body.ok) {
    return body.failure;
  }
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const rejected = createPlayerAchievementService({
    achievements: achievementRecords,
  }).rejectGrant(body.value);
  if (rejected.ok) {
    return jsonFailure({ code: "not_found", message: "No achievement grant is registered." });
  }
  return { status: statusForError(rejected.code), result: rejected };
}

async function readProfile(
  request: IncomingMessage,
  players: PlayerIdentityService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const profile = await players.resolve(identity.data);
  return { status: profile.ok ? 200 : statusForError(profile.code), result: profile };
}

async function startSession(
  request: IncomingMessage,
  attempts: ReturnType<typeof createChallengeAttemptService>,
  players: PlayerIdentityService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const prepared = await prepareActor(request, players, verifier, deviceSessions);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const parsed = challengeSessionCreateSchema.safeParse(prepared.body);
  if (!parsed.success) {
    return invalid();
  }
  const started = await attempts.start({
    actor: prepared.actor,
    challengeId: parsed.data.challengeId,
    mode: parsed.data.mode,
    idempotencyKey: prepared.key,
    untrusted: prepared.body,
  });
  return { status: started.ok ? 201 : statusForError(started.code), result: started };
}

async function sessionAction(
  request: IncomingMessage,
  attempts: ReturnType<typeof createChallengeAttemptService>,
  players: PlayerIdentityService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  sessionId: string,
  name: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const prepared = await prepareActor(request, players, verifier, deviceSessions);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const command = {
    actor: prepared.actor,
    sessionId,
    idempotencyKey: prepared.key,
    untrusted: prepared.body,
  };
  if (name === "answers") {
    const parsed = answerSubmissionSchema.safeParse(prepared.body);
    if (!parsed.success) {
      return invalid();
    }
    const answered =
      "order" in parsed.data
        ? await attempts.answer({ ...command, order: parsed.data.order })
        : await attempts.answer({ ...command, answerId: parsed.data.answerId });
    return { status: answered.ok ? 200 : statusForError(answered.code), result: answered };
  }
  const parsed = idempotencySchema.safeParse(prepared.body);
  if (!parsed.success || parsed.data.idempotencyKey !== prepared.key) {
    return invalid();
  }
  const acted =
    name === "hints"
      ? await attempts.hint(command)
      : name === "reveal"
        ? await attempts.reveal(command)
        : await attempts.complete(command);
  return { status: acted.ok ? 200 : statusForError(acted.code), result: acted };
}

async function prepareActor(
  request: IncomingMessage,
  players: PlayerIdentityService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<
  | { ok: true; actor: AttemptActor; key: string; body: Record<string, unknown> }
  | { ok: false; failure: { status: number; result: ServiceResult<unknown> } }
> {
  const prepared = await readMutation(request);
  if (!prepared.ok) {
    return prepared;
  }
  const actor = await requireActor(request, players, verifier, deviceSessions);
  if (!actor.ok) {
    return { ok: false, failure: { status: statusForError(actor.code), result: actor } };
  }
  return { ok: true, actor: actor.data, key: prepared.key, body: prepared.body };
}

async function readRecord(
  request: IncomingMessage,
): Promise<
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; failure: { status: number; result: ServiceResult<unknown> } }
> {
  const body = await readBody(request);
  if (!body.ok) {
    return { ok: false, failure: jsonFailure(body) };
  }
  const untrusted = rejectUntrusted(body.value);
  if (untrusted !== null) {
    return { ok: false, failure: { status: statusForError(untrusted.code), result: untrusted } };
  }
  if (!isRecord(body.value)) {
    return { ok: false, failure: invalid() };
  }
  return { ok: true, value: body.value };
}

async function readMutation(
  request: IncomingMessage,
): Promise<
  | { ok: true; key: string; body: Record<string, unknown> }
  | { ok: false; failure: { status: number; result: ServiceResult<unknown> } }
> {
  const body = await readBody(request);
  if (!body.ok) {
    return { ok: false, failure: jsonFailure(body) };
  }
  const untrusted = rejectUntrusted(body.value);
  if (untrusted !== null) {
    return { ok: false, failure: { status: statusForError(untrusted.code), result: untrusted } };
  }
  if (!isRecord(body.value)) {
    return { ok: false, failure: invalid() };
  }
  const key = idempotencyKey(request);
  if (!key.ok) {
    return { ok: false, failure: { status: statusForError(key.code), result: key } };
  }
  return { ok: true, key: key.data, body: body.value };
}

async function requireActor(
  request: IncomingMessage,
  players: PlayerIdentityService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<ServiceResult<AttemptActor>> {
  const presented = presentedCredential(request);
  if (presented.kind === "bearer") {
    const player = await requirePlayable(request, players, verifier, deviceSessions);
    if (!player.ok) {
      return player;
    }
    return { ok: true, data: { kind: "player", playerId: player.data.playerId } };
  }
  if (presented.kind === "guest") {
    return { ok: true, data: { kind: "guest", credential: presented.credential } };
  }
  return serviceError("unauthenticated", "A guest credential or access token is required.");
}

async function requirePlayable(
  request: IncomingMessage,
  players: PlayerIdentityService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<ServiceResult<PlayerProfileResponse>> {
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return identity;
  }
  return players.requirePlayable(identity.data);
}

async function submitReport(
  request: IncomingMessage,
  moderation: ReturnType<typeof createPlayerModerationService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const prepared = await readMutation(request);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const submitted = await moderation.submitReport({
    identity: identity.data,
    idempotencyKey: prepared.key,
    untrusted: prepared.body,
  });
  return { status: submitted.ok ? 201 : statusForError(submitted.code), result: submitted };
}

async function listReports(
  request: IncomingMessage,
  moderation: ReturnType<typeof createPlayerModerationService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const page = readSessionPage(request);
  if (!page.ok) {
    return { status: statusForError(page.code), result: page };
  }
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const listed = await moderation.listReports(identity.data, page.data);
  return { status: listed.ok ? 200 : statusForError(listed.code), result: listed };
}

async function readReport(
  request: IncomingMessage,
  moderation: ReturnType<typeof createPlayerModerationService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  reportId: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const report = await moderation.getReport(identity.data, reportId);
  return { status: report.ok ? 200 : statusForError(report.code), result: report };
}

async function submitAppeal(
  request: IncomingMessage,
  moderation: ReturnType<typeof createPlayerModerationService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const prepared = await readMutation(request);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const submitted = await moderation.submitAppeal({
    identity: identity.data,
    idempotencyKey: prepared.key,
    untrusted: prepared.body,
  });
  return { status: submitted.ok ? 201 : statusForError(submitted.code), result: submitted };
}

async function listAppeals(
  request: IncomingMessage,
  moderation: ReturnType<typeof createPlayerModerationService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const page = readSessionPage(request);
  if (!page.ok) {
    return { status: statusForError(page.code), result: page };
  }
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const listed = await moderation.listAppeals(identity.data, page.data);
  return { status: listed.ok ? 200 : statusForError(listed.code), result: listed };
}

async function readAppeal(
  request: IncomingMessage,
  moderation: ReturnType<typeof createPlayerModerationService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  appealId: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const appeal = await moderation.getAppeal(identity.data, appealId);
  return { status: appeal.ok ? 200 : statusForError(appeal.code), result: appeal };
}

async function listAdminReports(
  request: IncomingMessage,
  adminModeration: ReturnType<typeof createAdminModerationService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const page = readSessionPage(request);
  if (!page.ok) {
    return { status: statusForError(page.code), result: page };
  }
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const listed = await adminModeration.listReports(actor.data, page.data);
  return { status: listed.ok ? 200 : statusForError(listed.code), result: listed };
}

async function readAdminReport(
  request: IncomingMessage,
  adminModeration: ReturnType<typeof createAdminModerationService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  reportId: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const report = await adminModeration.getReport(actor.data, reportId);
  return { status: report.ok ? 200 : statusForError(report.code), result: report };
}

async function decideAdminReport(
  request: IncomingMessage,
  adminModeration: ReturnType<typeof createAdminModerationService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  reportId: string,
  action: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const prepared = await readAdminBody(request);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const input = { actor: actor.data, recordId: reportId, untrusted: prepared.value };
  const decided =
    action === "review"
      ? await adminModeration.reviewReport(input)
      : action === "act"
        ? await adminModeration.actOnReport(input)
        : action === "dismiss"
          ? await adminModeration.dismissReport(input)
          : serviceError("validation_error", "The request is not valid.");
  return { status: decided.ok ? 200 : statusForError(decided.code), result: decided };
}

async function listAdminAppeals(
  request: IncomingMessage,
  adminModeration: ReturnType<typeof createAdminModerationService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const page = readSessionPage(request);
  if (!page.ok) {
    return { status: statusForError(page.code), result: page };
  }
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const listed = await adminModeration.listAppeals(actor.data, page.data);
  return { status: listed.ok ? 200 : statusForError(listed.code), result: listed };
}

async function readAdminAppeal(
  request: IncomingMessage,
  adminModeration: ReturnType<typeof createAdminModerationService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  appealId: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const appeal = await adminModeration.getAppeal(actor.data, appealId);
  return { status: appeal.ok ? 200 : statusForError(appeal.code), result: appeal };
}

async function decideAdminAppeal(
  request: IncomingMessage,
  adminModeration: ReturnType<typeof createAdminModerationService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  appealId: string,
  action: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const prepared = await readAdminBody(request);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const input = { actor: actor.data, recordId: appealId, untrusted: prepared.value };
  const decided =
    action === "review"
      ? await adminModeration.reviewAppeal(input)
      : action === "resolve"
        ? await adminModeration.resolveAppeal(input)
        : serviceError("validation_error", "The request is not valid.");
  return { status: decided.ok ? 200 : statusForError(decided.code), result: decided };
}

async function listGameZones(
  request: IncomingMessage,
  games: ReturnType<typeof createGameManagementService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const listed = games.zones(actor.data);
  return { status: listed.ok ? 200 : statusForError(listed.code), result: listed };
}

async function readGameZone(
  request: IncomingMessage,
  games: ReturnType<typeof createGameManagementService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  slug: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const page = readGamePage(request);
  if (!page.ok) {
    return { status: statusForError(page.code), result: page };
  }
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const zone = await games.zone(actor.data, slug, page.data.page);
  return { status: zone.ok ? 200 : statusForError(zone.code), result: zone };
}

async function listGameChallenges(
  request: IncomingMessage,
  games: ReturnType<typeof createGameManagementService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const page = readGamePage(request);
  if (!page.ok) {
    return { status: statusForError(page.code), result: page };
  }
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const listed = await games.challenges(actor.data, page.data.query, page.data.page);
  return { status: listed.ok ? 200 : statusForError(listed.code), result: listed };
}

async function readGameChallenge(
  request: IncomingMessage,
  games: ReturnType<typeof createGameManagementService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  challengeId: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const challenge = await games.challenge(actor.data, challengeId);
  return { status: challenge.ok ? 200 : statusForError(challenge.code), result: challenge };
}

async function readGameDaily(
  request: IncomingMessage,
  games: ReturnType<typeof createGameManagementService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const daily = games.daily(actor.data);
  return { status: daily.ok ? 200 : statusForError(daily.code), result: daily };
}

async function closeGameDaily(
  request: IncomingMessage,
  games: ReturnType<typeof createGameManagementService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  return closeGameOperation(request, verifier, deviceSessions, (actor, body) =>
    games.assignDaily(actor, body),
  );
}

async function readGameSeasons(
  request: IncomingMessage,
  games: ReturnType<typeof createGameManagementService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const seasons = games.seasons(actor.data);
  return { status: seasons.ok ? 200 : statusForError(seasons.code), result: seasons };
}

async function closeGameSeason(
  request: IncomingMessage,
  games: ReturnType<typeof createGameManagementService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  return closeGameOperation(request, verifier, deviceSessions, (actor, body) =>
    games.createSeason(actor, body),
  );
}

function readPublicDaily(
  request: IncomingMessage,
  games: ReturnType<typeof createGameManagementService>,
): { status: number; result: ServiceResult<unknown> } {
  const rejected = rejectScheduleQuery(readQuery(request));
  if (rejected !== null && !rejected.ok) {
    return { status: statusForError(rejected.code), result: rejected };
  }
  const daily = games.dailySchedule();
  return { status: daily.ok ? 200 : statusForError(daily.code), result: daily };
}

function readPublicSeason(
  request: IncomingMessage,
  games: ReturnType<typeof createGameManagementService>,
): { status: number; result: ServiceResult<unknown> } {
  const rejected = rejectScheduleQuery(readQuery(request));
  if (rejected !== null && !rejected.ok) {
    return { status: statusForError(rejected.code), result: rejected };
  }
  const season = games.seasonStatus();
  return { status: season.ok ? 200 : statusForError(season.code), result: season };
}

async function readPlayerCatalogue(
  request: IncomingMessage,
  playerCatalogue: ReturnType<typeof createPlayerCatalogueService>,
  players: PlayerIdentityService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireActor(request, players, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const params = queryParams(request);
  const query: Record<string, string> = {};
  let limit: number | undefined;
  let cursor: string | null = null;
  for (const key of params.keys()) {
    if (key === "limit") {
      const limitText = params.get("limit") ?? "";
      if (!/^(?:[1-9]|[1-9][0-9]|100)$/.test(limitText)) {
        return invalid();
      }
      limit = Number(limitText);
      continue;
    }
    if (key === "cursor") {
      const value = params.get("cursor") ?? "";
      if (value.length === 0 || value.length > 1024) {
        return invalid();
      }
      cursor = value;
      continue;
    }
    query[key] = params.get(key) ?? "";
  }
  const listed = await playerCatalogue.list(query, { limit, cursor });
  return { status: listed.ok ? 200 : statusForError(listed.code), result: listed };
}

async function readLeaderboard(
  request: IncomingMessage,
  players: PlayerIdentityService,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  scope: "world" | "country",
  countryCode: string | null,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireActor(request, players, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const boards = createLeaderboardService();
  const read =
    scope === "world"
      ? boards.world(readQuery(request))
      : boards.country(countryCode ?? "", readQuery(request));
  return { status: read.ok ? 200 : statusForError(read.code), result: read };
}

function rejectScheduleQuery(
  query: Readonly<Record<string, string | undefined>>,
): ServiceResult<never> | null {
  for (const key of Object.keys(query)) {
    if (key === "playerId" || key === "guestId" || key === "role") {
      return serviceError("client_identity_rejected", "The server assigns identity.");
    }
    if (key === "date" || key === "startsAt" || key === "endsAt" || key === "at") {
      return serviceError("client_clock_rejected", "The server clock is UTC.");
    }
    if (key === "points" || key === "score" || key === "finalScore" || key === "rank") {
      return serviceError("client_score_rejected", "The server scores the attempt.");
    }
    if (
      key === "seasonId" ||
      key === "assignmentId" ||
      key === "difficulty" ||
      key === "challengeId" ||
      key === "challengeVersion" ||
      key === "version"
    ) {
      return serviceError("validation_error", "The request is not valid.");
    }
    return serviceError("validation_error", "The request is not valid.");
  }
  return null;
}

async function readGameLedger(
  request: IncomingMessage,
  games: ReturnType<typeof createGameManagementService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const query = readQuery(request);
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const award = await games.ledger(actor.data, query);
  return { status: award.ok ? 200 : statusForError(award.code), result: award };
}

async function listAchievementDefinitions(
  request: IncomingMessage,
  achievements: ReturnType<typeof createAchievementManagementService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const listed = achievements.definitions(actor.data, readQuery(request));
  return { status: listed.ok ? 200 : statusForError(listed.code), result: listed };
}

async function readAchievementDefinition(
  request: IncomingMessage,
  achievements: ReturnType<typeof createAchievementManagementService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  definitionId: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const definition = achievements.definition(actor.data, definitionId);
  return { status: definition.ok ? 200 : statusForError(definition.code), result: definition };
}

async function listAchievementAwards(
  request: IncomingMessage,
  achievements: ReturnType<typeof createAchievementManagementService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const listed = await achievements.awards(actor.data, readQuery(request));
  return { status: listed.ok ? 200 : statusForError(listed.code), result: listed };
}

async function readPlatform(
  request: IncomingMessage,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const snapshot = createPlatformService().snapshot(actor.data, readQuery(request));
  return { status: snapshot.ok ? 200 : statusForError(snapshot.code), result: snapshot };
}

async function rejectPlatform(
  request: IncomingMessage,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const prepared = await readAdminBody(request);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const rejected = createPlatformService().mutate(actor.data, prepared.value);
  return { status: rejected.ok ? 200 : statusForError(rejected.code), result: rejected };
}

async function readAudit(
  request: IncomingMessage,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const snapshot = createAuditReadService().snapshot(actor.data, readQuery(request));
  return { status: snapshot.ok ? 200 : statusForError(snapshot.code), result: snapshot };
}

async function rejectAudit(
  request: IncomingMessage,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const prepared = await readAdminBody(request);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const rejected = createAuditReadService().mutate(actor.data, prepared.value);
  return { status: rejected.ok ? 200 : statusForError(rejected.code), result: rejected };
}

async function readDlq(
  request: IncomingMessage,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const snapshot = createDlqService().snapshot(actor.data, readQuery(request));
  return { status: snapshot.ok ? 200 : statusForError(snapshot.code), result: snapshot };
}

async function rejectDlq(
  request: IncomingMessage,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const prepared = await readAdminBody(request);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const rejected = createDlqService().override(actor.data, prepared.value);
  return { status: rejected.ok ? 200 : statusForError(rejected.code), result: rejected };
}

async function readOperations(
  request: IncomingMessage,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const snapshot = createOperationsService().snapshot(actor.data, readQuery(request));
  return { status: snapshot.ok ? 200 : statusForError(snapshot.code), result: snapshot };
}

async function rejectOperations(
  request: IncomingMessage,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const prepared = await readAdminBody(request);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const rejected = createOperationsService().act(actor.data, prepared.value);
  if (!rejected.ok) {
    return { status: statusForError(rejected.code), result: rejected };
  }
  return {
    status: 404,
    result: serviceError("not_found", "No operational action is registered."),
  };
}

async function readAchievementMastery(
  request: IncomingMessage,
  achievements: ReturnType<typeof createAchievementManagementService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const mastery = achievements.mastery(actor.data, readQuery(request));
  return { status: mastery.ok ? 200 : statusForError(mastery.code), result: mastery };
}

async function listAdminPlayers(
  request: IncomingMessage,
  playerAdmin: ReturnType<typeof createPlayerAdministrationService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const listed = await playerAdmin.directory(actor.data, readQuery(request));
  return { status: listed.ok ? 200 : statusForError(listed.code), result: listed };
}

async function readAdminPlayer(
  request: IncomingMessage,
  playerAdmin: ReturnType<typeof createPlayerAdministrationService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  playerId: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const detail = await playerAdmin.player(actor.data, playerId, readQuery(request));
  return { status: detail.ok ? 200 : statusForError(detail.code), result: detail };
}

async function readPlayerSection(
  request: IncomingMessage,
  playerAdmin: ReturnType<typeof createPlayerAdministrationService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  playerId: string,
  section: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const query = readQuery(request);
  const listed =
    section === "devices"
      ? await playerAdmin.devices(actor.data, playerId, query)
      : section === "awards"
        ? await playerAdmin.awards(actor.data, playerId, query)
        : section === "reports"
          ? await playerAdmin.reports(actor.data, playerId, query)
          : await playerAdmin.appeals(actor.data, playerId, query);
  return { status: listed.ok ? 200 : statusForError(listed.code), result: listed };
}

async function closeAchievementMastery(
  request: IncomingMessage,
  achievements: ReturnType<typeof createAchievementManagementService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const prepared = await readAdminBody(request);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const result = achievements.recalculate(actor.data, prepared.value);
  return { status: result.ok ? 200 : statusForError(result.code), result };
}

async function closeGameOperation(
  request: IncomingMessage,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  run: (
    actor: { readonly subject: string; readonly role: AdminRole },
    body: unknown,
  ) => ServiceResult<unknown>,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const prepared = await readAdminBody(request);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const result = run(actor.data, prepared.value);
  return { status: result.ok ? 200 : statusForError(result.code), result };
}

function readGamePage(request: IncomingMessage): ServiceResult<{
  readonly query: { readonly status?: string; readonly zone?: string; readonly q?: string };
  readonly page: { readonly limit?: number; readonly cursor?: string | null };
}> {
  const params = queryParams(request);
  for (const key of params.keys()) {
    if (key !== "limit" && key !== "cursor" && key !== "status" && key !== "zone" && key !== "q") {
      return serviceError("validation_error", "The request is not valid.");
    }
  }
  const limitText = params.get("limit");
  let limit: number | undefined;
  if (limitText !== null) {
    if (!/^(?:[1-9]|[1-9][0-9]|100)$/.test(limitText)) {
      return serviceError("validation_error", "The request is not valid.");
    }
    limit = Number(limitText);
  }
  const cursor = params.get("cursor");
  if (cursor !== null && (cursor.length === 0 || cursor.length > 80)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  return {
    ok: true,
    data: {
      query: {
        status: params.get("status") ?? undefined,
        zone: params.get("zone") ?? undefined,
        q: params.get("q") ?? undefined,
      },
      page: { limit, cursor },
    },
  };
}

function readQuery(request: IncomingMessage): Record<string, string> {
  const params = queryParams(request);
  const query: Record<string, string> = {};
  for (const [key, value] of params.entries()) {
    query[key] = value;
  }
  return query;
}

function queryParams(request: IncomingMessage): URLSearchParams {
  const queryText = request.url?.includes("?") ? (request.url.split("?")[1] ?? "") : "";
  return new URLSearchParams(queryText);
}

async function listAdminContent(
  request: IncomingMessage,
  contentStudio: ReturnType<typeof createContentStudioService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const page = readContentPage(request);
  if (!page.ok) {
    return { status: statusForError(page.code), result: page };
  }
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const listed = await contentStudio.list(actor.data, page.data.query, page.data.page);
  return { status: listed.ok ? 200 : statusForError(listed.code), result: listed };
}

async function createAdminContent(
  request: IncomingMessage,
  contentStudio: ReturnType<typeof createContentStudioService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  return mutateAdminContent(request, verifier, deviceSessions, (actor, body) =>
    contentStudio.create(actor, body),
  );
}

async function readAdminContent(
  request: IncomingMessage,
  contentStudio: ReturnType<typeof createContentStudioService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  contentId: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const record = await contentStudio.get(actor.data, contentId);
  return { status: record.ok ? 200 : statusForError(record.code), result: record };
}

async function readAdminContentVersions(
  request: IncomingMessage,
  contentStudio: ReturnType<typeof createContentStudioService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  contentId: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const versions = await contentStudio.versions(actor.data, contentId);
  return { status: versions.ok ? 200 : statusForError(versions.code), result: versions };
}

async function saveAdminContent(
  request: IncomingMessage,
  contentStudio: ReturnType<typeof createContentStudioService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  contentId: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  return mutateAdminContent(request, verifier, deviceSessions, (actor, body) =>
    contentStudio.save(actor, contentId, body),
  );
}

async function openAdminContentVersion(
  request: IncomingMessage,
  contentStudio: ReturnType<typeof createContentStudioService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  contentId: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  return mutateAdminContent(request, verifier, deviceSessions, (actor, body) =>
    contentStudio.openVersion(actor, contentId, body),
  );
}

async function receiveAdminAsset(
  request: IncomingMessage,
  contentStudio: ReturnType<typeof createContentStudioService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  contentId: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  return mutateAdminContent(request, verifier, deviceSessions, (actor, body) =>
    contentStudio.receiveAsset(actor, contentId, body),
  );
}

function mediaFromEnvironment() {
  const bucket = process.env.BRAINARENA_MEDIA_BUCKET?.trim();
  const cdnUrl = process.env.BRAINARENA_MEDIA_CDN_URL?.trim();
  const region = process.env.BRAINARENA_AWS_REGION?.trim();
  if (bucket === undefined || bucket.length === 0 || cdnUrl === undefined || cdnUrl.length === 0) {
    return undefined;
  }
  return createS3MediaStore({
    bucket,
    cdnUrl,
    region: region === undefined || region.length === 0 ? "us-east-1" : region,
  });
}

async function actOnAdminContent(
  request: IncomingMessage,
  contentStudio: ReturnType<typeof createContentStudioService>,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  contentId: string,
  action: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  return mutateAdminContent(request, verifier, deviceSessions, (actor, body) => {
    if (action === "submit") {
      return contentStudio.submit(actor, contentId, body);
    }
    if (action === "approve") {
      return contentStudio.approve(actor, contentId, body);
    }
    if (action === "reject") {
      return contentStudio.reject(actor, contentId, body);
    }
    if (action === "publish") {
      return contentStudio.publish(actor, contentId, body);
    }
    return Promise.resolve(serviceError("validation_error", "The request is not valid."));
  });
}

async function mutateAdminContent(
  request: IncomingMessage,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
  run: (
    actor: { readonly subject: string; readonly role: AdminRole },
    body: unknown,
  ) => Promise<ServiceResult<unknown>>,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const prepared = await readAdminBody(request);
  if (!prepared.ok) {
    return prepared.failure;
  }
  const actor = await requireAdmin(request, verifier, deviceSessions);
  if (!actor.ok) {
    return { status: statusForError(actor.code), result: actor };
  }
  const result = await run(actor.data, prepared.value);
  const path = request.url?.split("?")[0] ?? "";
  const created = path === "/admin/content" || path.endsWith("/versions");
  return {
    status: result.ok ? (created ? 201 : 200) : statusForError(result.code),
    result,
  };
}

function readContentPage(request: IncomingMessage): ServiceResult<{
  readonly query: { readonly status?: string; readonly zone?: string; readonly q?: string };
  readonly page: { readonly limit?: number; readonly cursor?: string | null };
}> {
  const queryText = request.url?.includes("?") ? (request.url.split("?")[1] ?? "") : "";
  const params = new URLSearchParams(queryText);
  for (const key of params.keys()) {
    if (key !== "limit" && key !== "cursor" && key !== "status" && key !== "zone" && key !== "q") {
      return serviceError("validation_error", "The request is not valid.");
    }
  }
  const limitText = params.get("limit");
  let limit: number | undefined;
  if (limitText !== null) {
    if (!/^(?:[1-9]|[1-9][0-9]|100)$/.test(limitText)) {
      return serviceError("validation_error", "The request is not valid.");
    }
    limit = Number(limitText);
  }
  const cursor = params.get("cursor");
  if (cursor !== null && (cursor.length === 0 || cursor.length > 80)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const status = params.get("status") ?? undefined;
  const zone = params.get("zone") ?? undefined;
  const q = params.get("q") ?? undefined;
  return { ok: true, data: { query: { status, zone, q }, page: { limit, cursor } } };
}

async function requireAdmin(
  request: IncomingMessage,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<
  ServiceResult<{
    readonly subject: string;
    readonly username: string | null;
    readonly role: AdminRole;
  }>
> {
  const presented = presentedCredential(request);
  if (presented.kind !== "bearer") {
    return serviceError("unauthenticated", "A verified access token is required.");
  }
  const verified = await verifier.verify(presented.token);
  if (!verified.ok) {
    return serviceError("unauthenticated", accessTokenFailureMessage(verified.reason));
  }
  const admitted = await deviceSessions.admit(identityFrom(verified.token));
  if (!admitted.ok) {
    return admitted;
  }
  const role = resolveAdminRole(verified.token.groups);
  if (!role.ok) {
    return role;
  }
  return {
    ok: true,
    data: { subject: verified.token.subject, username: verified.token.username, role: role.data },
  };
}

async function readAdminBody(
  request: IncomingMessage,
): Promise<
  | { ok: true; value: unknown }
  | { ok: false; failure: { status: number; result: ServiceResult<unknown> } }
> {
  const body = await readBody(request);
  if (!body.ok) {
    return { ok: false, failure: jsonFailure(body) };
  }
  const untrusted = rejectUntrusted(body.value);
  if (untrusted !== null) {
    return { ok: false, failure: { status: statusForError(untrusted.code), result: untrusted } };
  }
  return { ok: true, value: body.value };
}

async function listDeviceSessions(
  request: IncomingMessage,
  deviceSessions: DeviceSessionService,
  verifier: AccessTokenVerifier,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const page = readSessionPage(request);
  if (!page.ok) {
    return { status: statusForError(page.code), result: page };
  }
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const listed = await deviceSessions.list(identity.data, page.data);
  return { status: listed.ok ? 200 : statusForError(listed.code), result: listed };
}

async function currentDeviceSession(
  request: IncomingMessage,
  deviceSessions: DeviceSessionService,
  verifier: AccessTokenVerifier,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const identity = await requireVerified(request, verifier, deviceSessions);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const current = await deviceSessions.current(identity.data);
  return { status: current.ok ? 200 : statusForError(current.code), result: current };
}

async function revokeDeviceSession(
  request: IncomingMessage,
  deviceSessions: DeviceSessionService,
  verifier: AccessTokenVerifier,
  sessionId: string,
): Promise<{ status: number; result: ServiceResult<unknown> }> {
  const body = await readRecord(request);
  if (!body.ok) {
    return body.failure;
  }
  const identity = await verifyAccess(request, verifier);
  if (!identity.ok) {
    return { status: statusForError(identity.code), result: identity };
  }
  const revoked = await deviceSessions.revoke({
    identity: identity.data,
    sessionId,
    untrusted: body.value,
  });
  return { status: revoked.ok ? 200 : statusForError(revoked.code), result: revoked };
}

function readSessionPage(request: IncomingMessage): ServiceResult<{
  readonly limit?: number;
  readonly cursor?: string | null;
}> {
  const query = request.url?.includes("?") ? (request.url.split("?")[1] ?? "") : "";
  const params = new URLSearchParams(query);
  for (const key of params.keys()) {
    if (key !== "limit" && key !== "cursor") {
      return serviceError("validation_error", "The request is not valid.");
    }
  }
  const limitText = params.get("limit");
  let limit: number | undefined;
  if (limitText !== null) {
    if (!/^(?:[1-9]|[1-9][0-9]|100)$/.test(limitText)) {
      return serviceError("validation_error", "The request is not valid.");
    }
    limit = Number(limitText);
  }
  const cursor = params.get("cursor");
  if (cursor !== null && (cursor.length === 0 || cursor.length > 1024)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  return { ok: true, data: { limit, cursor } };
}

async function requireVerified(
  request: IncomingMessage,
  verifier: AccessTokenVerifier,
  deviceSessions: DeviceSessionService,
): Promise<ServiceResult<VerifiedPlayerIdentity>> {
  const identity = await verifyAccess(request, verifier);
  if (!identity.ok) {
    return identity;
  }
  const admitted = await deviceSessions.admit(identity.data);
  if (!admitted.ok) {
    return admitted;
  }
  return identity;
}

async function verifyAccess(
  request: IncomingMessage,
  verifier: AccessTokenVerifier,
): Promise<ServiceResult<VerifiedPlayerIdentity>> {
  const presented = presentedCredential(request);
  if (presented.kind !== "bearer") {
    return serviceError("unauthenticated", "A Cognito access token is required.");
  }
  const verified = await verifier.verify(presented.token);
  if (!verified.ok) {
    return serviceError("unauthenticated", accessTokenFailureMessage(verified.reason));
  }
  return { ok: true, data: identityFrom(verified.token) };
}

function identityFrom(token: VerifiedAccessToken): VerifiedPlayerIdentity {
  return {
    subject: token.subject,
    email: token.email,
    emailVerified: token.emailVerified,
    originJti: token.originJti,
  };
}

function defaultPlayerDirectory(): PlayerDirectory | null {
  const config = readCognitoConfig(process.env);
  return config === null ? null : createCognitoUserPoolDirectory(config);
}

function defaultVerifier(clock: Clock): AccessTokenVerifier {
  const config = readCognitoConfig(process.env);
  return createCognitoAccessTokenVerifier({
    config,
    jwks:
      config === null
        ? {
            async keys() {
              return [];
            },
          }
        : createCognitoJwksSource(config),
    clock,
  });
}

function idempotencyKey(request: IncomingMessage): ServiceResult<string> {
  const header = headerValue(request, "idempotency-key");
  const parsed = idempotencySchema.safeParse({ idempotencyKey: header ?? "" });
  if (!parsed.success) {
    return serviceError("validation_error", "Idempotency-Key is required.");
  }
  return { ok: true, data: parsed.data.idempotencyKey };
}

function rejectAuthIdentity(value: unknown): ReturnType<typeof serviceError> | null {
  if (!isRecord(value)) {
    return null;
  }
  if (
    "role" in value ||
    "playerId" in value ||
    "guestId" in value ||
    "id" in value ||
    "sub" in value ||
    "subject" in value ||
    "emailVerified" in value ||
    "groups" in value ||
    "finalScore" in value ||
    "score" in value ||
    "rankedAward" in value
  ) {
    return serviceError("client_identity_rejected", "The server assigns identity and expiry.");
  }
  return null;
}

function rejectUntrusted(value: unknown): ReturnType<typeof serviceError> | null {
  if (!isRecord(value)) {
    return null;
  }
  if ("finalScore" in value || "score" in value || "rankedAward" in value || "correct" in value) {
    return serviceError("client_score_rejected", "The server scores the attempt.");
  }
  if ("graceEndsAt" in value || "deadline" in value || "deletedAt" in value) {
    return serviceError("client_clock_rejected", "The server sets deletion time.");
  }
  if (
    "role" in value ||
    "playerId" in value ||
    "guestId" in value ||
    "id" in value ||
    "sub" in value ||
    "subject" in value ||
    "email" in value ||
    "emailVerified" in value ||
    "groups" in value ||
    "cognito" in value ||
    "username" in value ||
    "token" in value ||
    "tokenExpiresAt" in value ||
    "expiresAt" in value
  ) {
    return serviceError("client_identity_rejected", "The server assigns identity and expiry.");
  }
  return null;
}

async function readBody(
  request: IncomingMessage,
): Promise<{ ok: true; value: unknown } | { ok: false; code: ApiErrorCode; message: string }> {
  try {
    return { ok: true, value: await readJson(request) };
  } catch {
    return { ok: false, code: "validation_error", message: "The request body is not valid JSON." };
  }
}

function jsonFailure(result: { code: ApiErrorCode; message: string }) {
  return {
    status: statusForError(result.code),
    result: serviceError(result.code, result.message),
  };
}

function invalid() {
  return {
    status: 400,
    result: serviceError("validation_error", "The request is not valid."),
  };
}

function unauthenticated(message: string) {
  return {
    status: 401,
    result: serviceError("unauthenticated", message),
  };
}

function writeResult(
  response: ServerResponse,
  status: number,
  result: ServiceResult<unknown>,
): void {
  if (!result.ok) {
    const failure: ApiFailure = {
      ok: false,
      error: { code: result.code, message: result.message },
    };
    writeJson(response, status, failure);
    return;
  }
  writeJson(response, status, { ok: true, data: result.data });
}
