import type { AdminRole } from "@brainarena/shared-types";
import { authSignInSchema } from "@brainarena/shared-validation";
import { pendingAdministratorAccess } from "./admin-register.ts";
import { adminApiBase } from "./admin-api-base.ts";
import {
  accessCookie,
  adminAccessCookie,
  adminCsrfCookie,
  appendCookies,
  clearCookie,
  cookieSecure,
  csrfCookie,
  readCookie,
  type CookieWrite,
} from "./admin-cookies.ts";
import { createCsrfToken, originAllowed } from "./admin-csrf.ts";
import { readTrustedAdminOrigin } from "./admin-origin.ts";
import { adminRoleFromGroups, readAccessTokenClaims, sessionMaxAge } from "./admin-token.ts";

export interface AdminAuthSuccess {
  readonly signedIn: true;
  readonly role: AdminRole;
}

export interface AdminAuthFailure {
  readonly ok: false;
  readonly status: number;
  readonly code: string;
  readonly message: string;
}

export type AdminSignInResult =
  | { readonly ok: true; readonly data: AdminAuthSuccess; readonly cookies: readonly CookieWrite[] }
  | AdminAuthFailure;

export type AdminSessionResult =
  | {
      readonly signedIn: true;
      readonly role: AdminRole;
      readonly name: string | null;
      readonly createdAt: string | null;
      readonly csrfToken: string;
      readonly cookies: readonly CookieWrite[];
    }
  | {
      readonly signedIn: false;
      readonly expired: boolean;
      readonly unavailable: boolean;
      readonly csrfToken: string;
      readonly cookies: readonly CookieWrite[];
    };

export interface AdminSignOutResult {
  readonly cookies: readonly CookieWrite[];
  readonly hadSession: boolean;
  readonly upstreamRevoked: boolean;
}

const invalidCredentials = "The email or password is not valid.";
const unauthorizedRole = "This account is not an administrator.";

export async function signInAdmin(input: {
  readonly request: Request;
  readonly body: unknown;
  readonly fetchImpl?: typeof fetch;
  readonly nowSeconds?: number;
}): Promise<AdminSignInResult> {
  if (readTrustedAdminOrigin() === null) {
    return failure(503, "policy_unconfigured", "Authentication is unavailable.");
  }
  if (!originAllowed(input.request)) {
    return failure(403, "forbidden", "The request is not valid.");
  }
  const parsed = authSignInSchema.safeParse(input.body);
  if (!parsed.success) {
    return failure(400, "validation_error", "The request is not valid.");
  }
  const fetchImpl = input.fetchImpl ?? fetch;
  const signed = await postJson(fetchImpl, `${adminApiBase()}/auth/sign-in`, parsed.data);
  if (!signed.ok) {
    return signed.failure;
  }
  const token = readSignInToken(signed.body);
  if (token === null) {
    return signInFailure(signed.status, signed.body);
  }
  const claims = readAccessTokenClaims(token.accessToken);
  if (claims !== null && adminRoleFromGroups(claims.groups) === null) {
    return failure(
      403,
      "forbidden",
      claims.groups.length === 0 ? pendingAdministratorAccess : unauthorizedRole,
    );
  }
  const maxAge = sessionMaxAge({
    expiresIn: token.expiresIn,
    exp: claims?.exp ?? null,
    nowSeconds: input.nowSeconds ?? Math.floor(Date.now() / 1000),
  });
  if (maxAge === null) {
    return failure(401, "unauthenticated", "The session has expired.");
  }
  const admitted = await probeAdmin(fetchImpl, token.accessToken);
  if (!admitted.ok) {
    return admitted;
  }
  const secure = cookieSecure(input.request);
  const csrf = createCsrfToken();
  return {
    ok: true,
    data: { signedIn: true, role: admitted.role },
    cookies: [
      accessCookie({ token: token.accessToken, maxAge, secure }),
      csrfCookie({ token: csrf, maxAge, secure }),
    ],
  };
}

export async function readAdminSession(input: {
  readonly request: Request;
  readonly fetchImpl?: typeof fetch;
}): Promise<AdminSessionResult> {
  const secure = cookieSecure(input.request);
  const cookieHeader = input.request.headers.get("cookie");
  const existingCsrf = readCookie(cookieHeader, adminCsrfCookie);
  const csrfToken = existingCsrf ?? createCsrfToken();
  const cookies =
    existingCsrf === null ? [csrfCookie({ token: csrfToken, maxAge: 3600, secure })] : [];
  const session = readCookie(cookieHeader, adminAccessCookie);
  if (session === null) {
    return { signedIn: false, expired: false, unavailable: false, csrfToken, cookies };
  }
  const claims = readAccessTokenClaims(session);
  if (
    claims?.exp !== null &&
    claims?.exp !== undefined &&
    claims.exp <= Math.floor(Date.now() / 1000)
  ) {
    return {
      signedIn: false,
      expired: true,
      unavailable: false,
      csrfToken,
      cookies: [
        ...cookies,
        clearCookie(adminAccessCookie, secure, true),
        clearCookie(adminCsrfCookie, secure, false),
      ],
    };
  }
  const admitted = await probeAdmin(input.fetchImpl ?? fetch, session);
  if (!admitted.ok) {
    if (admitted.status === 401 || admitted.status === 403) {
      return {
        signedIn: false,
        expired: admitted.status === 401,
        unavailable: false,
        csrfToken,
        cookies: [
          ...cookies,
          clearCookie(adminAccessCookie, secure, true),
          clearCookie(adminCsrfCookie, secure, false),
        ],
      };
    }
    return {
      signedIn: false,
      expired: false,
      unavailable: true,
      csrfToken,
      cookies,
    };
  }
  const profile = await readAccountProfile(input.fetchImpl ?? fetch, session);
  return {
    signedIn: true,
    role: admitted.role,
    name: profile.name,
    createdAt: profile.createdAt,
    csrfToken,
    cookies,
  };
}

