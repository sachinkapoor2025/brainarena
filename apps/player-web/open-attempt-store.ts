import type { OpenAttemptStore } from "@brainarena/player-ui";

const storageKey = "brainarena.open-attempt";

export function createBrowserOpenAttemptStore(): OpenAttemptStore {
  return {
    read(challengeId) {
      const sessions = readAll();
      const sessionId = sessions[challengeId];
      return typeof sessionId === "string" && sessionId.length > 0 ? sessionId : null;
    },
    write(challengeId, sessionId) {
      const sessions = readAll();
      sessions[challengeId] = sessionId;
      writeAll(sessions);
    },
    clear(challengeId) {
      const sessions = readAll();
      delete sessions[challengeId];
      writeAll(sessions);
    },
  };
}

function readAll(): Record<string, string> {
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (stored === null) {
      return {};
    }
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const sessions: Record<string, string> = {};
    for (const [challengeId, sessionId] of Object.entries(parsed)) {
      if (typeof sessionId === "string") {
        sessions[challengeId] = sessionId;
      }
    }
    return sessions;
  } catch {
    return {};
  }
}

function writeAll(sessions: Record<string, string>): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(sessions));
  } catch {
    return;
  }
}
