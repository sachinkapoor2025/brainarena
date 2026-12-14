import type {
  AccountState,
  AiHelperPreferences,
  AiHelperUpdateRequest,
  NotificationPreferences,
  NotificationUpdateRequest,
  PlayerProfileResponse,
  PrivacyPreferences,
  PrivacyUpdateRequest,
  ProfileUpdateRequest,
  QuietHours,
  RegisteredPlayer,
} from "@brainarena/shared-types";
import { aiHelperUpdateSchema, notificationUpdateSchema } from "@brainarena/shared-validation";
import { recordAudit } from "../audit/record.js";
import type { Clock } from "../clock.js";
import { requestHash } from "../clock.js";
import type { VerifiedPlayerIdentity } from "../identity/player-identity-service.js";
import { claimIdempotency } from "../idempotency-gate.js";
import type {
  AuditRepository,
  DeletionRepository,
  IdempotencyRepository,
  PlayerRepository,
} from "../repositories.js";
import { isPersistenceConflict } from "../persistence-error.js";
import { serviceError, type ServiceResult } from "../result.js";
import { transitionAccount } from "./account-lifecycle.js";
import type { DeletionPolicy } from "./deletion-policy.js";

export interface PlayerAccountServiceDeps {
  readonly players: PlayerRepository;
  readonly deletion: DeletionRepository;
  readonly idempotency: IdempotencyRepository;
  readonly audit: AuditRepository;
  readonly clock: Clock;
  readonly policy: DeletionPolicy;
}

const protectedFields = [
  "role",
  "playerId",
  "guestId",
  "id",
  "sub",
  "subject",
  "email",
  "emailVerified",
  "groups",
  "cognito",
  "username",
  "token",
  "status",
  "kind",
  "provider",
  "countryCode",
  "ageCategory",
  "createdAt",
  "updatedAt",
  "score",
  "finalScore",
  "rankedAward",
  "achievements",
] as const;

export function accountFieldRejection(
  body: Readonly<Record<string, unknown>>,
): ReturnType<typeof serviceError> | null {
  return protectedField(body) ?? clientClock(body);
}

function rejectAccountFields(
  body: Readonly<Record<string, unknown>>,
  allowed: readonly string[],
): ReturnType<typeof serviceError> | null {
  const rejected = accountFieldRejection(body);
  if (rejected !== null) {
    return rejected;
  }
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) {
      return serviceError("validation_error", "The request is not valid.");
    }
  }
  return null;
}

export function createPlayerAccountService(deps: PlayerAccountServiceDeps) {
  return {
    updateProfile(input: {
      readonly identity: VerifiedPlayerIdentity;
      readonly request: ProfileUpdateRequest;
      readonly untrusted: Readonly<Record<string, unknown>>;
    }): Promise<ServiceResult<PlayerProfileResponse>> {
      return updateProfile(deps, input);
    },
    privacy(identity: VerifiedPlayerIdentity): Promise<ServiceResult<PrivacyPreferences>> {
      return readPrivacy(deps, identity);
    },
    updatePrivacy(input: {
      readonly identity: VerifiedPlayerIdentity;
      readonly request: PrivacyUpdateRequest;
      readonly untrusted: Readonly<Record<string, unknown>>;
    }): Promise<ServiceResult<PrivacyPreferences>> {
      return updatePrivacy(deps, input);
    },
    aiPreferences(identity: VerifiedPlayerIdentity): Promise<ServiceResult<AiHelperPreferences>> {
      return readAiPreferences(deps, identity);
    },
    updateAiPreferences(input: {
      readonly identity: VerifiedPlayerIdentity;
      readonly request: AiHelperUpdateRequest;
      readonly untrusted: Readonly<Record<string, unknown>>;
    }): Promise<ServiceResult<AiHelperPreferences>> {
      return updateAiPreferences(deps, input);
    },
    notificationPreferences(
      identity: VerifiedPlayerIdentity,
    ): Promise<ServiceResult<NotificationPreferences>> {
      return readNotificationPreferences(deps, identity);
    },
    updateNotificationPreferences(input: {
      readonly identity: VerifiedPlayerIdentity;
      readonly request: NotificationUpdateRequest;
      readonly untrusted: Readonly<Record<string, unknown>>;
    }): Promise<ServiceResult<NotificationPreferences>> {
      return updateNotificationPreferences(deps, input);
    },
    requestDeletion(input: {
      readonly identity: VerifiedPlayerIdentity;
      readonly idempotencyKey: string;
      readonly untrusted: Readonly<Record<string, unknown>>;
    }): Promise<ServiceResult<AccountState>> {
      return requestDeletion(deps, input);
    },
    currentDeletion(identity: VerifiedPlayerIdentity): Promise<ServiceResult<AccountState>> {
      return currentDeletion(deps, identity);
    },
    cancelDeletion(input: {
      readonly identity: VerifiedPlayerIdentity;
      readonly untrusted: Readonly<Record<string, unknown>>;
    }): Promise<ServiceResult<AccountState>> {
      return cancelDeletion(deps, input);
    },
  };
}

