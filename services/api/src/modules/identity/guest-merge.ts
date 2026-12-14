import type { MergeState } from "@brainarena/shared-types";

export interface MergeCommand {
  readonly sessionKind: "server-issued" | "client-generated";
  readonly expired: boolean;
  readonly idempotencyKey: string;
  readonly points: number;
  readonly achievementIds: readonly string[];
}

export type MergeApplyResult =
  | { readonly ok: true; readonly state: MergeState; readonly pointsApplied: number }
  | {
      readonly ok: false;
      readonly state: MergeState;
      readonly code: "client_identity_rejected" | "session_expired" | "invalid_progress";
      readonly pointsApplied: 0;
    };

export function initialMergeState(): MergeState {
  return { status: "pending", idempotencyKey: null, points: 0, achievementIds: [] };
}

export function applyGuestMerge(state: MergeState, command: MergeCommand): MergeApplyResult {
  if (command.sessionKind !== "server-issued") {
    return { ok: false, state, code: "client_identity_rejected", pointsApplied: 0 };
  }
  if (!Number.isInteger(command.points) || command.points < 0) {
    return { ok: false, state, code: "invalid_progress", pointsApplied: 0 };
  }
  if (state.status === "completed" || state.status === "already_transferred") {
    return {
      ok: true,
      pointsApplied: 0,
      state: { ...state, status: "already_transferred" },
    };
  }
  if (state.status === "processing") {
    return { ok: true, state, pointsApplied: 0 };
  }
  if (command.expired) {
    return {
      ok: false,
      pointsApplied: 0,
      code: "session_expired",
      state: {
        ...state,
        status: "blocked_expired",
        idempotencyKey: command.idempotencyKey,
      },
    };
  }
  return {
    ok: true,
    pointsApplied: command.points,
    state: {
      status: "completed",
      idempotencyKey: command.idempotencyKey,
      points: command.points,
      achievementIds: command.achievementIds,
    },
  };
}

export function classifyIdempotency(
  stored: { readonly requestHash: string } | null,
  requestHash: string,
): "new" | "replay" | "conflict" {
  if (stored === null) {
    return "new";
  }
  return stored.requestHash === requestHash ? "replay" : "conflict";
}
