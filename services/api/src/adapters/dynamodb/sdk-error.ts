import {
  PersistenceRejectedError,
  PersistenceUnavailableError,
} from "../../modules/persistence-error.js";
import { ConditionalCheckFailedError, TransactionCanceledError } from "./port.js";

const retryableNames = new Set([
  "ProvisionedThroughputExceededException",
  "ThrottlingException",
  "RequestLimitExceeded",
  "InternalServerError",
  "ServiceUnavailable",
  "TransactionInProgressException",
]);

const retryableReasons = new Set([
  "ThrottlingError",
  "ProvisionedThroughputExceeded",
  "TransactionConflict",
  "InternalServerError",
]);

/**
 * Maps a DynamoDB client failure to a local error. The original message is
 * dropped so tokens, credentials, and item bodies cannot reach logs.
 */
export function mapSdkError(error: unknown): Error {
  const name = readName(error);
  const reasons = readReasons(error);
  if (name === "ConditionalCheckFailedException" || reasons.includes("ConditionalCheckFailed")) {
    return name === "TransactionCanceledException"
      ? new TransactionCanceledError()
      : new ConditionalCheckFailedError();
  }
  if (name === "TransactionCanceledException") {
    if (reasons.some((reason) => retryableReasons.has(reason))) {
      return new PersistenceUnavailableError();
    }
    return new TransactionCanceledError();
  }
  if (retryableNames.has(name) || reasons.some((reason) => retryableReasons.has(reason))) {
    return new PersistenceUnavailableError();
  }
  if (name === "ValidationException" || name === "ResourceNotFoundException") {
    return new PersistenceRejectedError("DynamoDB rejected the request.");
  }
  return new PersistenceRejectedError("DynamoDB could not complete the request.");
}

function readName(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    typeof error.name === "string"
  ) {
    return error.name;
  }
  return "";
}

function readReasons(error: unknown): readonly string[] {
  if (typeof error !== "object" || error === null || !("CancellationReasons" in error)) {
    return [];
  }
  const reasons = error.CancellationReasons;
  if (!Array.isArray(reasons)) {
    return [];
  }
  return reasons.map((reason) => {
    if (
      typeof reason === "object" &&
      reason !== null &&
      "Code" in reason &&
      typeof reason.Code === "string"
    ) {
      return reason.Code;
    }
    return "";
  });
}