export type PlayerAccountService = ReturnType<typeof createPlayerAccountService>;

async function updateProfile(
  deps: PlayerAccountServiceDeps,
  input: {
    readonly identity: VerifiedPlayerIdentity;
    readonly request: ProfileUpdateRequest;
    readonly untrusted: Readonly<Record<string, unknown>>;
  },
): Promise<ServiceResult<PlayerProfileResponse>> {
  const rejected = rejectAccountFields(input.untrusted, ["displayName"]);
  if (rejected !== null) {
    return rejected;
  }
  const player = await mutablePlayer(deps, input.identity);
  if (!player.ok) {
    return player;
  }
  const next: RegisteredPlayer = { ...player.data, displayName: input.request.displayName };
  try {
    await deps.players.save(next);
  } catch (error) {
    if (isPersistenceConflict(error, "revision_conflict")) {
      return serviceError("conflict", "The profile was updated by another request.");
    }
    throw error;
  }
  await writeAudit(deps, "player_profile_updated", next.playerId);
  return { ok: true, data: toProfile(next) };
}

async function readPrivacy(
  deps: PlayerAccountServiceDeps,
  identity: VerifiedPlayerIdentity,
): Promise<ServiceResult<PrivacyPreferences>> {
  const player = await existingPlayer(deps, identity);
  if (!player.ok) {
    return player;
  }
  return { ok: true, data: player.data.privacy };
}

async function updatePrivacy(
  deps: PlayerAccountServiceDeps,
  input: {
    readonly identity: VerifiedPlayerIdentity;
    readonly request: PrivacyUpdateRequest;
    readonly untrusted: Readonly<Record<string, unknown>>;
  },
): Promise<ServiceResult<PrivacyPreferences>> {
  const rejected = rejectAccountFields(input.untrusted, [
    "worldLeaderboardVisibility",
    "showRegisteredCountry",
    "spoilerFreeShareCards",
  ]);
  if (rejected !== null) {
    return rejected;
  }
  const player = await mutablePlayer(deps, input.identity);
  if (!player.ok) {
    return player;
  }
  const privacy: PrivacyPreferences = {
    worldLeaderboardVisibility: input.request.worldLeaderboardVisibility,
    showRegisteredCountry: input.request.showRegisteredCountry,
    spoilerFreeShareCards: input.request.spoilerFreeShareCards,
  };
  const next: RegisteredPlayer = { ...player.data, privacy };
  try {
    await deps.players.save(next);
  } catch (error) {
    if (isPersistenceConflict(error, "revision_conflict")) {
      return serviceError("conflict", "The profile was updated by another request.");
    }
    throw error;
  }
  await writeAudit(deps, "player_privacy_updated", next.playerId);
  return { ok: true, data: privacy };
}

async function readAiPreferences(
  deps: PlayerAccountServiceDeps,
  identity: VerifiedPlayerIdentity,
): Promise<ServiceResult<AiHelperPreferences>> {
  const player = await existingPlayer(deps, identity);
  if (!player.ok) {
    return player;
  }
  return { ok: true, data: player.data.aiHelper };
}

async function updateAiPreferences(
  deps: PlayerAccountServiceDeps,
  input: {
    readonly identity: VerifiedPlayerIdentity;
    readonly request: AiHelperUpdateRequest;
    readonly untrusted: Readonly<Record<string, unknown>>;
  },
): Promise<ServiceResult<AiHelperPreferences>> {
  const rejected = preferenceRejection(input.untrusted, [
    "nudges",
    "postCaseExplanation",
    "strictSolo",
  ]);
  if (rejected !== null) {
    return rejected;
  }
  const parsed = aiHelperUpdateSchema.safeParse(input.untrusted);
  if (!parsed.success) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const player = await mutablePlayer(deps, input.identity);
  if (!player.ok) {
    return player;
  }
  const aiHelper: AiHelperPreferences = {
    nudges: parsed.data.nudges ?? player.data.aiHelper.nudges,
    postCaseExplanation:
      parsed.data.postCaseExplanation ?? player.data.aiHelper.postCaseExplanation,
    strictSolo: parsed.data.strictSolo ?? player.data.aiHelper.strictSolo,
  };
  if (sameAi(aiHelper, player.data.aiHelper)) {
    return { ok: true, data: player.data.aiHelper };
  }
  const next: RegisteredPlayer = { ...player.data, aiHelper };
  const saved = await savePlayer(deps, next);
  if (!saved.ok) {
    return saved;
  }
  await writeAudit(deps, "player_ai_preferences_updated", next.playerId);
  return { ok: true, data: aiHelper };
}

