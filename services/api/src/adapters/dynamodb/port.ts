import type { WriteCondition } from "./conditions.js";

export interface DynamoKey {
  readonly pk: string;
  readonly sk: string;
}

export interface DynamoGet {
  readonly tableName: string;
  readonly key: DynamoKey;
}

export interface DynamoPut {
  readonly tableName: string;
  readonly item: Record<string, unknown>;
  readonly condition: WriteCondition;
}

export interface DynamoQuery {
  readonly tableName: string;
  readonly pk: string;
  readonly skPrefix: string | null;
  readonly limit: number;
  readonly cursor: DynamoKey | null;
}

export interface DynamoQueryPage {
  readonly items: readonly Record<string, unknown>[];
  readonly nextCursor: DynamoKey | null;
}

export interface DynamoTransact {
  readonly tableName: string;
  readonly puts: readonly DynamoPut[];
}

/**
 * The persistence port has no scan and no delete. Business expiry and account
 * deletion do not use item removal.
 */
export interface DynamoPort {
  get(input: DynamoGet): Promise<Record<string, unknown> | null>;
  put(input: DynamoPut): Promise<void>;
  query(input: DynamoQuery): Promise<DynamoQueryPage>;
  transactWrite(input: DynamoTransact): Promise<void>;
}

export class ConditionalCheckFailedError extends Error {
  constructor() {
    super("conditional_check_failed");
    this.name = "ConditionalCheckFailedError";
  }
}

export class TransactionCanceledError extends Error {
  constructor() {
    super("transaction_canceled");
    this.name = "TransactionCanceledError";
  }
}

export function isConditionalFailure(error: unknown): boolean {
  return error instanceof ConditionalCheckFailedError || error instanceof TransactionCanceledError;
}
