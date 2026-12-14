import type { PlayerDeviceSession } from "@brainarena/shared-types";
import { sessionRevokeSchema } from "@brainarena/shared-validation";
import { recordAudit } from "../audit/record.js";
import type { CognitoRefreshSessionPort } from "../../auth/cognito-refresh-revocation.js";
import type { Clock } from "../clock.js";
import type { VerifiedPlayerIdentity } from "../identity/player-identity-service.js";
import type { PushQueue } from "../notifications/push-queue.js";
import {
  mapProductEvent,
  securityJobId,
  securityPublicationKey,
} from "../notifications/product-notifications.js";
import { logInfo } from "../../logging/log.js";
import { registeredSessionExpired, REGISTERED_ABSOLUTE_MS } from "../identity/session-policy.js";
import { PersistenceConflictError, PersistenceRejectedError } from "../persistence-error.js";
import type {
  AuditRepository,
  DeviceSessionRepository,
  PageRequest,
  PageResult,
  PlayerRepository,
} from "../repositories.js";
import { serviceError, type ServiceResult } from "../result.js";

export interface DeviceSessionServiceDeps {
  readonly players: PlayerRepository;
  readonly devices: DeviceSessionRepository;
  readonly audit: AuditRepository;
  readonly clock: Clock;
  readonly cognito: CognitoRefreshSessionPort;
  readonly pushQueue?: PushQueue | null;
}

interface DeviceRuntime extends DeviceSessionServiceDeps {
  readonly pushQueue: PushQueue | null;
  readonly published: Set<string>;
}

const sessionIdPattern = /^[A-Za-z0-9_.:@+-]{1,128}$/;
const identityFields = [
  "playerId",
  "id",
  "origin_jti",
  "originJti",
  "jti",
  "sub",
  "subject",
  "role",
  "token",
  "accessToken",
  "refreshToken",
] as const;
const clockFields = [
  "createdAt",
  "lastActiveAt",
  "absoluteExpiresAt",
  "revokedAt",
  "iat",
  "exp",
  "timestamp",
] as const;

export function createDeviceSessionService(deps: DeviceSessionServiceDeps) {
  const runtime: DeviceRuntime = {
    ...deps,
    pushQueue: deps.pushQueue ?? null,
    published: new Set<string>(),
  };
  return {
    admit(identity: VerifiedPlayerIdentity): Promise<ServiceResult<PlayerDeviceSession | null>> {
      return admit(runtime, identity);
    },
    list(
      identity: VerifiedPlayerIdentity,
      page: PageRequest,
    ): Promise<ServiceResult<PageResult<PlayerDeviceSession>>> {
      return listSessions(runtime, identity, page);
    },
    current(identity: VerifiedPlayerIdentity): Promise<ServiceResult<PlayerDeviceSession>> {
      return currentSession(runtime, identity);
    },
    revoke(input: {
      readonly identity: VerifiedPlayerIdentity;
      readonly sessionId: string;
      readonly untrusted: Readonly<Record<string, unknown>>;
    }): Promise<ServiceResult<PlayerDeviceSession>> {
      return revokeSession(runtime, input);
    },
    cognitoRefreshConnected(): false {
      return deps.cognito.connected;
    },
  };
}

export type DeviceSessionService = ReturnType<typeof createDeviceSessionService>;

async function admit(
  deps: DeviceRuntime,
  identity: VerifiedPlayerIdentity,
): Promise<ServiceResult<PlayerDeviceSession | null>> {
  const originJti = identity.originJti;
  if (originJti === null || originJti === undefined) {
    return { ok: true, data: null };
  }
  const player = await deps.players.findByCognitoSubject(identity.subject);
  if (player === null) {
    return { ok: true, data: null };
  }
  const existing = await loadSession(deps, player.playerId, originJti);
  if (!existing.ok) {
    return existing;
  }
  if (existing.data !== null) {
    const usable = usableSession(existing.data, deps.clock.nowIso());
    if (!usable.ok) {
      return usable;
    }
  }
  if (player.status === "deleted") {
    return { ok: true, data: null };
  }
  if (existing.data === null) {
    return touchNew(deps, player.playerId, originJti);
  }
  return touchExisting(deps, existing.data);
}

async function listSessions(
  deps: DeviceRuntime,
  identity: VerifiedPlayerIdentity,
  page: PageRequest,
): Promise<ServiceResult<PageResult<PlayerDeviceSession>>> {
  const player = await readablePlayer(deps, identity);
  if (!player.ok) {
    return player;
  }
  try {
    return { ok: true, data: await deps.devices.listForPlayer(player.data.playerId, page) };
  } catch (error) {
    if (error instanceof PersistenceRejectedError) {
      return serviceError("validation_error", "The request is not valid.");
    }
    throw error;
  }
}

