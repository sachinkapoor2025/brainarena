import { createHash, randomBytes } from "node:crypto";

export interface Clock {
  nowIso(): string;
}

export interface IdSource {
  next(prefix: string): string;
}

export const systemClock: Clock = {
  nowIso: () => new Date().toISOString(),
};

export const randomIds: IdSource = {
  next(prefix: string): string {
    return `${prefix}_${randomBytes(16).toString("hex")}`;
  },
};

export function hashSecret(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function requestHash(operation: string, body: unknown): string {
  return hashSecret(`${operation}:${stableJson(body)}`);
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(",")}}`;
}
