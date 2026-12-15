import type { GuestSessionStore, StoredGuestSession } from "@brainarena/player-ui";

const storageKey = "brainarena.guest-session";

export function createBrowserGuestSessionStore(): GuestSessionStore {
  return {
    read: () => readStored(),
    write(session) {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(session));
      } catch {
        // A blocked store keeps the in-memory session for this page.
      }
    },
    clear() {
      try {
        window.localStorage.removeItem(storageKey);
      } catch {
        // Clearing a blocked store is a no-op.
      }
    },
  };
}

function readStored(): StoredGuestSession | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === null) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    const session = storedSession(parsed);
    if (session === null) {
      window.localStorage.removeItem(storageKey);
    }
    return session;
  } catch {
    return null;
  }
}

function storedSession(value: unknown): StoredGuestSession | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const credential = optionalSecret(record["credential"]);
  const sessionId = optionalSecret(record["sessionId"]);
  const idempotencyKey = optionalSecret(record["idempotencyKey"]);
  if (credential === undefined || sessionId === undefined || idempotencyKey === undefined) {
    return null;
  }
  if (credential === null && sessionId !== null) {
    return null;
  }
  return { credential, sessionId, idempotencyKey };
}

function optionalSecret(value: unknown): string | null | undefined {
  if (value === null) {
    return null;
  }
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}
