import { evaluateCondition } from "./conditions.js";
import {
  ConditionalCheckFailedError,
  TransactionCanceledError,
  type DynamoPort,
  type DynamoPut,
  type DynamoQuery,
  type DynamoQueryPage,
} from "./port.js";

export interface MemoryDynamoPort extends DynamoPort {
  inspect(): readonly Record<string, unknown>[];
}

/**
 * In-process DynamoDB port for tests. Conditions and transactions are atomic
 * within this object. It does not open a network connection.
 */
export function createMemoryDynamoPort(): MemoryDynamoPort {
  const items = new Map<string, Record<string, unknown>>();
  return {
    async get(input) {
      return clone(items.get(itemId(input.tableName, input.key.pk, input.key.sk)) ?? null);
    },
    async put(input) {
      applyPut(items, input);
    },
    async query(input) {
      return queryItems(items, input);
    },
    async transactWrite(input) {
      const seen = new Set<string>();
      for (const put of input.puts) {
        if (put.tableName !== input.tableName) {
          throw new TransactionCanceledError();
        }
        const id = itemId(input.tableName, readKey(put.item).pk, readKey(put.item).sk);
        if (seen.has(id)) {
          throw new TransactionCanceledError();
        }
        seen.add(id);
        const current = items.get(id) ?? null;
        if (!evaluateCondition(current, put.condition)) {
          throw new TransactionCanceledError();
        }
      }
      for (const put of input.puts) {
        const key = readKey(put.item);
        items.set(itemId(input.tableName, key.pk, key.sk), clone(put.item) ?? put.item);
      }
    },
    inspect() {
      return [...items.values()].map((item) => clone(item) ?? item);
    },
  };
}

function applyPut(items: Map<string, Record<string, unknown>>, input: DynamoPut): void {
  const key = readKey(input.item);
  const id = itemId(input.tableName, key.pk, key.sk);
  if (!evaluateCondition(items.get(id) ?? null, input.condition)) {
    throw new ConditionalCheckFailedError();
  }
  items.set(id, clone(input.item) ?? input.item);
}

function queryItems(
  items: Map<string, Record<string, unknown>>,
  input: DynamoQuery,
): DynamoQueryPage {
  const matched = [...items.entries()]
    .filter(([id, item]) => {
      if (!id.startsWith(`${input.tableName}\u0000`)) {
        return false;
      }
      return (
        item.pk === input.pk &&
        (input.skPrefix === null ||
          (typeof item.sk === "string" && item.sk.startsWith(input.skPrefix)))
      );
    })
    .map(([, item]) => item)
    .sort((left, right) => String(left.sk).localeCompare(String(right.sk)));
  const cursor = input.cursor;
  const start =
    cursor === null
      ? 0
      : matched.findIndex((item) => item.pk === cursor.pk && item.sk === cursor.sk) + 1;
  const page = matched.slice(Math.max(start, 0), Math.max(start, 0) + input.limit);
  const last = page.at(-1);
  const more = Math.max(start, 0) + page.length < matched.length;
  return {
    items: page.map((item) => clone(item) ?? item),
    nextCursor: more && last !== undefined ? readKey(last) : null,
  };
}

function itemId(tableName: string, pk: string, sk: string): string {
  return `${tableName}\u0000${pk}\u0000${sk}`;
}

function readKey(item: Readonly<Record<string, unknown>>): { pk: string; sk: string } {
  if (typeof item.pk !== "string" || typeof item.sk !== "string") {
    throw new ConditionalCheckFailedError();
  }
  return { pk: item.pk, sk: item.sk };
}

function clone(item: Record<string, unknown> | null): Record<string, unknown> | null {
  return item === null ? null : structuredClone(item);
}
