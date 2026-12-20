const csrfCookie = "ba_admin_csrf";

export async function adminApiFetch(input: string, init?: RequestInit): Promise<Response> {
  const method = (init?.method ?? "GET").toUpperCase();
  const headers = new Headers(init?.headers);
  if (method !== "GET" && method !== "HEAD") {
    const csrf = readBrowserCookie(csrfCookie);
    if (csrf !== null) {
      headers.set("x-brainarena-csrf", csrf);
    }
  }
  const response = await fetch(input, {
    ...init,
    headers,
    credentials: "same-origin",
    cache: init?.cache ?? "no-store",
  });
  if (
    response.status === 401 &&
    typeof window !== "undefined" &&
    !window.location.pathname.startsWith("/login") &&
    !window.location.pathname.startsWith("/register")
  ) {
    window.location.assign("/login?expired=1");
  }
  return response;
}

export function readBrowserCookie(name: string): string | null {
  if (typeof document === "undefined") {
    return null;
  }
  for (const part of document.cookie.split(";")) {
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