async function currentSession(
  deps: DeviceRuntime,
  identity: VerifiedPlayerIdentity,
): Promise<ServiceResult<PlayerDeviceSession>> {
  if (identity.originJti === null || identity.originJti === undefined) {
    return serviceError(
      "not_found",
      "This access token has no Cognito refresh-session identifier.",
    );
  }
  const admitted = await admit(deps, identity);
  if (!admitted.ok) {
    return admitted;
  }
  if (admitted.data === null) {
    const player = await readablePlayer(deps, identity);
    if (!player.ok) {
      return player;
    }
    return serviceError("not_found", "The device session is unknown.");
  }
  return { ok: true, data: admitted.data };
}

async function revokeSession(
  deps: DeviceRuntime,
  input: {
    readonly identity: VerifiedPlayerIdentity;
    readonly sessionId: string;
    readonly untrusted: Readonly<Record<string, unknown>>;
  },
): Promise<ServiceResult<PlayerDeviceSession>> {
  const rejected = revokeRejection(input.untrusted);
  if (rejected !== null) {
    return rejected;
  }
  if (!sessionIdPattern.test(input.sessionId)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const player = await readablePlayer(deps, input.identity);
  if (!player.ok) {
    return player;
  }
  const caller = await callerSession(deps, player.data.playerId, input.identity.originJti);
  if (!caller.ok) {
    return caller;
  }
  if (
    caller.data !== null &&
    caller.data.revokedAt !== null &&
    input.sessionId !== caller.data.id
  ) {
    return serviceError("unauthenticated", "This application session was revoked.");
  }
  if (
    caller.data !== null &&
    caller.data.revokedAt === null &&
    registeredSessionExpired(caller.data, deps.clock.nowIso()) &&
    input.sessionId !== caller.data.id
  ) {
    return serviceError("session_expired", "This application session is expired.");
  }
  const current = await loadSession(deps, player.data.playerId, input.sessionId);
  if (!current.ok) {
    return current;
  }
  if (current.data === null) {
    return serviceError("not_found", "The device session is unknown.");
  }
  if (current.data.revokedAt !== null) {
    return { ok: true, data: current.data };
  }
  const revokedAt = deps.clock.nowIso();
  let stored: Awaited<ReturnType<DeviceSessionRepository["revoke"]>>;
  try {
    stored = await deps.devices.revoke(player.data.playerId, input.sessionId, revokedAt);
  } catch (error) {
    if (error instanceof PersistenceConflictError) {
      const latest = await loadSession(deps, player.data.playerId, input.sessionId);
      if (!latest.ok) {
        return latest;
      }
      if (latest.data !== null && latest.data.revokedAt !== null) {
        return { ok: true, data: latest.data };
      }
      return serviceError("conflict", "The device session was updated by another request.");
    }
    throw error;
  }
  if (stored === null) {
    return serviceError("not_found", "The device session is unknown.");
  }
  if (stored.wrote) {
    await writeAudit(deps, stored.session.playerId);
  }
  return { ok: true, data: stored.session };
}

async function callerSession(
  deps: DeviceRuntime,
  playerId: string,
  originJti: string | null | undefined,
): Promise<ServiceResult<PlayerDeviceSession | null>> {
  if (originJti === null || originJti === undefined) {
    return { ok: true, data: null };
  }
  return loadSession(deps, playerId, originJti);
}

async function readablePlayer(deps: DeviceRuntime, identity: VerifiedPlayerIdentity) {
  const player = await deps.players.findByCognitoSubject(identity.subject);
  if (player === null) {
    return serviceError("not_found", "The registered player is unknown.");
  }
  if (player.status === "deleted") {
    return serviceError("account_unavailable", "This account is not available.");
  }
  return { ok: true as const, data: player };
}

async function touchNew(
  deps: DeviceRuntime,
  playerId: string,
  originJti: string,
): Promise<ServiceResult<PlayerDeviceSession>> {
  const now = deps.clock.nowIso();
  const session: PlayerDeviceSession = {
    id: originJti,
    playerId,
    createdAt: now,
    lastActiveAt: now,
    absoluteExpiresAt: new Date(Date.parse(now) + REGISTERED_ABSOLUTE_MS).toISOString(),
    revokedAt: null,
  };
  const publicationKey = securityPublicationKey(playerId, originJti);
  let created: boolean;
  try {
    created = (await deps.devices.commitCreated(session, publicationKey)) === "created";
  } catch (error) {
    if (!(error instanceof PersistenceConflictError)) {
      throw error;
    }
    return reloadSession(deps, playerId, originJti);
  }
  if (!created) {
    return reloadSession(deps, playerId, originJti);
  }
  if (deps.pushQueue === null) {
    logInfo("security_push_not_queued", {
      code: "not_configured",
      retryable: true,
      templateId: "security_alert",
    });
    return { ok: true, data: session };
  }
  await publishNewDevice(deps, session, publicationKey);
  return { ok: true, data: session };
}

async function touchExisting(
  deps: DeviceRuntime,
  session: PlayerDeviceSession,
): Promise<ServiceResult<PlayerDeviceSession>> {
  await recoverPublication(deps, session);
  const now = deps.clock.nowIso();
  if (session.lastActiveAt === now) {
    return { ok: true, data: session };
  }
  const next: PlayerDeviceSession = { ...session, lastActiveAt: now };
  try {
    await deps.devices.save(next);
  } catch (error) {
    if (!(error instanceof PersistenceConflictError)) {
      throw error;
    }
    const latest = await loadSession(deps, session.playerId, session.id);
    if (!latest.ok) {
      return latest;
    }
    if (latest.data === null) {
      return serviceError("not_found", "The device session is unknown.");
    }
    return usableSession(latest.data, deps.clock.nowIso());
  }
  return { ok: true, data: next };
}

async function reloadSession(
  deps: DeviceRuntime,
  playerId: string,
  originJti: string,
): Promise<ServiceResult<PlayerDeviceSession>> {
  const latest = await loadSession(deps, playerId, originJti);
  if (!latest.ok) {
    return latest;
  }
  if (latest.data === null) {
    return serviceError("conflict", "The device session was updated by another request.");
  }
  await recoverPublication(deps, latest.data);
  return usableSession(latest.data, deps.clock.nowIso());
}

async function publishNewDevice(
  deps: DeviceRuntime,
  session: PlayerDeviceSession,
  publicationKey: string,
): Promise<void> {
  const queue = deps.pushQueue;
  if (queue === null || deps.published.has(publicationKey)) {
    return;
  }
  const mapped = mapProductEvent({
    kind: "device_session_created",
    playerId: session.playerId,
    publicationKey,
    createdAt: session.createdAt,
    jobId: securityJobId(publicationKey),
  });
  if (mapped.channel !== "push") {
    return;
  }
  let queued: Awaited<ReturnType<PushQueue["enqueue"]>>;
  try {
    queued = await queue.enqueue(mapped.job);
  } catch {
    logInfo("security_push_not_queued", {
      code: "queue_unavailable",
      retryable: true,
      templateId: "security_alert",
    });
    return;
  }
  if (!queued.ok) {
    logInfo("security_push_not_queued", {
      code: queued.code,
      retryable: queued.retryable,
      templateId: "security_alert",
    });
    return;
  }
  try {
    await deps.devices.markPublicationQueued(session.playerId, publicationKey);
  } catch {
    logInfo("security_push_not_queued", {
      code: "queue_unavailable",
      retryable: true,
      templateId: "security_alert",
    });
    return;
  }
  deps.published.add(publicationKey);
  logInfo(queued.duplicate ? "security_push_duplicate" : "security_push_queued", {
    templateId: "security_alert",
  });
}

async function recoverPublication(
  deps: DeviceRuntime,
  session: PlayerDeviceSession,
): Promise<void> {
  if (deps.pushQueue === null) {
    return;
  }
  const publicationKey = securityPublicationKey(session.playerId, session.id);
  if (deps.published.has(publicationKey)) {
    return;
  }
  try {
    const state = await deps.devices.publication(session.playerId, publicationKey);
    if (state === "queued") {
      deps.published.add(publicationKey);
      return;
    }
    if (state === "pending") {
      await publishNewDevice(deps, session, publicationKey);
    }
  } catch {
    logInfo("security_push_not_queued", {
      code: "queue_unavailable",
      retryable: true,
      templateId: "security_alert",
    });
  }
}

function usableSession(
  session: PlayerDeviceSession,
  now: string,
): ServiceResult<PlayerDeviceSession> {
  if (session.revokedAt !== null) {
    return serviceError("unauthenticated", "This application session was revoked.");
  }
  if (registeredSessionExpired(session, now)) {
    return serviceError("session_expired", "This application session is expired.");
  }
  return { ok: true, data: session };
}

async function loadSession(
  deps: DeviceRuntime,
  playerId: string,
  sessionId: string,
): Promise<ServiceResult<PlayerDeviceSession | null>> {
  try {
    return { ok: true, data: await deps.devices.findForPlayer(playerId, sessionId) };
  } catch (error) {
    if (error instanceof PersistenceRejectedError) {
      return serviceError("validation_error", "The request is not valid.");
    }
    throw error;
  }
}

function revokeRejection(
  body: Readonly<Record<string, unknown>>,
): ReturnType<typeof serviceError> | null {
  for (const field of identityFields) {
    if (field in body) {
      return serviceError("client_identity_rejected", "The server assigns identity and status.");
    }
  }
  for (const field of clockFields) {
    if (field in body) {
      return serviceError("client_clock_rejected", "The server sets session time.");
    }
  }
  if (!sessionRevokeSchema.safeParse(body).success) {
    return serviceError("validation_error", "The request is not valid.");
  }
  return null;
}

async function writeAudit(deps: DeviceRuntime, actorId: string): Promise<void> {
  const recorded = recordAudit({
    action: "player_device_session_revoked",
    actorId,
    clock: { source: "server", at: deps.clock.nowIso() },
  });
  if (recorded.ok) {
    await deps.audit.append(recorded.record);
  }
}
