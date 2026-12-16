import type { GuestProgress, GuestSession } from "@brainarena/shared-types";
import { recordAudit } from "../audit/record.js";
import type { Clock, IdSource } from "../clock.js";
import { hashSecret, requestHash } from "../clock.js";
import { claimIdempotency } from "../idempotency-gate.js";
import type {
  AuditRepository,
  GuestSessionRepository,
  IdempotencyRepository,
  PlayerRepository,
} from "../repositories.js";
import { isPersistenceConflict } from "../persistence-error.js";
import { serviceError, type ServiceResult } from "../result.js";
import { applyGuestMerge, initialMergeState } from "./guest-merge.js";
import { GUEST_TOKEN_TTL_MS, guestSessionExpired, renewGuestToken } from "./session-policy.js";

export interface GuestSessionServiceDeps {
  readonly guests: GuestSessionRepository;
  readonly players: PlayerRepository;
  readonly idempotency: IdempotencyRepository;
  readonly audit: AuditRepository;
  readonly clock: Clock;
  readonly ids: IdSource;
}

export interface CreatedGuestSession {
  readonly session: GuestSession;
  readonly credential: string;
}

export interface GuestProgressView {
  readonly profile: {
    readonly kind: "guest";
    readonly status: GuestSession["status"];
    readonly issuedAt: string;
    readonly lastActivityAt: string;
  };
  readonly progress: GuestProgress;
}

export interface GuestMergeOutcome {
  readonly session: GuestSession;
  readonly pointsApplied: number;
  readonly points: number;
  readonly achievementIds: readonly string[];
}

const emptyProgress: GuestProgress = {
  seasonPoints: 0,
  achievementIds: [],
  completedChallengeIds: [],
};

export function createGuestSessionService(deps: GuestSessionServiceDeps) {
  return {
    create(idempotencyKey: string): Promise<ServiceResult<CreatedGuestSession>> {
      return createGuest(deps, idempotencyKey);
    },
    getById(sessionId: string): Promise<ServiceResult<GuestSession>> {
      return loadUsable(deps, sessionId);
    },
    getByCredential(credential: string): Promise<ServiceResult<GuestSession>> {
      return authenticate(deps, credential);
    },
    progress(credential: string): Promise<ServiceResult<GuestProgressView>> {
      return readProgress(deps, credential);
    },
    recordProgress(input: {
      readonly sessionId: string;
      readonly completedChallengeId: string;
      readonly points: number;
      readonly achievementIds: readonly string[];
    }): Promise<ServiceResult<GuestSession>> {
      return recordProgress(deps, input);
    },
    merge(input: {
      readonly guestSessionId: string;
      readonly playerId: string;
      readonly idempotencyKey: string;
    }): Promise<ServiceResult<GuestMergeOutcome>> {
      return mergeGuest(deps, input);
    },
    mergedAchievementIds(playerId: string): Promise<readonly string[]> {
      return readMergedAchievementIds(deps, playerId);
    },
  };
}

export type GuestSessionService = ReturnType<typeof createGuestSessionService>;

async function createGuest(
  deps: GuestSessionServiceDeps,
  idempotencyKey: string,
): Promise<ServiceResult<CreatedGuestSession>> {
  const hash = requestHash("guest_session_create", {});
  const replay = await claimIdempotency(
    deps.idempotency,
    idempotencyKey,
    "guest_session_create",
    hash,
  );
  if (replay.kind === "error") {
    return replay.error;
  }
  if (replay.kind === "replay") {
    const session = await deps.guests.findById(replay.record.responseRef);
    if (session === null) {
      return serviceError("conflict", "The idempotency key does not match a stored guest session.");
    }
    const credential = await deps.guests.secretFor(session.id);
    if (credential === null) {
      return serviceError(
        "conflict",
        "The guest credential was already issued and cannot be recovered.",
      );
    }
    return { ok: true, data: { session, credential } };
  }
  const now = deps.clock.nowIso();
  const nowMs = Date.parse(now);
  const session: GuestSession = {
    kind: "server-issued",
    id: deps.ids.next("guest"),
    issuedAt: now,
    lastActivityAt: now,
    tokenExpiresAt: new Date(nowMs + GUEST_TOKEN_TTL_MS).toISOString(),
    status: "active",
    progress: emptyProgress,
    mergedIntoPlayerId: null,
    merge: initialMergeState(),
  };
  const credential = deps.ids.next("gst");
  await deps.guests.save(session);
  await deps.guests.bindCredential(session.id, {
    hash: hashSecret(credential),
    secret: credential,
  });
  await deps.idempotency.save({
    key: idempotencyKey,
    operation: "guest_session_create",
    requestHash: hash,
    responseRef: session.id,
  });
  await writeAudit(deps, "guest_session_created", session.id, now);
  return { ok: true, data: { session, credential } };
}

