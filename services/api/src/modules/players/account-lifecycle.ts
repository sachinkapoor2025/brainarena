import type {
  AccountState,
  AgeCategory,
  AiHelperPreferences,
  NotificationPreferences,
  PrivacyPreferences,
} from "@brainarena/shared-types";

export type AccountEvent =
  | { readonly type: "verify_email" }
  | { readonly type: "restrict" }
  | { readonly type: "lift_restriction" }
  | { readonly type: "suspend" }
  | { readonly type: "reinstate" }
  | { readonly type: "request_deletion"; readonly graceEndsAt: string }
  | { readonly type: "cancel_deletion" }
  | { readonly type: "finalize_deletion"; readonly at: string };

export type AccountTransition =
  | { readonly ok: true; readonly state: AccountState }
  | {
      readonly ok: false;
      readonly code:
        "invalid_transition" | "grace_period_open" | "account_unavailable" | "validation_error";
    };

export function newRegisteredAccount(): AccountState {
  return {
    status: "pending_verification",
    graceEndsAt: null,
    publicProfileVisible: true,
    sessionsRevoked: false,
  };
}

export function defaultAiHelper(): AiHelperPreferences {
  return { nudges: false, postCaseExplanation: false, strictSolo: false };
}

export function defaultNotificationPreferences(): NotificationPreferences {
  return {
    dailyCase: false,
    engagement: false,
    promotionalEmail: false,
    quietHours: { enabled: false, start: "22:00", end: "07:00", timeZone: "UTC" },
  };
}

export function defaultPrivacy(ageCategory: AgeCategory): PrivacyPreferences {
  if (ageCategory === "15-17") {
    return {
      worldLeaderboardVisibility: false,
      showRegisteredCountry: false,
      spoilerFreeShareCards: true,
    };
  }
  return {
    worldLeaderboardVisibility: true,
    showRegisteredCountry: true,
    spoilerFreeShareCards: true,
  };
}

export function transitionAccount(state: AccountState, event: AccountEvent): AccountTransition {
  if (state.status === "deleted") {
    return { ok: false, code: "account_unavailable" };
  }
  switch (event.type) {
    case "verify_email":
      return state.status === "pending_verification"
        ? ok({ ...state, status: "active" })
        : invalid();
    case "restrict":
      return state.status === "active" ? ok({ ...state, status: "restricted" }) : invalid();
    case "lift_restriction":
      return state.status === "restricted" ? ok({ ...state, status: "active" }) : invalid();
    case "suspend":
      return state.status === "active" || state.status === "restricted"
        ? ok({ ...state, status: "suspended" })
        : invalid();
    case "reinstate":
      return state.status === "suspended" ? ok({ ...state, status: "active" }) : invalid();
    case "request_deletion":
      if (state.status === "deletion_grace") {
        return ok(state);
      }
      if (state.status !== "active") {
        return invalid();
      }
      if (Number.isNaN(Date.parse(event.graceEndsAt))) {
        return { ok: false, code: "validation_error" };
      }
      return ok({
        ...state,
        status: "deletion_grace",
        graceEndsAt: event.graceEndsAt,
      });
    case "cancel_deletion":
      if (state.status === "active") {
        return ok(state);
      }
      if (state.status !== "deletion_grace") {
        return invalid();
      }
      return ok({ ...state, status: "active", graceEndsAt: null });
    case "finalize_deletion": {
      if (state.status !== "deletion_grace" || state.graceEndsAt === null) {
        return invalid();
      }
      const at = Date.parse(event.at);
      const graceEnds = Date.parse(state.graceEndsAt);
      if (Number.isNaN(at) || Number.isNaN(graceEnds)) {
        return { ok: false, code: "validation_error" };
      }
      if (at < graceEnds) {
        return { ok: false, code: "grace_period_open" };
      }
      return ok({
        status: "deleted",
        graceEndsAt: state.graceEndsAt,
        publicProfileVisible: false,
        sessionsRevoked: true,
      });
    }
    default: {
      const unreachable: never = event;
      return unreachable;
    }
  }
}

function ok(state: AccountState): AccountTransition {
  return { ok: true, state };
}

function invalid(): AccountTransition {
  return { ok: false, code: "invalid_transition" };
}
