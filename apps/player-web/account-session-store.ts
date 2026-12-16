import type { AccountSessionStore } from "@brainarena/player-ui";

const storageKey = "brainarena.account-session";

export function createBrowserAccountSessionStore(): AccountSessionStore {
  return {
    read: () => readStored(),
    write(token) {
      try {
        window.sessionStorage.setItem(storageKey, token);
      } catch {
        // A blocked store keeps the in-memory token for this page.
      }
    },
    clear() {
      try {
        window.sessionStorage.removeItem(storageKey);
      } catch {
        // Clearing a blocked store is a no-op.
      }
    },
  };
}

function readStored(): string | null {
  try {
    const token = window.sessionStorage.getItem(storageKey);
    if (token === null) {
      return null;
    }
    const trimmed = token.trim();
    if (trimmed.length === 0) {
      window.sessionStorage.removeItem(storageKey);
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}