async function authenticate(
  deps: GuestSessionServiceDeps,
  credential: string,
): Promise<ServiceResult<GuestSession>> {
  if (credential.trim().length === 0) {
    return serviceError("unauthenticated", "A guest credential is required.");
  }
  const session = await deps.guests.findByCredentialHash(hashSecret(credential));
  if (session === null) {
    return serviceError("unauthenticated", "The guest credential is not valid.");
  }
  return refresh(deps, session);
}

async function loadUsable(
  deps: GuestSessionServiceDeps,
  sessionId: string,
): Promise<ServiceResult<GuestSession>> {
  const session = await deps.guests.findById(sessionId);
  if (session === null || session.kind !== "server-issued") {
    return serviceError("not_found", "The guest session is unknown.");
  }
  return refresh(deps, session);
}

async function refresh(
  deps: GuestSessionServiceDeps,
  session: GuestSession,
): Promise<ServiceResult<GuestSession>> {
  if (session.status === "merged") {
    return { ok: true, data: session };
  }
  if (session.status === "expired") {
    return serviceError("session_expired", "The guest session is expired.");
  }
  const now = deps.clock.nowIso();
  if (!guestSessionExpired(session, now)) {
    if (session.status !== "active" || session.lastActivityAt === now) {
      return { ok: true, data: session };
    }
    return rememberActivity(deps, session, now);
  }
  const renewed = renewGuestToken(session, now);
  if (renewed === null) {
    const expired: GuestSession = { ...session, status: "expired" };
    await deps.guests.save(expired);
    return serviceError("session_expired", "The guest session is expired.");
  }
  const active: GuestSession = {
    ...session,
    status: "active",
    lastActivityAt: renewed.lastActivityAt,
    tokenExpiresAt: renewed.tokenExpiresAt,
  };
  try {
    await deps.guests.save(active);
  } catch (error) {
    if (!isPersistenceConflict(error, "revision_conflict")) {
      throw error;
    }
    const current = await deps.guests.findById(session.id);
    if (current !== null && current.status === "active") {
      return { ok: true, data: current };
    }
    throw error;
  }
  return { ok: true, data: active };
}

async function rememberActivity(
  deps: GuestSessionServiceDeps,
  session: GuestSession,
  now: string,
): Promise<ServiceResult<GuestSession>> {
  const touched: GuestSession = { ...session, lastActivityAt: now };
  try {
    await deps.guests.save(touched);
  } catch (error) {
    if (!isPersistenceConflict(error, "revision_conflict")) {
      throw error;
    }
    const current = await deps.guests.findById(session.id);
    if (current !== null && current.status === "active") {
      return { ok: true, data: current };
    }
    throw error;
  }
  return { ok: true, data: touched };
}

async function readProgress(
  deps: GuestSessionServiceDeps,
  credential: string,
): Promise<ServiceResult<GuestProgressView>> {
  const session = await authenticate(deps, credential);
  if (!session.ok) {
    return session;
  }
  return {
    ok: true,
    data: {
      profile: {
        kind: "guest",
        status: session.data.status,
        issuedAt: session.data.issuedAt,
        lastActivityAt: session.data.lastActivityAt,
      },
      progress: session.data.progress,
    },
  };
}