async function readNotificationPreferences(
  deps: PlayerAccountServiceDeps,
  identity: VerifiedPlayerIdentity,
): Promise<ServiceResult<NotificationPreferences>> {
  const player = await existingPlayer(deps, identity);
  if (!player.ok) {
    return player;
  }
  return { ok: true, data: player.data.notifications };
}

async function updateNotificationPreferences(
  deps: PlayerAccountServiceDeps,
  input: {
    readonly identity: VerifiedPlayerIdentity;
    readonly request: NotificationUpdateRequest;
    readonly untrusted: Readonly<Record<string, unknown>>;
  },
): Promise<ServiceResult<NotificationPreferences>> {
  const rejected = preferenceRejection(input.untrusted, [
    "dailyCase",
    "engagement",
    "promotionalEmail",
    "quietHours",
  ]);
  if (rejected !== null) {
    return rejected;
  }
  const parsed = notificationUpdateSchema.safeParse(input.untrusted);
  if (!parsed.success) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const player = await mutablePlayer(deps, input.identity);
  if (!player.ok) {
    return player;
  }
  const current = player.data.notifications;
  const quietHours: QuietHours = {
    enabled: parsed.data.quietHours?.enabled ?? current.quietHours.enabled,
    start: parsed.data.quietHours?.start ?? current.quietHours.start,
    end: parsed.data.quietHours?.end ?? current.quietHours.end,
    timeZone: parsed.data.quietHours?.timeZone ?? current.quietHours.timeZone,
  };
  const notifications: NotificationPreferences = {
    dailyCase: parsed.data.dailyCase ?? current.dailyCase,
    engagement: parsed.data.engagement ?? current.engagement,
    promotionalEmail: parsed.data.promotionalEmail ?? current.promotionalEmail,
    quietHours,
  };
  if (sameNotifications(notifications, current)) {
    return { ok: true, data: current };
  }
  const next: RegisteredPlayer = { ...player.data, notifications };
  const saved = await savePlayer(deps, next);
  if (!saved.ok) {
    return saved;
  }
  await writeAudit(deps, "player_notification_preferences_updated", next.playerId);
  return { ok: true, data: notifications };
}

async function requestDeletion(
  deps: PlayerAccountServiceDeps,
  input: {
    readonly identity: VerifiedPlayerIdentity;
    readonly idempotencyKey: string;
    readonly untrusted: Readonly<Record<string, unknown>>;
  },
): Promise<ServiceResult<AccountState>> {
  const rejected = rejectAccountFields(input.untrusted, ["confirmation", "idempotencyKey"]);
  if (rejected !== null) {
    return rejected;
  }
  const player = await existingPlayer(deps, input.identity);
  if (!player.ok) {
    return player;
  }
  const hash = requestHash("deletion_request", { playerId: player.data.playerId });
  const gate = await claimIdempotency(
    deps.idempotency,
    input.idempotencyKey,
    "deletion_request",
    hash,
  );
  if (gate.kind === "error") {
    return gate.error;
  }
  const account = await loadAccount(deps, player.data);
  if (gate.kind === "replay") {
    return { ok: true, data: replayDeletion(account, gate.record.responseRef) };
  }
  if (deps.policy.gracePeriodMs === null) {
    return serviceError("policy_unconfigured", "Deletion grace period is not configured.");
  }
  if (account.status === "deletion_grace") {
    return serviceError("conflict", "A deletion request is already active.");
  }
  const now = Date.parse(deps.clock.nowIso());
  if (Number.isNaN(now)) {
    return serviceError("validation_error", "The server clock is not valid.");
  }
  const graceEndsAt = new Date(now + deps.policy.gracePeriodMs).toISOString();
  const transitioned = transitionAccount(account, { type: "request_deletion", graceEndsAt });
  if (!transitioned.ok) {
    return serviceError(transitioned.code, "That account change is not valid.");
  }
  const recorded = recordAudit({
    action: "account_deletion_requested",
    actorId: player.data.playerId,
    clock: { source: "server", at: deps.clock.nowIso() },
  });
  try {
    await deps.deletion.commit({
      player: { ...player.data, status: transitioned.state.status },
      state: transitioned.state,
      idempotency: {
        key: input.idempotencyKey,
        operation: "deletion_request",
        requestHash: hash,
        responseRef: graceEndsAt,
      },
      audit: recorded.ok ? recorded.record : null,
    });
  } catch (error) {
    if (isPersistenceConflict(error, "deletion_finalized_blocked")) {
      return serviceError("account_unavailable", "This account is not available.");
    }
    if (
      isPersistenceConflict(error, "deletion_conflict") ||
      isPersistenceConflict(error, "revision_conflict")
    ) {
      const storedKey = await deps.idempotency.find(input.idempotencyKey);
      if (storedKey !== null && storedKey.requestHash === hash) {
        return {
          ok: true,
          data: replayDeletion(await loadAccount(deps, player.data), graceEndsAt),
        };
      }
      return serviceError("conflict", "A deletion request is already active.");
    }
    throw error;
  }
  return { ok: true, data: transitioned.state };
}

