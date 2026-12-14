export const deletionPreviewKind = "development-preview" as const;

export type DeletionPhase = "request" | "pending" | "cancelled" | "expired" | "unavailable";

export const deletionPhrase = "DELETE";
export const sampleGraceDate = "2026-12-25 UTC";

export function requestDeletionPreview(input: { phrase: string; password: string }) {
  if (input.phrase !== deletionPhrase) {
    return {
      ok: false as const,
      deleted: false as const,
      phase: "request" as const,
      message: "Type DELETE to preview the request.",
    };
  }
  if (input.password.trim().length === 0) {
    return {
      ok: false as const,
      deleted: false as const,
      phase: "request" as const,
      message:
        "Enter a password to preview re-authentication. It is not checked against an account.",
    };
  }
  return {
    ok: true as const,
    deleted: false as const,
    phase: "pending" as const,
    finalDate: sampleGraceDate,
    message:
      "Preview only. No deletion was requested. The sample grace date is 2026-12-25 UTC from the artboard.",
  };
}

export function cancelDeletionPreview() {
  return {
    ok: true as const,
    deleted: false as const,
    phase: "cancelled" as const,
    message: "Preview only. Nothing was cancelled because no account deletion was requested.",
  };
}

export function viewDeletionPhase(phase: DeletionPhase) {
  return {
    kind: deletionPreviewKind,
    phase,
    deleted: false as const,
    accountRemoved: false as const,
  };
}