async function recordProgress(
  deps: GuestSessionServiceDeps,
  input: {
    readonly sessionId: string;
    readonly completedChallengeId: string;
    readonly points: number;
    readonly achievementIds: readonly string[];
  },
): Promise<ServiceResult<GuestSession>> {
  if (!Number.isInteger(input.points) || input.points < 0) {
    return serviceError("invalid_progress", "Progress points must be a non-negative integer.");
  }
  const loaded = await loadUsable(deps, input.sessionId);
  if (!loaded.ok) {
    return loaded;
  }
  if (loaded.data.status === "merged") {
    return serviceError("conflict", "Merged guest progress cannot accept new results.");
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const current = attempt === 0 ? loaded : await loadUsable(deps, input.sessionId);
    if (!current.ok) {
      return current;
    }
    if (current.data.status === "merged") {
      return serviceError("conflict", "Merged guest progress cannot accept new results.");
    }
    const progress = current.data.progress;
    const already = progress.completedChallengeIds.includes(input.completedChallengeId);
    const achievementIds = unique([...progress.achievementIds, ...input.achievementIds]);
    const next: GuestSession = {
      ...current.data,
      progress: {
        seasonPoints: progress.seasonPoints + (already ? 0 : input.points),
        achievementIds,
        completedChallengeIds: already
          ? progress.completedChallengeIds
          : [...progress.completedChallengeIds, input.completedChallengeId],
      },
    };
    try {
      await deps.guests.save(next);
      return { ok: true, data: next };
    } catch (error) {
      if (isPersistenceConflict(error, "guest_merge_conflict")) {
        return serviceError("conflict", "Merged guest progress cannot accept new results.");
      }
      if (!isPersistenceConflict(error, "revision_conflict") || attempt === 1) {
        throw error;
      }
    }
  }
  return serviceError("conflict", "Guest progress was updated by another request.");
}

async function mergeGuest(
  deps: GuestSessionServiceDeps,
  input: {
    readonly guestSessionId: string;
    readonly playerId: string;
    readonly idempotencyKey: string;
  },
): Promise<ServiceResult<GuestMergeOutcome>> {
  const hash = requestHash("guest_merge", {
    guestSessionId: input.guestSessionId,
    playerId: input.playerId,
  });
  const replay = await claimIdempotency(
    deps.idempotency,
    input.idempotencyKey,
    "guest_merge",
    hash,
  );
  if (replay.kind === "error") {
    return replay.error;
  }
  if (replay.kind === "replay") {
    return storedMerge(deps, input.guestSessionId, input.playerId);
  }
  const session = await deps.guests.findById(input.guestSessionId);
  if (session === null || session.kind !== "server-issued") {
    return serviceError("not_found", "The guest session is unknown.");
  }
  const player = await deps.players.findById(input.playerId);
  if (player === null) {
    return serviceError("not_found", "The registered player is unknown.");
  }
  if (session.mergedIntoPlayerId !== null && session.mergedIntoPlayerId !== input.playerId) {
    return serviceError("conflict", "This guest session was merged into another account.");
  }
  if (
    session.status === "merged" ||
    session.merge.status === "completed" ||
    session.merge.status === "already_transferred"
  ) {
    return finishReplay(deps, input.idempotencyKey, hash, session);
  }
  const now = deps.clock.nowIso();
  const expired = session.status === "expired" || renewGuestToken(session, now) === null;
  const applied = applyGuestMerge(session.merge, {
    sessionKind: "server-issued",
    expired,
    idempotencyKey: input.idempotencyKey,
    points: session.progress.seasonPoints,
    achievementIds: session.progress.achievementIds,
  });
  const merged: GuestSession = {
    ...session,
    status: applied.ok ? "merged" : "expired",
    mergedIntoPlayerId: applied.ok ? input.playerId : session.mergedIntoPlayerId,
    merge: applied.state,
  };
  const recorded = applied.ok
    ? recordAudit({
        action: "guest_progress_merged",
        actorId: input.playerId,
        clock: { source: "server", at: now },
      })
    : null;
  const linkedGuestIds = player.mergedGuestSessionIds;
  const linked =
    applied.ok && !linkedGuestIds.includes(session.id)
      ? { ...player, mergedGuestSessionIds: [...linkedGuestIds, session.id] }
      : null;
  try {
    await deps.guests.commitMerged({
      session: merged,
      idempotency: {
        key: input.idempotencyKey,
        operation: "guest_merge",
        requestHash: hash,
        responseRef: input.guestSessionId,
      },
      audit: recorded !== null && recorded.ok ? recorded.record : null,
      player: linked,
      transferProgression: applied.ok,
    });
  } catch (error) {
    if (!isPersistenceConflict(error)) {
      throw error;
    }
    const current = await deps.guests.findById(input.guestSessionId);
    if (!applied.ok) {
      if (current?.status === "expired" || current?.merge.status === "blocked_expired") {
        return serviceError("session_expired", "The guest session cannot be merged.");
      }
      throw error;
    }
    if (current?.mergedIntoPlayerId === input.playerId) {
      return {
        ok: true,
        data: {
          session: current,
          pointsApplied: 0,
          points: current.merge.points,
          achievementIds: current.merge.achievementIds,
        },
      };
    }
    if (current?.mergedIntoPlayerId != null) {
      return serviceError("conflict", "This guest session was merged into another account.");
    }
    return serviceError("conflict", "The guest session was updated by another request.");
  }
  if (!applied.ok) {
    return serviceError(
      applied.code === "session_expired" ? "session_expired" : applied.code,
      "The guest session cannot be merged.",
    );
  }
  return {
    ok: true,
    data: {
      session: merged,
      pointsApplied: applied.pointsApplied,
      points: merged.merge.points,
      achievementIds: merged.merge.achievementIds,
    },
  };
}