async function currentDeletion(
  deps: PlayerAccountServiceDeps,
  identity: VerifiedPlayerIdentity,
): Promise<ServiceResult<AccountState>> {
  const player = await existingPlayer(deps, identity);
  if (!player.ok) {
    return player;
  }
  const account = await loadAccount(deps, player.data);
  if (account.status !== "deletion_grace") {
    return serviceError("not_found", "There is no active deletion request.");
  }
  return { ok: true, data: account };
}

async function cancelDeletion(
  deps: PlayerAccountServiceDeps,
  input: {
    readonly identity: VerifiedPlayerIdentity;
    readonly untrusted: Readonly<Record<string, unknown>>;
  },
): Promise<ServiceResult<AccountState>> {
  const rejected = rejectAccountFields(input.untrusted, []);
  if (rejected !== null) {
    return rejected;
  }
  const player = await existingPlayer(deps, input.identity);
  if (!player.ok) {
    return player;
  }
  const account = await loadAccount(deps, player.data);
  if (account.status === "active" && account.graceEndsAt === null) {
    const stored = await deps.deletion.findByPlayer(player.data.playerId);
    if (stored === null) {
      return serviceError("invalid_transition", "That account change is not valid.");
    }
  }
  const transitioned = transitionAccount(account, { type: "cancel_deletion" });
  if (!transitioned.ok) {
    return serviceError(transitioned.code, "That account change is not valid.");
  }
  const changed = account.status !== transitioned.state.status;
  const recorded = changed
    ? recordAudit({
        action: "account_deletion_cancelled",
        actorId: player.data.playerId,
        clock: { source: "server", at: deps.clock.nowIso() },
      })
    : null;
  try {
    await deps.deletion.commit({
      player: { ...player.data, status: transitioned.state.status },
      state: transitioned.state,
      idempotency: null,
      audit: recorded !== null && recorded.ok ? recorded.record : null,
    });
  } catch (error) {
    if (!isPersistenceConflict(error)) {
      throw error;
    }
    if (error.persistenceCode === "deletion_finalized_blocked") {
      return serviceError("account_unavailable", "This account is not available.");
    }
    const current = await loadAccount(deps, player.data);
    if (
      current.status === transitioned.state.status &&
      current.graceEndsAt === transitioned.state.graceEndsAt
    ) {
      return { ok: true, data: current };
    }
    return serviceError("invalid_transition", "That account change is not valid.");
  }
  return { ok: true, data: transitioned.state };
}

function replayDeletion(account: AccountState, graceEndsAt: string): AccountState {
  if (account.status === "deletion_grace" && account.graceEndsAt === graceEndsAt) {
    return account;
  }
  return {
    status: "deletion_grace",
    graceEndsAt,
    publicProfileVisible: true,
    sessionsRevoked: false,
  };
}

async function loadAccount(
  deps: PlayerAccountServiceDeps,
  player: RegisteredPlayer,
): Promise<AccountState> {
  const stored = await deps.deletion.findByPlayer(player.playerId);
  if (stored !== null) {
    return stored;
  }
  return {
    status: player.status,
    graceEndsAt: null,
    publicProfileVisible: player.status !== "deleted",
    sessionsRevoked: false,
  };
}

