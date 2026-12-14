import type { ApiErrorCode } from "@brainarena/shared-types";

export type ServiceResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly code: ApiErrorCode; readonly message: string };

export function serviceError(
  code: ApiErrorCode,
  message: string,
): { readonly ok: false; readonly code: ApiErrorCode; readonly message: string } {
  return { ok: false, code, message };
}
