import type {
  ApiErrorCode,
  PlayerProfileResponse,
  RegisteredPlayer,
  RegistrationBoundaryRequest,
} from "@brainarena/shared-types";
import { recordAudit } from "../audit/record.js";
import type { Clock, IdSource } from "../clock.js";
import { requestHash } from "../clock.js";
import { claimIdempotency } from "../idempotency-gate.js";
import {
  defaultAiHelper,
  defaultNotificationPreferences,
  defaultPrivacy,
  newRegisteredAccount,
  transitionAccount,
} from "../players/account-lifecycle.js";
import type { AuditRepository, IdempotencyRepository, PlayerRepository } from "../repositories.js";
import { isSubjectChanged, isSubjectTaken } from "../persistence-error.js";
import { serviceError, type ServiceResult } from "../result.js";

export interface VerifiedPlayerIdentity {
  readonly subject: string;
  readonly emailVerified: boolean;
  readonly email?: string | null;
  readonly originJti?: string | null;
}

export type PlayerRegistrationResult =
  | {
      readonly ok: true;
      readonly data: PlayerProfileResponse;
      readonly created: boolean;
      readonly replay: boolean;
    }
  | { readonly ok: false; readonly code: ApiErrorCode; readonly message: string };

export interface PlayerIdentityServiceDeps {
  readonly players: PlayerRepository;
  readonly idempotency: IdempotencyRepository;
  readonly audit: AuditRepository;
  readonly clock: Clock;
  readonly ids: IdSource;
}

const identityFields = [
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
  "tokenExpiresAt",
  "expiresAt",
] as const;

export function createPlayerIdentityService(deps: PlayerIdentityServiceDeps) {
  return {
    resolve(identity: VerifiedPlayerIdentity): Promise<ServiceResult<PlayerProfileResponse>> {
      return resolvePlayer(deps, identity);
    },
    requirePlayable(
      identity: VerifiedPlayerIdentity,
    ): Promise<ServiceResult<PlayerProfileResponse>> {
      return requirePlayable(deps, identity);
    },
    register(input: {
      readonly identity: VerifiedPlayerIdentity;
      readonly request: RegistrationBoundaryRequest;
      readonly idempotencyKey: string;
      readonly untrusted: Readonly<Record<string, unknown>>;
    }): Promise<PlayerRegistrationResult> {
      return registerPlayer(deps, input);
    },
  };
}

export type PlayerIdentityService = ReturnType<typeof createPlayerIdentityService>;

async function resolvePlayer(
  deps: PlayerIdentityServiceDeps,
  identity: VerifiedPlayerIdentity,
): Promise<ServiceResult<PlayerProfileResponse>> {
  const player = await deps.players.findByCognitoSubject(identity.subject);
  if (player === null) {
    return serviceError("not_found", "The registered player is unknown.");
  }
  return { ok: true, data: toProfile(player) };
}

async function requirePlayable(
  deps: PlayerIdentityServiceDeps,
  identity: VerifiedPlayerIdentity,
): Promise<ServiceResult<PlayerProfileResponse>> {
  const resolved = await resolvePlayer(deps, identity);
  if (!resolved.ok) {
    return resolved;
  }
  if (resolved.data.status === "deleted" || resolved.data.status === "suspended") {
    return serviceError("account_unavailable", "This account cannot play.");
  }
  return resolved;
}

async function registerPlayer(
  deps: PlayerIdentityServiceDeps,
  input: {
    readonly identity: VerifiedPlayerIdentity;
    readonly request: RegistrationBoundaryRequest;
    readonly idempotencyKey: string;
    readonly untrusted: Readonly<Record<string, unknown>>;
  },
): Promise<PlayerRegistrationResult> {
  if (identityField(input.untrusted) !== null) {
    return serviceError("client_identity_rejected", "The server assigns identity.");
  }
  const existing = await deps.players.findByCognitoSubject(input.identity.subject);
  if (existing !== null && !sameRegistration(existing, input.request)) {
    return serviceError("conflict", "This Cognito identity already has a player profile.");
  }
  const hash = requestHash("registration", {
    subject: input.identity.subject,
    displayName: input.request.displayName,
    ageCategory: input.request.ageCategory,
    countryCode: input.request.countryCode,
  });
  const gate = await claimIdempotency(deps.idempotency, input.idempotencyKey, "registration", hash);
  if (gate.kind === "error" && !gate.error.ok) {
    return gate.error;
  }
  if (gate.kind === "replay") {
    const stored = await deps.players.findById(gate.record.responseRef);
    if (stored === null || stored.cognito.subject !== input.identity.subject) {
      return serviceError("conflict", "The idempotency key does not match this player.");
    }
    return { ok: true, data: toProfile(stored), created: false, replay: true };
  }
  if (existing !== null) {
    await deps.idempotency.save({
      key: input.idempotencyKey,
      operation: "registration",
      requestHash: hash,
      responseRef: existing.playerId,
    });
    return { ok: true, data: toProfile(existing), created: false, replay: false };
  }
  const player = newPlayer(deps, input.identity, input.request);
  const recorded = recordAudit({
    action: "player_registered",
    actorId: player.playerId,
    clock: { source: "server", at: deps.clock.nowIso() },
  });
  try {
    if (recorded.ok) {
      await deps.players.commitNew({
        player,
        idempotency: {
          key: input.idempotencyKey,
          operation: "registration",
          requestHash: hash,
          responseRef: player.playerId,
        },
        audit: recorded.record,
      });
    } else {
      await deps.players.save(player);
      await deps.idempotency.save({
        key: input.idempotencyKey,
        operation: "registration",
        requestHash: hash,
        responseRef: player.playerId,
      });
    }
  } catch (error) {
    if (isSubjectTaken(error) || isSubjectChanged(error)) {
      return serviceError("conflict", "This Cognito identity already has a player profile.");
    }
    throw error;
  }
  return { ok: true, data: toProfile(player), created: true, replay: false };
}

function newPlayer(
  deps: PlayerIdentityServiceDeps,
  identity: VerifiedPlayerIdentity,
  request: RegistrationBoundaryRequest,
): RegisteredPlayer {
  const account = newRegisteredAccount();
  const verified = identity.emailVerified
    ? transitionAccount(account, { type: "verify_email" })
    : { ok: true as const, state: account };
  const state = verified.ok ? verified.state : account;
  return {
    playerId: deps.ids.next("player"),
    kind: "registered",
    cognito: { provider: "cognito_user_pool", subject: identity.subject },
    displayName: request.displayName,
    ageCategory: request.ageCategory,
    countryCode: request.countryCode,
    emailVerified: identity.emailVerified,
    status: state.status,
    privacy: defaultPrivacy(request.ageCategory),
    aiHelper: defaultAiHelper(),
    notifications: defaultNotificationPreferences(),
    mergedGuestSessionIds: [],
  };
}

function sameRegistration(player: RegisteredPlayer, request: RegistrationBoundaryRequest): boolean {
  return (
    player.displayName === request.displayName &&
    player.ageCategory === request.ageCategory &&
    player.countryCode === request.countryCode
  );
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

function identityField(body: Readonly<Record<string, unknown>>): string | null {
  for (const field of identityFields) {
    if (field in body) {
      return field;
    }
  }
  return null;
}