async function storedMerge(
  deps: GuestSessionServiceDeps,
  guestSessionId: string,
  playerId: string,
): Promise<ServiceResult<GuestMergeOutcome>> {
  const session = await deps.guests.findById(guestSessionId);
  if (session === null) {
    return serviceError("conflict", "The idempotency key does not match a stored merge.");
  }
  if (session.merge.status === "blocked_expired" || session.status === "expired") {
    return serviceError("session_expired", "The guest session is expired.");
  }
  if (session.mergedIntoPlayerId !== null && session.mergedIntoPlayerId !== playerId) {
    return serviceError("conflict", "This guest session was merged into another account.");
  }
  return {
    ok: true,
    data: {
      session,
      pointsApplied: 0,
      points: session.merge.points,
      achievementIds: session.merge.achievementIds,
    },
  };
}

async function finishReplay(
  deps: GuestSessionServiceDeps,
  idempotencyKey: string,
  hash: string,
  session: GuestSession,
): Promise<ServiceResult<GuestMergeOutcome>> {
  const replayed: GuestSession = {
    ...session,
    merge: { ...session.merge, status: "already_transferred" },
  };
  try {
    await deps.guests.commitMerged({
      session: replayed,
      idempotency: {
        key: idempotencyKey,
        operation: "guest_merge",
        requestHash: hash,
        responseRef: session.id,
      },
      audit: null,
    });
  } catch (error) {
    if (!isPersistenceConflict(error)) {
      throw error;
    }
    const current = await deps.guests.findById(session.id);
    if (current?.mergedIntoPlayerId === session.mergedIntoPlayerId) {
      return {
        ok: true,
        data: {
          session: current,
          pointsApplied: 0,
          points: current.merge.points,
          achievementIds: current.merge.achievementIds,
        },
      };
    }
    return serviceError("conflict", "This guest session was merged into another account.");
  }
  return {
    ok: true,
    data: {
      session: replayed,
      pointsApplied: 0,
      points: replayed.merge.points,
      achievementIds: replayed.merge.achievementIds,
    },
  };
}

async function readMergedAchievementIds(
  deps: GuestSessionServiceDeps,
  playerId: string,
): Promise<readonly string[]> {
  const player = await deps.players.findById(playerId);
  if (player === null) {
    return [];
  }
  const ids: string[] = [];
  for (const guestId of player.mergedGuestSessionIds) {
    const session = await deps.guests.findById(guestId);
    if (session === null || session.mergedIntoPlayerId !== playerId) {
      continue;
    }
    for (const id of session.merge.achievementIds) {
      if (!ids.includes(id)) {
        ids.push(id);
      }
    }
  }
  return ids;
}

async function writeAudit(
  deps: GuestSessionServiceDeps,
  action: string,
  actorId: string,
  at: string,
): Promise<void> {
  const recorded = recordAudit({ action, actorId, clock: { source: "server", at } });
  if (recorded.ok) {
    await deps.audit.append(recorded.record);
  }
}

function unique(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}
