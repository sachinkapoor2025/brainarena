import { authConfirmSchema, authSignUpSchema } from "@brainarena/shared-validation";
import { adminApiBase } from "./admin-api-base.ts";
import { originAllowed } from "./admin-csrf.ts";
import { isApprovedAdminEmail, officialCompanyEmailRequired } from "./admin-email-domains.ts";
import { readTrustedAdminOrigin } from "./admin-origin.ts";

export const pendingAdministratorAccess =
  "Your account has been created and is awaiting administrator access. After an administrator assigns a role, sign in again.";

export const registrationAccepted =
  "If this email can be registered, a verification code was sent. After you verify the email, tell an administrator that registration is complete.";

const registerKeys = new Set(["name", "email", "password", "confirmPassword"]);

export interface AdminRegisterFailure {
  readonly ok: false;
  readonly status: number;
  readonly code: string;
  readonly message: string;
}

export type AdminRegisterResult =
  | { readonly ok: true; readonly data: { readonly verificationRequired: true } }
  | AdminRegisterFailure;

export type AdminConfirmResult =
  { readonly ok: true; readonly data: { readonly confirmed: true } } | AdminRegisterFailure;

export function validateAdminRegistration(input: {
  readonly name: string;
  readonly email: string;
  readonly password: string;
  readonly confirmPassword: string;
}): string | null {
  if (input.name.trim().length < 2 || input.name.trim().length > 80) {
    return "Enter your name.";
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    return "Enter a work email.";
  }
  if (!isApprovedAdminEmail(input.email)) {
    return officialCompanyEmailRequired;
  }
  if (input.password.length < 8 || input.password.length > 128) {
    return "Use a password of at least 8 characters.";
  }
  if (input.password !== input.confirmPassword) {
    return "The passwords do not match.";
  }
  return null;
}

export function validateAdminVerification(input: {
  readonly email: string;
  readonly code: string;
}): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    return "Enter the work email used to create the account.";
  }
  if (!/^[A-Za-z0-9]{4,12}$/.test(input.code.trim())) {
    return "Enter the verification code from the email.";
  }
  return null;
}

export async function registerAdmin(input: {
  readonly request: Request;
  readonly body: unknown;
  readonly fetchImpl?: typeof fetch;
}): Promise<AdminRegisterResult> {
  if (readTrustedAdminOrigin() === null) {
    return failure(503, "policy_unconfigured", "Authentication is unavailable.");
  }
  if (!originAllowed(input.request)) {
    return failure(403, "forbidden", "The request is not valid.");
  }
  const parsed = readRegisterBody(input.body);
  if (parsed === null) {
    return failure(400, "validation_error", registrationValidationMessage(input.body));
  }
  const issue = validateAdminRegistration(parsed);
  if (issue !== null) {
    return failure(400, "validation_error", issue);
  }
  const upstream = authSignUpSchema.safeParse({
    name: parsed.name.trim(),
    email: parsed.email,
    password: parsed.password,
  });
  if (!upstream.success) {
    return failure(400, "validation_error", "The request is not valid.");
  }
  const created = await postJson(
    input.fetchImpl ?? fetch,
    `${adminApiBase()}/auth/sign-up`,
    upstream.data,
  );
  if (!created.ok) {
    return created.failure;
  }
  if (created.status === 200 && isVerificationRequired(created.body)) {
    return { ok: true, data: { verificationRequired: true } };
  }
  return registerFailure(created.status, created.body);
}

