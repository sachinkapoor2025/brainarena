import { and, eq, notExists, or } from "../../adapters/dynamodb/conditions.js";
import { pushDeviceKey, pushLockKey } from "../../adapters/dynamodb/keys.js";
import { createMemoryDynamoPort } from "../../adapters/dynamodb/memory-port.js";
import { isConditionalFailure, type DynamoPort } from "../../adapters/dynamodb/port.js";
import { PersistenceConflictError } from "../persistence-error.js";
import type { PushPlatform } from "@brainarena/shared-types";

export interface PushDeviceRecord {
  readonly playerId: string;
  readonly tokenHash: string;
  readonly platform: PushPlatform;
  readonly status: "active" | "inactive";
  readonly updatedAt: string;
  readonly deliveryChannel: string;
}

export interface PushDeviceRepository {
  findForPlayer(playerId: string, tokenHash: string): Promise<PushDeviceRecord | null>;
  listActive(playerId: string): Promise<readonly PushDeviceRecord[]>;
  register(input: {
    readonly playerId: string;
    readonly tokenHash: string;
    readonly platform: PushPlatform;
    readonly deliveryChannel: string;
    readonly updatedAt: string;
    readonly previousTokenHash: string | null;
  }): Promise<"registered" | "owned_by_other">;
  deactivate(
    playerId: string,
    tokenHash: string,
    updatedAt: string,
  ): Promise<"deactivated" | "missing">;
}

interface LockRecord {
  readonly playerId: string;
  readonly status: "active" | "inactive";
}

export function createMemoryPushDeviceRepository(): PushDeviceRepository {
  const devices = new Map<string, PushDeviceRecord>();
  const locks = new Map<string, LockRecord>();
  return {
    async findForPlayer(playerId, tokenHash) {
      const record = devices.get(deviceId(playerId, tokenHash));
      return record ?? null;
    },
    async listActive(playerId) {
      return [...devices.values()].filter(
        (record) => record.playerId === playerId && record.status === "active",
      );
    },
    async register(input) {
      const lock = locks.get(input.tokenHash);
      if (lock !== undefined && lock.status === "active" && lock.playerId !== input.playerId) {
        return "owned_by_other";
      }
      if (input.previousTokenHash !== null && input.previousTokenHash !== input.tokenHash) {
        const previous = locks.get(input.previousTokenHash);
        if (
          previous !== undefined &&
          previous.status === "active" &&
          previous.playerId !== input.playerId
        ) {
          return "owned_by_other";
        }
        if (previous !== undefined && previous.playerId === input.playerId) {
          locks.set(input.previousTokenHash, { playerId: input.playerId, status: "inactive" });
          const current = devices.get(deviceId(input.playerId, input.previousTokenHash));
          if (current !== undefined) {
            devices.set(deviceId(input.playerId, input.previousTokenHash), {
              ...current,
              status: "inactive",
              updatedAt: input.updatedAt,
            });
          }
        }
      }
      locks.set(input.tokenHash, { playerId: input.playerId, status: "active" });
      devices.set(deviceId(input.playerId, input.tokenHash), {
        playerId: input.playerId,
        tokenHash: input.tokenHash,
        platform: input.platform,
        status: "active",
        updatedAt: input.updatedAt,
        deliveryChannel: input.deliveryChannel,
      });
      return "registered";
    },
    async deactivate(playerId, tokenHash, updatedAt) {
      const lock = locks.get(tokenHash);
      const record = devices.get(deviceId(playerId, tokenHash));
      if (lock === undefined || lock.playerId !== playerId || record === undefined) {
        return "missing";
      }
      locks.set(tokenHash, { playerId, status: "inactive" });
      devices.set(deviceId(playerId, tokenHash), { ...record, status: "inactive", updatedAt });
      return "deactivated";
    },
  };
}