export async function probeWorkspaceSession(
  sessionToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<"authorized" | "unauthorized" | "unavailable"> {
  const admitted = await probeAdmin(fetchImpl, sessionToken);
  if (admitted.ok) {
    return "authorized";
  }
  if (admitted.status === 401 || admitted.status === 403) {
    return "unauthorized";
  }
  return "unavailable";
}

export async function signOutAdmin(input: {
  readonly request: Request;
  readonly fetchImpl?: typeof fetch;
}): Promise<AdminSignOutResult> {
  const secure = cookieSecure(input.request);
  const session = readCookie(input.request.headers.get("cookie"), adminAccessCookie);
  let upstreamRevoked = session === null;
  if (session !== null) {
    try {
      const response = await (input.fetchImpl ?? fetch)(`${adminApiBase()}/auth/sign-out`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${session}`,
        },
        cache: "no-store",
      });
      upstreamRevoked = response.ok;
    } catch {
      upstreamRevoked = false;
    }
  }
  return {
    cookies: [
      clearCookie(adminAccessCookie, secure, true),
      clearCookie(adminCsrfCookie, secure, false),
    ],
    hadSession: session !== null,
    upstreamRevoked,
  };
}

export function jsonWithCookies(
  body: unknown,
  status: number,
  cookies: readonly CookieWrite[],
): Response {
  const headers = new Headers({
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  appendCookies(headers, cookies);
  return new Response(JSON.stringify(body), { status, headers });
}

async function readAccountProfile(
  fetchImpl: typeof fetch,
  accessToken: string,
): Promise<{ readonly name: string | null; readonly createdAt: string | null }> {
  try {
    const response = await fetchImpl(`${adminApiBase()}/auth/account`, {
      method: "GET",
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    const body = (await response.json()) as {
      ok?: boolean;
      data?: { name?: unknown; createdAt?: unknown };
    };
    if (response.status !== 200 || body.ok !== true) {
      return { name: null, createdAt: null };
    }
    return {
      name: trustedName(body.data?.name),
      createdAt: trustedCreatedAt(body.data?.createdAt),
    };
  } catch {
    return { name: null, createdAt: null };
  }
}

function trustedName(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 120 ? trimmed : null;
}

function trustedCreatedAt(value: unknown): string | null {
  if (typeof value !== "string" || value.trim().length === 0) {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function probeAdmin(
  fetchImpl: typeof fetch,
  accessToken: string,
): Promise<{ ok: true; role: AdminRole } | AdminAuthFailure> {
  try {
    const response = await fetchImpl(`${adminApiBase()}/admin/platform`, {
      method: "GET",
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    const body = (await response.json()) as {
      ok?: boolean;
      data?: { viewer?: { role?: string } };
      error?: { code?: string; message?: string };
    };
    if (response.status === 401) {
      return failure(401, "unauthenticated", "A verified access token is required.");
    }
    if (response.status === 403 || body.error?.code === "forbidden") {
      return failure(403, "forbidden", unauthorizedRole);
    }
    if (response.status >= 500) {
      return failure(503, "policy_unconfigured", "Authentication is unavailable.");
    }
    const role = body.data?.viewer?.role;
    if (response.status !== 200 || body.ok !== true || !isAdminRole(role)) {
      return failure(403, "forbidden", unauthorizedRole);
    }
    return { ok: true, role };
  } catch {
    return failure(503, "policy_unconfigured", "Authentication is unavailable.");
  }
}

async function postJson(
  fetchImpl: typeof fetch,
  url: string,
  body: unknown,
): Promise<{ ok: true; status: number; body: unknown } | { ok: false; failure: AdminAuthFailure }> {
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

function readSignInToken(
  body: unknown,
): { readonly accessToken: string; readonly expiresIn: number } | null {
  if (typeof body !== "object" || body === null) {
    return null;
  }
  const record = body as { ok?: unknown; data?: unknown };
  if (record.ok !== true || typeof record.data !== "object" || record.data === null) {
    return null;
  }
  const data = record.data as {
    accessToken?: unknown;
    expiresIn?: unknown;
    tokenType?: unknown;
  };
  if (
    typeof data.accessToken !== "string" ||
    data.accessToken.length === 0 ||
    typeof data.expiresIn !== "number" ||
    data.tokenType !== "Bearer"
  ) {
    return null;
  }
  return { accessToken: data.accessToken, expiresIn: data.expiresIn };
}

function signInFailure(status: number, body: unknown): AdminAuthFailure {
  const code = readErrorCode(body);
  const message = readErrorMessage(body);
  if (code === "verification_required" || status === 403) {
    return failure(
      403,
      "verification_required",
      message ?? "Verify the email address before signing in.",
    );
  }
  if (code === "policy_unconfigured" || status === 503) {
    return failure(503, "policy_unconfigured", message ?? "Authentication is unavailable.");
  }
  if (code === "validation_error" || status === 400) {
    return failure(400, "validation_error", message ?? "The request is not valid.");
  }
  return failure(401, "unauthenticated", message ?? invalidCredentials);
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

function isAdminRole(value: string | undefined): value is AdminRole {
  return (
    value === "super_admin" ||
    value === "content_manager" ||
    value === "reviewer" ||
    value === "operations_manager"
  );
}

function failure(status: number, code: string, message: string): AdminAuthFailure {
  return { ok: false, status, code, message };
}
