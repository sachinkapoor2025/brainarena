import { PersistenceRejectedError } from "../../modules/persistence-error.js";
import type { PageRequest } from "../../modules/repositories.js";
import type { DynamoKey } from "./port.js";

export function pageLimit(page: PageRequest | undefined): number {
  const limit = page?.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new PersistenceRejectedError("The page limit must be from 1 to 100.");
  }
  return limit;
}

export function encodeCursor(key: DynamoKey): string {
  return Buffer.from(`${key.pk}\n${key.sk}`, "utf8").toString("base64url");
}

export function decodeCursor(
  cursor: string | null | undefined,
  expectedPk: string,
): DynamoKey | null {
  if (cursor === null || cursor === undefined || cursor.length === 0) {
    return null;
  }
  if (cursor.length > 1024) {
    throw new PersistenceRejectedError("The page cursor is not valid.");
  }
  const decoded = decodeCursorText(cursor);
  const split = decoded.indexOf("\n");
  if (split < 1) {
    throw new PersistenceRejectedError("The page cursor is not valid.");
  }
  const pk = decoded.slice(0, split);
  const sk = decoded.slice(split + 1);
  if (pk !== expectedPk || sk.length === 0 || sk.includes("\n")) {
    throw new PersistenceRejectedError("The page cursor is not valid.");
  }
  return { pk, sk };
}

function decodeCursorText(cursor: string): string {
  try {
    return Buffer.from(cursor, "base64url").toString("utf8");
  } catch {
    throw new PersistenceRejectedError("The page cursor is not valid.");
  }
}
