import type { AppealStatus, ReportStatus } from "@brainarena/shared-types";

export const APPEAL_SLA_MS = 72 * 60 * 60 * 1000;

export interface AppealState {
  readonly status: AppealStatus;
  readonly submittedAt: string | null;
  readonly slaDueAt: string | null;
  readonly resolvedAt: string | null;
  readonly withinSla: boolean | null;
  readonly outcome: null;
}

export type AppealEvent =
  | { readonly type: "submit"; readonly clock: Clock; readonly explanation: string }
  | { readonly type: "start_review"; readonly clock: Clock }
  | { readonly type: "resolve"; readonly clock: Clock };

interface Clock {
  readonly source: string;
  readonly at: string;
}

export type AppealTransition =
  | { readonly ok: true; readonly state: AppealState }
  | {
      readonly ok: false;
      readonly code:
        | "validation_error"
        | "client_clock_rejected"
        | "appeal_exists"
        | "invalid_transition"
        | "policy_unconfigured";
    };

export function newAppeal(): AppealState {
  return {
    status: "eligible",
    submittedAt: null,
    slaDueAt: null,
    resolvedAt: null,
    withinSla: null,
    outcome: null,
  };
}

export function transitionAppeal(state: AppealState, event: AppealEvent): AppealTransition {
  if (event.clock.source !== "server") {
    return { ok: false, code: "client_clock_rejected" };
  }
  const at = Date.parse(event.clock.at);
  if (Number.isNaN(at)) {
    return { ok: false, code: "validation_error" };
  }
  switch (event.type) {
    case "submit":
      if (state.status !== "eligible") {
        return { ok: false, code: "appeal_exists" };
      }
      if (event.explanation.trim().length === 0) {
        return { ok: false, code: "validation_error" };
      }
      return {
        ok: true,
        state: {
          ...state,
          status: "submitted",
          submittedAt: new Date(at).toISOString(),
          slaDueAt: new Date(at + APPEAL_SLA_MS).toISOString(),
          outcome: null,
        },
      };
    case "start_review":
      if (state.status !== "submitted") {
        return { ok: false, code: "invalid_transition" };
      }
      return { ok: true, state: { ...state, status: "under_review" } };
    case "resolve":
      return { ok: false, code: "policy_unconfigured" };
    default: {
      const unreachable: never = event;
      return unreachable;
    }
  }
}

export function transitionReport(
  status: ReportStatus,
  event: "review" | "act" | "dismiss",
):
  | { readonly ok: true; readonly status: ReportStatus }
  | { readonly ok: false; readonly code: "invalid_transition" } {
  if (status === "submitted" && event === "review") {
    return { ok: true, status: "under_review" };
  }
  if (status === "under_review" && event === "act") {
    return { ok: true, status: "actioned" };
  }
  if (status === "under_review" && event === "dismiss") {
    return { ok: true, status: "dismissed" };
  }
  return { ok: false, code: "invalid_transition" };
}
