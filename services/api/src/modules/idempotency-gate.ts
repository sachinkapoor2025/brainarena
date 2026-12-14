import type { IdempotencyRecord } from "@brainarena/shared-types";
import type { IdempotencyRepository } from "./repositories.js";
import { classifyIdempotency } from "./identity/guest-merge.js";
import { serviceError, type ServiceResult } from "./result.js";

export type IdempotencyGate =
  | { readonly kind: "new" }
  | { readonly kind: "replay"; readonly record: IdempotencyRecord }
  | { readonly kind: "error"; readonly error: ServiceResult<never> };

export async function claimIdempotency(
  repository: IdempotencyRepository,
  key: string,
  operation: IdempotencyRecord["operation"],
  hash: string,
): Promise<IdempotencyGate> {
  const stored = await repository.find(key);
  if (stored !== null && stored.operation !== operation) {
    return {
      kind: "error",
      error: serviceError("conflict", "The idempotency key was used for a different operation."),
    };
  }
  const decision = classifyIdempotency(stored, hash);
  if (decision === "conflict") {
    return {
      kind: "error",
      error: serviceError("conflict", "The idempotency key was reused with a different request."),
    };
  }
  if (decision === "replay" && stored !== null) {
    return { kind: "replay", record: stored };
  }
  return { kind: "new" };
}
