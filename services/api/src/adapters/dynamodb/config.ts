export type PersistenceMode = "memory" | "dynamodb";

export interface DynamoConfig {
  readonly region: string;
  readonly tableName: string;
}

const regionPattern = /^[a-z]{2}(?:-[a-z]+)+-\d+$/;
const tablePattern = /^[A-Za-z0-9_.-]{3,255}$/;

export function readPersistenceMode(env: NodeJS.ProcessEnv): PersistenceMode {
  const value = env.BRAINARENA_PERSISTENCE;
  if (value === undefined || value.length === 0 || value === "memory") {
    return "memory";
  }
  if (value === "dynamodb") {
    return "dynamodb";
  }
  throw new Error("BRAINARENA_PERSISTENCE must be memory or dynamodb.");
}

export function readDynamoConfig(
  env: NodeJS.ProcessEnv,
): { ok: true; config: DynamoConfig } | { ok: false; message: string } {
  const region = env.BRAINARENA_AWS_REGION ?? "";
  const tableName = env.BRAINARENA_DYNAMODB_TABLE_NAME ?? "";
  if (!regionPattern.test(region)) {
    return {
      ok: false,
      message: "BRAINARENA_AWS_REGION is required when persistence is dynamodb.",
    };
  }
  if (!tablePattern.test(tableName)) {
    return {
      ok: false,
      message: "BRAINARENA_DYNAMODB_TABLE_NAME is required when persistence is dynamodb.",
    };
  }
  return { ok: true, config: { region, tableName } };
}
