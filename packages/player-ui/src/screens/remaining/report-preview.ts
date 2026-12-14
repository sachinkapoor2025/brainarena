export const reportPreviewKind = "development-preview" as const;

export const reportTargets = [
  { id: "profile", label: "Player Profile" },
  { id: "display-name", label: "Display Name" },
  { id: "idea", label: "Idea Lab Submission" },
] as const;

export const reportReasons = [
  { id: "harassment", label: "Harassment or Abuse" },
  { id: "spam", label: "Spam or Promo Links" },
  { id: "spoiler", label: "Spoiler / Inappropriate Bio" },
] as const;

export type ReportTarget = (typeof reportTargets)[number]["id"];
export type ReportReason = (typeof reportReasons)[number]["id"];

export interface PreviewAttachment {
  name: string;
  type: string;
  bytes: number;
}

const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const maxAttachments = 3;
const maxBytes = 5 * 1024 * 1024;

export function validateReport(input: {
  target: ReportTarget | null;
  reason: ReportReason | null;
}) {
  const errors: string[] = [];
  if (input.target === null) {
    errors.push("Choose what to report.");
  }
  if (input.reason === null) {
    errors.push("Choose a reason.");
  }
  return { ok: errors.length === 0, errors };
}

export function submitReportPreview(input: {
  target: ReportTarget | null;
  reason: ReportReason | null;
  explanation: string;
}) {
  const validation = validateReport(input);
  if (!validation.ok) {
    return { sent: false as const, ok: false as const, errors: validation.errors };
  }
  return {
    sent: false as const,
    ok: true as const,
    errors: [],
    message: "Preview only. No report was submitted and no case was opened.",
  };
}

export function attachmentError(files: readonly PreviewAttachment[]): string | null {
  if (files.length > maxAttachments) {
    return "Max 3 attachments.";
  }
  for (const file of files) {
    if (!allowedTypes.has(file.type)) {
      return "Allowed: JPEG, PNG, WebP, PDF.";
    }
    if (file.bytes > maxBytes) {
      return "File exceeds 5 MB.";
    }
  }
  return null;
}

export function submitAppealPreview(input: {
  explanation: string;
  attachments: readonly PreviewAttachment[];
}) {
  const errors: string[] = [];
  if (input.explanation.trim().length === 0) {
    errors.push("Write an appeal explanation.");
  }
  const fileError = attachmentError(input.attachments);
  if (fileError !== null) {
    errors.push(fileError);
  }
  if (errors.length > 0) {
    return {
      filed: false as const,
      ok: false as const,
      slaStarted: false as const,
      errors,
    };
  }
  return {
    filed: false as const,
    ok: true as const,
    slaStarted: false as const,
    errors: [],
    message: "Preview only. No appeal was filed and no 72-hour review was started.",
  };
}

export const sampleReportStatus = {
  kind: reportPreviewKind,
  reference: "Sample #RPT-8821",
  caseReference: "Sample #CASE-4088",
  filedByPlayer: false as const,
  outcomePromised: false as const,
  notice:
    "Sample status from the artboard. It is not a report you filed, and no moderation outcome is promised.",
} as const;