export async function confirmAdminRegistration(input: {
  readonly request: Request;
  readonly body: unknown;
  readonly fetchImpl?: typeof fetch;
}): Promise<AdminConfirmResult> {
  if (readTrustedAdminOrigin() === null) {
    return failure(503, "policy_unconfigured", "Authentication is unavailable.");
  }
  if (!originAllowed(input.request)) {
    return failure(403, "forbidden", "The request is not valid.");
  }
  const parsed = authConfirmSchema.safeParse(input.body);
  if (!parsed.success) {
    return failure(400, "validation_error", "Enter the verification code from the email.");
  }
  const confirmed = await postJson(
    input.fetchImpl ?? fetch,
    `${adminApiBase()}/auth/confirm`,
    parsed.data,
  );
  if (!confirmed.ok) {
    return confirmed.failure;
  }
  if (confirmed.status === 200 && isConfirmed(confirmed.body)) {
    return { ok: true, data: { confirmed: true } };
  }
  return confirmFailure(confirmed.status, confirmed.body);
}

function readRegisterBody(body: unknown): {
  readonly name: string;
  readonly email: string;
  readonly password: string;
  readonly confirmPassword: string;
} | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null;
  }
  const record = body as Record<string, unknown>;
  if (Object.keys(record).some((key) => !registerKeys.has(key))) {
    return null;
  }
  if (
    typeof record.name !== "string" ||
    typeof record.email !== "string" ||
    typeof record.password !== "string" ||
    typeof record.confirmPassword !== "string"
  ) {
    return null;
  }
  return {
    name: record.name,
    email: record.email,
    password: record.password,
    confirmPassword: record.confirmPassword,
  };
}

function registrationValidationMessage(body: unknown): string {
  const parsed = readRegisterBody(body);
  if (parsed === null) {
    return "The request is not valid.";
  }
  return validateAdminRegistration(parsed) ?? "The request is not valid.";
}

async function postJson(
  fetchImpl: typeof fetch,
  url: string,
  body: unknown,
): Promise<
  { ok: true; status: number; body: unknown } | { ok: false; failure: AdminRegisterFailure }
> {
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    return { ok: true, status: response.status, body: await response.json() };
  } catch {
    return {
      ok: false,
      failure: failure(503, "policy_unconfigured", "Authentication is unavailable."),
    };
  }
}

function isVerificationRequired(body: unknown): boolean {
  if (typeof body !== "object" || body === null) {
    return false;
  }
  const record = body as { ok?: unknown; data?: { verificationRequired?: unknown } };
  return record.ok === true && record.data?.verificationRequired === true;
}

function isConfirmed(body: unknown): boolean {
  if (typeof body !== "object" || body === null) {
    return false;
  }
  const record = body as { ok?: unknown; data?: { confirmed?: unknown } };
  return record.ok === true && record.data?.confirmed === true;
}

function registerFailure(status: number, body: unknown): AdminRegisterFailure {
  const code = readErrorCode(body);
  const message = readErrorMessage(body);
  if (code === "policy_unconfigured" || status === 503) {
    return failure(503, "policy_unconfigured", message ?? "Authentication is unavailable.");
  }
  if (code === "client_identity_rejected" || code === "validation_error" || status === 400) {
    return failure(400, "validation_error", message ?? "The account could not be created.");
  }
  return failure(503, "policy_unconfigured", "Authentication is unavailable.");
}

function confirmFailure(status: number, body: unknown): AdminRegisterFailure {
  const code = readErrorCode(body);
  const message = readErrorMessage(body);
  if (code === "policy_unconfigured" || status === 503) {
    return failure(503, "policy_unconfigured", message ?? "Authentication is unavailable.");
  }
  if (code === "validation_error" || status === 400) {
    return failure(400, "validation_error", message ?? "The code is not valid.");
  }
  return failure(503, "policy_unconfigured", "Authentication is unavailable.");
}

function readErrorCode(body: unknown): string | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const error = (body as { error?: { code?: unknown } }).error;
  return typeof error?.code === "string" ? error.code : null;
}

function readErrorMessage(body: unknown): string | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const error = (body as { error?: { message?: unknown } }).error;
  return typeof error?.message === "string" ? error.message : null;
}

function failure(status: number, code: string, message: string): AdminRegisterFailure {
  return { ok: false, status, code, message };
}
