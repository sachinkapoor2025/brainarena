import { isLoopbackHttpOrigin, readTrustedAdminOrigin } from "./admin-origin.ts";

export const adminAccessCookie = "ba_admin_access";
export const adminCsrfCookie = "ba_admin_csrf";

export interface CookieWrite {
  readonly name: string;
  readonly value: string;
  readonly httpOnly: boolean;
  readonly secure: boolean;
  readonly sameSite: "Lax";
  readonly path: "/";
  readonly maxAge: number;
}

export function readCookie(header: string | null, name: string): string | null {
  if (header === null || header.trim().length === 0) {
    return null;
  }
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const separator = trimmed.indexOf("=");
    if (separator <= 0) {
      continue;
    }
    if (trimmed.slice(0, separator) === name) {
      const value = trimmed.slice(separator + 1).trim();
      return value.length === 0 ? null : value;
    }
  }
  return null;
}

export function requestSignalsHttps(request: Request): boolean {
  try {
    if (new URL(request.url).protocol === "https:") {
      return true;
    }
  } catch {
    // Ignore a malformed request URL and continue with forwarded headers.
  }
  if (forwardedProtoIncludesHttps(request.headers.get("x-forwarded-proto"))) {
    return true;
  }
  if (request.headers.get("x-forwarded-ssl")?.trim().toLowerCase() === "on") {
    return true;
  }
  return forwardedHeaderIncludesHttps(request.headers.get("forwarded"));
}

export function cookieSecure(
  request: Request,
  publicOrigin: string | null = readTrustedAdminOrigin(),
): boolean {
  if (publicOrigin !== null) {
    try {
      if (new URL(publicOrigin).protocol === "https:") {
        return true;
      }
    } catch {
      // Fall through to request signals when the configured origin cannot be parsed.
    }
    if (isLoopbackHttpOrigin(publicOrigin)) {
      return false;
    }
  }
  return requestSignalsHttps(request);
}

export function accessCookie(input: {
  readonly token: string;
  readonly maxAge: number;
  readonly secure: boolean;
}): CookieWrite {
  return {
    name: adminAccessCookie,
    value: input.token,
    httpOnly: true,
    secure: input.secure,
    sameSite: "Lax",
    path: "/",
    maxAge: input.maxAge,
  };
}

export function csrfCookie(input: {
  readonly token: string;
  readonly maxAge: number;
  readonly secure: boolean;
}): CookieWrite {
  return {
    name: adminCsrfCookie,
    value: input.token,
    httpOnly: false,
    secure: input.secure,
    sameSite: "Lax",
    path: "/",
    maxAge: input.maxAge,
  };
}

export function clearCookie(name: string, secure: boolean, httpOnly: boolean): CookieWrite {
  return {
    name,
    value: "",
    httpOnly,
    secure,
    sameSite: "Lax",
    path: "/",
    maxAge: 0,
  };
}

export function serializeCookie(cookie: CookieWrite): string {
  const parts = [
    `${cookie.name}=${cookie.value}`,
    `Path=${cookie.path}`,
    `Max-Age=${String(cookie.maxAge)}`,
    `SameSite=${cookie.sameSite}`,
  ];
  if (cookie.httpOnly) {
    parts.push("HttpOnly");
  }
  if (cookie.secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function appendCookies(headers: Headers, cookies: readonly CookieWrite[]): void {
  for (const cookie of cookies) {
    headers.append("set-cookie", serializeCookie(cookie));
  }
}

function forwardedProtoIncludesHttps(value: string | null): boolean {
  if (value === null || value.trim().length === 0) {
    return false;
  }
  return value.split(",").some((part) => part.trim().toLowerCase() === "https");
}

function forwardedHeaderIncludesHttps(value: string | null): boolean {
  if (value === null || value.trim().length === 0) {
    return false;
  }
  return value.split(",").some((entry) =>
    entry.split(";").some((pair) => {
      const separator = pair.indexOf("=");
      if (separator <= 0) {
        return false;
      }
      const name = pair.slice(0, separator).trim().toLowerCase();
      const proto = pair
        .slice(separator + 1)
        .trim()
        .replaceAll('"', "")
        .toLowerCase();
      return name === "proto" && proto === "https";
    }),
  );
}