async function existingPlayer(
  deps: PlayerAccountServiceDeps,
  identity: VerifiedPlayerIdentity,
): Promise<ServiceResult<RegisteredPlayer>> {
  const player = await deps.players.findByCognitoSubject(identity.subject);
  if (player === null) {
    return serviceError("not_found", "The registered player is unknown.");
  }
  if (player.status === "deleted") {
    return serviceError("account_unavailable", "This account is not available.");
  }
  return { ok: true, data: player };
}

async function mutablePlayer(
  deps: PlayerAccountServiceDeps,
  identity: VerifiedPlayerIdentity,
): Promise<ServiceResult<RegisteredPlayer>> {
  const player = await existingPlayer(deps, identity);
  if (!player.ok) {
    return player;
  }
  if (player.data.status === "suspended") {
    return serviceError("account_unavailable", "This account is not available.");
  }
  return player;
}

function protectedField(
  body: Readonly<Record<string, unknown>>,
): ReturnType<typeof serviceError> | null {
  for (const field of protectedFields) {
    if (field in body) {
      return serviceError("client_identity_rejected", "The server assigns identity and status.");
    }
  }
  return null;
}

const scheduleFields = ["scheduledAt", "sentAt", "notifiedAt", "timestamp"] as const;

export function preferenceScheduleRejection(
  body: Readonly<Record<string, unknown>>,
): ReturnType<typeof serviceError> | null {
  if (scheduleField(body) !== null) {
    return serviceError("client_clock_rejected", "The server does not accept a notification time.");
  }
  const quietHours = body.quietHours;
  if (isRecord(quietHours) && scheduleField(quietHours) !== null) {
    return serviceError("client_clock_rejected", "The server does not accept a notification time.");
  }
  return null;
}

function preferenceRejection(
  body: Readonly<Record<string, unknown>>,
  allowed: readonly string[],
): ReturnType<typeof serviceError> | null {
  const scheduled = preferenceScheduleRejection(body);
  if (scheduled !== null) {
    return scheduled;
  }
  const rejected = rejectAccountFields(body, allowed);
  if (rejected !== null) {
    return rejected;
  }
  const quietHours = body.quietHours;
  if (quietHours === undefined) {
    return null;
  }
  if (!isRecord(quietHours)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  for (const key of Object.keys(quietHours)) {
    if (!["enabled", "start", "end", "timeZone"].includes(key)) {
      return serviceError("validation_error", "The request is not valid.");
    }
  }
  return null;
}

function scheduleField(body: Readonly<Record<string, unknown>>): string | null {
  for (const field of scheduleFields) {
    if (field in body) {
      return field;
    }
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function savePlayer(
  deps: PlayerAccountServiceDeps,
  player: RegisteredPlayer,
): Promise<ServiceResult<RegisteredPlayer>> {
  try {
    await deps.players.save(player);
  } catch (error) {
    if (isPersistenceConflict(error, "revision_conflict")) {
      return serviceError("conflict", "The profile was updated by another request.");
    }
    throw error;
  }
  return { ok: true, data: player };
}

function sameAi(left: AiHelperPreferences, right: AiHelperPreferences): boolean {
  return (
    left.nudges === right.nudges &&
    left.postCaseExplanation === right.postCaseExplanation &&
    left.strictSolo === right.strictSolo
  );
}

function sameNotifications(left: NotificationPreferences, right: NotificationPreferences): boolean {
  return (
    left.dailyCase === right.dailyCase &&
    left.engagement === right.engagement &&
    left.promotionalEmail === right.promotionalEmail &&
    left.quietHours.enabled === right.quietHours.enabled &&
    left.quietHours.start === right.quietHours.start &&
    left.quietHours.end === right.quietHours.end &&
    left.quietHours.timeZone === right.quietHours.timeZone
  );
}

function clientClock(
  body: Readonly<Record<string, unknown>>,
): ReturnType<typeof serviceError> | null {
  if ("graceEndsAt" in body || "deadline" in body || "deletedAt" in body || "expiresAt" in body) {
    return serviceError("client_clock_rejected", "The server sets deletion time.");
  }
  return null;
}

function toProfile(player: RegisteredPlayer): PlayerProfileResponse {
  return {
    playerId: player.playerId,
    kind: "registered",
    displayName: player.displayName,
    ageCategory: player.ageCategory,
    countryCode: player.countryCode,
    emailVerified: player.emailVerified,
    status: player.status,
  };
}

async function writeAudit(
  deps: PlayerAccountServiceDeps,
  action: string,
  actorId: string,
): Promise<void> {
  const recorded = recordAudit({
    action,
    actorId,
    clock: { source: "server", at: deps.clock.nowIso() },
  });
  if (recorded.ok) {
    await deps.audit.append(recorded.record);
  }
}
