export type ModerationPanelState = "restricted" | "invalid" | "unavailable";

export function moderationPanelState(code: string): ModerationPanelState {
  if (code === "unauthenticated" || code === "forbidden") {
    return "restricted";
  }
  if (
    code === "not_found" ||
    code === "validation_error" ||
    code === "invalid_transition" ||
    code === "client_identity_rejected" ||
    code === "client_clock_rejected"
  ) {
    return "invalid";
  }
  return "unavailable";
}
