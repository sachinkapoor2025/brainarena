import type { PushDeviceRegistration, PushPlatform } from "@brainarena/shared-types";
import {
  pushDeviceDeactivationSchema,
  pushDeviceRegistrationSchema,
} from "@brainarena/shared-validation";
import { hashSecret, type Clock } from "../clock.js";
import type { VerifiedPlayerIdentity } from "../identity/player-identity-service.js";
import type { PlayerRepository } from "../repositories.js";
import { serviceError, type ServiceResult } from "../result.js";
import type { PushDeviceRepository } from "./push-device-repository.js";

const identityFields = [
  "playerId",
  "role",
  "email",
  "password",
  "authorization",
  "sub",
  "subject",
] as const;

export function createPushDeviceService(deps: {
  readonly players: PlayerRepository;
  readonly devices: PushDeviceRepository;
  readonly clock: Clock;
}) {
  return {
    register(
      identity: VerifiedPlayerIdentity,
      body: unknown,
    ): Promise<ServiceResult<PushDeviceRegistration>> {
      return register(deps, identity, body);
    },
    deactivate(
      identity: VerifiedPlayerIdentity,
      body: unknown,
    ): Promise<ServiceResult<PushDeviceRegistration>> {
      return deactivate(deps, identity, body);
    },
  };
}

export type PushDeviceService = ReturnType<typeof createPushDeviceService>;

async function register(
  deps: {
    readonly players: PlayerRepository;
    readonly devices: PushDeviceRepository;
    readonly clock: Clock;
  },
  identity: VerifiedPlayerIdentity,
  body: unknown,
): Promise<ServiceResult<PushDeviceRegistration>> {
  const rejected = rejectIdentity(body);
  if (rejected !== null) {
    return rejected;
  }
  const parsed = pushDeviceRegistrationSchema.safeParse(body);
  if (!parsed.success) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const player = await deps.players.findByCognitoSubject(identity.subject);
  if (player === null) {
    return serviceError("not_found", "A player profile is required.");
  }
  const tokenHash = hashSecret(parsed.data.pushToken);
  const previous =
    parsed.data.previousPushToken === undefined ? null : hashSecret(parsed.data.previousPushToken);
  const outcome = await deps.devices.register({
    playerId: player.playerId,
    tokenHash,
    platform: parsed.data.platform,
    deliveryChannel: parsed.data.pushToken,
    updatedAt: deps.clock.nowIso(),
    previousTokenHash: previous,
  });
  if (outcome === "owned_by_other") {
    return serviceError("conflict", "That device is already registered.");
  }
  return {
    ok: true,
    data: publicRegistration(parsed.data.platform, "active", deps.clock.nowIso()),
  };
}

async function deactivate(
  deps: {
    readonly players: PlayerRepository;
    readonly devices: PushDeviceRepository;
    readonly clock: Clock;
  },
  identity: VerifiedPlayerIdentity,
  body: unknown,
): Promise<ServiceResult<PushDeviceRegistration>> {
  const rejected = rejectIdentity(body);
  if (rejected !== null) {
    return rejected;
  }
  const parsed = pushDeviceDeactivationSchema.safeParse(body);
  if (!parsed.success) {
    return serviceError("validation_error", "The request is not valid.");
  }
  const player = await deps.players.findByCognitoSubject(identity.subject);
  if (player === null) {
    return serviceError("not_found", "A player profile is required.");
  }
  const tokenHash = hashSecret(parsed.data.pushToken);
  const current = await deps.devices.findForPlayer(player.playerId, tokenHash);
  const outcome = await deps.devices.deactivate(player.playerId, tokenHash, deps.clock.nowIso());
  if (outcome === "missing" || current === null) {
    return serviceError("not_found", "That device registration was not found.");
  }
  return { ok: true, data: publicRegistration(current.platform, "inactive", deps.clock.nowIso()) };
}

function publicRegistration(
  platform: PushPlatform,
  status: "active" | "inactive",
  updatedAt: string,
): PushDeviceRegistration {
  return { platform, status, updatedAt };
}

function rejectIdentity(body: unknown): ReturnType<typeof serviceError> | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const record = body as Record<string, unknown>;
  for (const field of identityFields) {
    if (field in record) {
      return serviceError("client_identity_rejected", "The server assigns the player.");
    }
  }
  return null;
}
