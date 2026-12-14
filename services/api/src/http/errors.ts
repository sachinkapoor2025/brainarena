import type { ApiErrorCode } from "@brainarena/shared-types";

const statuses: Record<ApiErrorCode, number> = {
  validation_error: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  duplicate_award: 409,
  hint_limit: 409,
  invalid_hint_count: 409,
  invalid_incorrect_count: 400,
  invalid_transition: 409,
  session_expired: 409,
  client_score_rejected: 400,
  client_identity_rejected: 400,
  grace_period_open: 409,
  appeal_exists: 409,
  account_unavailable: 409,
  client_clock_rejected: 400,
  invalid_progress: 400,
  policy_unconfigured: 503,
  verification_required: 403,
};

export function statusForError(code: ApiErrorCode): number {
  return statuses[code];
}
