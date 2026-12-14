export const persistenceConflictCodes = [
  "guest_merge_conflict",
  "duplicate_award",
  "deletion_conflict",
  "deletion_finalized_blocked",
  "revision_conflict",
  "idempotency_conflict",
  "award_rejected",
  "credential_conflict",
  "conditional_failed",
] as const;

export type PersistenceConflictCode = (typeof persistenceConflictCodes)[number];

export class PersistenceConflictError extends Error {
  readonly persistenceCode: PersistenceConflictCode;

  constructor(code: PersistenceConflictCode) {
    super(code);
    this.name = "PersistenceConflictError";
    this.persistenceCode = code;
  }
}

export class PersistenceUnavailableError extends Error {
  readonly retryable = true;

  constructor(message = "DynamoDB is temporarily unavailable.") {
    super(message);
    this.name = "PersistenceUnavailableError";
  }
}

export class PersistenceRejectedError extends Error {
  readonly retryable = false;

  constructor(message: string) {
    super(message);
    this.name = "PersistenceRejectedError";
  }
}

export function isPersistenceConflict(
  error: unknown,
  code?: PersistenceConflictCode,
): error is PersistenceConflictError {
  if (!(error instanceof PersistenceConflictError)) {
    return false;
  }
  return code === undefined || error.persistenceCode === code;
}

export function isSubjectTaken(error: unknown): boolean {
  return error instanceof Error && error.message === "cognito_subject_taken";
}

export function isSubjectChanged(error: unknown): boolean {
  return error instanceof Error && error.message === "player_subject_changed";
}
