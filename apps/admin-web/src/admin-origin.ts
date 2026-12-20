export const adminPublicOriginEnv = "BRAINARENA_ADMIN_PUBLIC_ORIGIN";

export function readTrustedAdminOrigin(
  configured: string | undefined = process.env.BRAINARENA_ADMIN_PUBLIC_ORIGIN,
): string | null {
  if (configured === undefined) {
    return null;
  }
  const trimmed = configured.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    if (url.username.length > 0 || url.password.length > 0) {
      return null;
    }
    if (url.search.length > 0 || url.hash.length > 0) {
      return null;
    }
    if (trimmed.replace(/\/$/, "") !== url.origin) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

export function isLoopbackHttpOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return url.protocol === "http:" && isLoopbackHostname(url.hostname);
  } catch {
    return false;
  }
}

function isLoopbackHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}