export function createDynamoPushDeviceRepository(input: {
  readonly port: DynamoPort;
  readonly tableName: string;
}): PushDeviceRepository {
  const { port, tableName } = input;
  return {
    async findForPlayer(playerId, tokenHash) {
      const item = await port.get({ tableName, key: pushDeviceKey(playerId, tokenHash) });
      return readDevice(item, playerId);
    },
    async listActive(playerId) {
      const page = await port.query({
        tableName,
        pk: `PLAYER#${playerId}`,
        skPrefix: "PUSH#",
        limit: 100,
        cursor: null,
      });
      return page.items
        .map((item) => readDevice(item, playerId))
        .filter(
          (record): record is PushDeviceRecord => record !== null && record.status === "active",
        );
    },
    async register(registration) {
      const lockItem = await port.get({ tableName, key: pushLockKey(registration.tokenHash) });
      const lock = readLock(lockItem);
      if (lock !== null && lock.status === "active" && lock.playerId !== registration.playerId) {
        return "owned_by_other";
      }
      const puts = [
        {
          tableName,
          item: deviceItem(registration),
          condition: or(notExists("pk"), eq("playerId", registration.playerId)),
        },
        {
          tableName,
          item: lockItemFor(registration.tokenHash, registration.playerId, "active"),
          condition:
            lock === null
              ? notExists("pk")
              : or(eq("playerId", registration.playerId), eq("status", "inactive")),
        },
      ];
      if (
        registration.previousTokenHash !== null &&
        registration.previousTokenHash !== registration.tokenHash
      ) {
        const previousLock = readLock(
          await port.get({ tableName, key: pushLockKey(registration.previousTokenHash) }),
        );
        if (
          previousLock !== null &&
          previousLock.status === "active" &&
          previousLock.playerId !== registration.playerId
        ) {
          return "owned_by_other";
        }
        if (previousLock !== null && previousLock.playerId === registration.playerId) {
          const previous = await port.get({
            tableName,
            key: pushDeviceKey(registration.playerId, registration.previousTokenHash),
          });
          const previousDevice = readDevice(previous, registration.playerId);
          if (previousDevice !== null) {
            puts.push({
              tableName,
              item: deviceItem({
                ...previousDevice,
                deliveryChannel: previousDevice.deliveryChannel,
                updatedAt: registration.updatedAt,
                status: "inactive",
                platform: previousDevice.platform,
                playerId: registration.playerId,
                tokenHash: registration.previousTokenHash,
              }),
              condition: and(
                eq("playerId", registration.playerId),
                eq("status", previousDevice.status),
              ),
            });
          }
          puts.push({
            tableName,
            item: lockItemFor(registration.previousTokenHash, registration.playerId, "inactive"),
            condition: eq("playerId", registration.playerId),
          });
        }
      }
      try {
        await port.transactWrite({ tableName, puts });
      } catch (error) {
        if (!isConditionalFailure(error)) {
          throw error;
        }
        const latest = readLock(
          await port.get({ tableName, key: pushLockKey(registration.tokenHash) }),
        );
        if (
          latest !== null &&
          latest.playerId !== registration.playerId &&
          latest.status === "active"
        ) {
          return "owned_by_other";
        }
        throw new PersistenceConflictError("revision_conflict");
      }
      return "registered";
    },
    async deactivate(playerId, tokenHash, updatedAt) {
      const lock = readLock(await port.get({ tableName, key: pushLockKey(tokenHash) }));
      const current = readDevice(
        await port.get({ tableName, key: pushDeviceKey(playerId, tokenHash) }),
        playerId,
      );
      if (lock === null || lock.playerId !== playerId || current === null) {
        return "missing";
      }
      if (current.status === "inactive" && lock.status === "inactive") {
        return "deactivated";
      }
      try {
        await port.transactWrite({
          tableName,
          puts: [
            {
              tableName,
              item: deviceItem({ ...current, status: "inactive", updatedAt }),
              condition: and(eq("playerId", playerId), eq("status", current.status)),
            },
            {
              tableName,
              item: lockItemFor(tokenHash, playerId, "inactive"),
              condition: eq("playerId", playerId),
            },
          ],
        });
      } catch (error) {
        if (!isConditionalFailure(error)) {
          throw error;
        }
        throw new PersistenceConflictError("revision_conflict");
      }
      return "deactivated";
    },
  };
}

/** In-process Dynamo port, for tests that share one table between repositories. */
export function createMemoryPortPushDeviceRepository(): {
  readonly port: ReturnType<typeof createMemoryDynamoPort>;
  readonly devices: PushDeviceRepository;
} {
  const port = createMemoryDynamoPort();
  return {
    port,
    devices: createDynamoPushDeviceRepository({ port, tableName: "brainarena-test-app" }),
  };
}

function deviceId(playerId: string, tokenHash: string): string {
  return `${playerId}\n${tokenHash}`;
}

function deviceItem(
  record:
    | PushDeviceRecord
    | {
        readonly playerId: string;
        readonly tokenHash: string;
        readonly platform: PushPlatform;
        readonly deliveryChannel: string;
        readonly updatedAt: string;
        readonly status?: "active" | "inactive";
      },
): Record<string, unknown> {
  const key = pushDeviceKey(record.playerId, record.tokenHash);
  return {
    pk: key.pk,
    sk: key.sk,
    entity: "push_device",
    playerId: record.playerId,
    tokenHash: record.tokenHash,
    platform: record.platform,
    status: record.status ?? "active",
    updatedAt: record.updatedAt,
    deliveryChannel: record.deliveryChannel,
  };
}

function lockItemFor(
  tokenHash: string,
  playerId: string,
  status: "active" | "inactive",
): Record<string, unknown> {
  const key = pushLockKey(tokenHash);
  return {
    pk: key.pk,
    sk: key.sk,
    entity: "push_lock",
    playerId,
    status,
  };
}

function readDevice(
  item: Record<string, unknown> | null,
  playerId: string,
): PushDeviceRecord | null {
  if (item === null || item.entity !== "push_device" || item.playerId !== playerId) {
    return null;
  }
  if (
    typeof item.tokenHash !== "string" ||
    typeof item.deliveryChannel !== "string" ||
    typeof item.updatedAt !== "string" ||
    (item.platform !== "android" && item.platform !== "ios" && item.platform !== "web") ||
    (item.status !== "active" && item.status !== "inactive")
  ) {
    return null;
  }
  return {
    playerId,
    tokenHash: item.tokenHash,
    platform: item.platform,
    status: item.status,
    updatedAt: item.updatedAt,
    deliveryChannel: item.deliveryChannel,
  };
}

function readLock(item: Record<string, unknown> | null): LockRecord | null {
  if (item === null || item.entity !== "push_lock") {
    return null;
  }
  if (
    typeof item.playerId !== "string" ||
    (item.status !== "active" && item.status !== "inactive")
  ) {
    return null;
  }
  return { playerId: item.playerId, status: item.status };
}
