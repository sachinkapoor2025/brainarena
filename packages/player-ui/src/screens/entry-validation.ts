export interface EntryValues {
  email: string;
  password: string;
  birthYear: string;
  country: string;
  termsAccepted: boolean;
}

export interface FieldIssue {
  field: "email" | "password" | "birthYear" | "country" | "terms" | "code" | "displayName";
  message: string;
}

export type AgeCategory = "18+" | "15–17";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const previewNotices = {
  signIn: "Development preview. Sign-in was not sent. No session was created.",
  register: "Development preview. No account was created and no email was sent.",
  verify: "Development preview. This code was not checked. No account was verified.",
  reset: "Development preview. No reset email was sent.",
  guest: "Development-only guest preview. No server-issued guest session exists.",
  transfer:
    "Development preview. Progress was not transferred. No points were merged or duplicated.",
} as const;

export function deriveAgeCategory(birthYear: number, today: Date): AgeCategory | null {
  if (!Number.isInteger(birthYear)) {
    return null;
  }
  const age = today.getFullYear() - birthYear;
  if (age >= 18 && age <= 120) {
    return "18+";
  }
  if (age >= 15 && age <= 17) {
    return "15–17";
  }
  return null;
}

export function validateSignIn(values: Pick<EntryValues, "email" | "password">): FieldIssue[] {
  const issues: FieldIssue[] = [];
  if (!emailPattern.test(values.email.trim())) {
    issues.push({ field: "email", message: "Enter an email address." });
  }
  if (values.password.length === 0) {
    issues.push({ field: "password", message: "Enter a password." });
  }
  return issues;
}

export function validateRegistration(values: EntryValues, today: Date): FieldIssue[] {
  const issues: FieldIssue[] = [];
  if (!emailPattern.test(values.email.trim())) {
    issues.push({ field: "email", message: "Enter an email address." });
  }
  if (values.password.length < 12) {
    issues.push({ field: "password", message: "Use at least 12 characters." });
  }
  const year = Number(values.birthYear.trim());
  if (!/^\d{4}$/.test(values.birthYear.trim()) || deriveAgeCategory(year, today) === null) {
    issues.push({
      field: "birthYear",
      message: "Enter a birth year that derives to 15–17 or 18+.",
    });
  }
  if (values.country.trim().length === 0) {
    issues.push({ field: "country", message: "Enter a country." });
  }
  if (!values.termsAccepted) {
    issues.push({ field: "terms", message: "Confirm your country and Terms." });
  }
  return issues;
}

export function validateResetEmail(email: string): FieldIssue[] {
  if (!emailPattern.test(email.trim())) {
    return [{ field: "email", message: "Enter an email address." }];
  }
  return [];
}

export function validateVerificationCode(code: string): FieldIssue[] {
  if (code.trim().length === 0) {
    return [{ field: "code", message: "Enter the verification code." }];
  }
  return [];
}

export function issueFor(
  issues: readonly FieldIssue[],
  field: FieldIssue["field"],
): string | undefined {
  return issues.find((issue) => issue.field === field)?.message;
}

export function signInResult(
  issues: readonly FieldIssue[],
): { kind: "invalid" } | { kind: "preview"; notice: string } {
  if (issues.length > 0) {
    return { kind: "invalid" };
  }
  return { kind: "preview", notice: previewNotices.signIn };
}

export function registerResult(
  issues: readonly FieldIssue[],
): { kind: "invalid" } | { kind: "preview"; path: "/enter?panel=verify"; notice: string } {
  if (issues.length > 0) {
    return { kind: "invalid" };
  }
  return { kind: "preview", path: "/enter?panel=verify", notice: previewNotices.register };
}

export function resetResult(
  issues: readonly FieldIssue[],
): { kind: "invalid" } | { kind: "preview"; notice: string } {
  if (issues.length > 0) {
    return { kind: "invalid" };
  }
  return { kind: "preview", notice: previewNotices.reset };
}

export function verifyResult(
  issues: readonly FieldIssue[],
): { kind: "invalid" } | { kind: "preview"; notice: string } {
  if (issues.length > 0) {
    return { kind: "invalid" };
  }
  return { kind: "preview", notice: previewNotices.verify };
}

export function validateConnectedProfile(
  values: { displayName: string; birthYear: string; country: string },
  today: Date,
): FieldIssue[] {
  const issues: FieldIssue[] = [];
  const name = values.displayName.trim();
  if (name.length < 2 || name.length > 32) {
    issues.push({
      field: "displayName",
      message: "Enter a display name of 2 to 32 characters.",
    });
  }
  const year = Number(values.birthYear.trim());
  if (!/^\d{4}$/.test(values.birthYear.trim()) || deriveAgeCategory(year, today) === null) {
    issues.push({
      field: "birthYear",
      message: "Enter a birth year that derives to 15–17 or 18+.",
    });
  }
  if (!/^[A-Za-z]{2}$/.test(values.country.trim())) {
    issues.push({ field: "country", message: "Enter a two-letter country code." });
  }
  return issues;
}

export function guestMergeSentence(data: {
  readonly pointsApplied: number;
  readonly points: number;
  readonly session?: { readonly merge?: { readonly status?: string } };
}): string {
  if (
    data.session?.merge?.status === "already_transferred" ||
    (data.pointsApplied === 0 && data.points > 0)
  ) {
    return "Guest progress was already transferred. No points were added.";
  }
  if (data.pointsApplied === 0) {
    return "Guest progress was transferred. The guest session had no points to add.";
  }
  return "Guest progress was transferred.";
}

export function profileAgeCategory(birthYear: string, today: Date): "18+" | "15-17" | null {
  const derived = /^\d{4}$/.test(birthYear.trim())
    ? deriveAgeCategory(Number(birthYear.trim()), today)
    : null;
  if (derived === "18+") {
    return "18+";
  }
  if (derived === "15–17") {
    return "15-17";
  }
  return null;
}

export function guestPreviewDestination(): {
  path: "/home?preview=guest";
  sessionIssued: false;
} {
  return { path: "/home?preview=guest", sessionIssued: false };
}

export function transferConfirmResult(): {
  transferred: false;
  duplicatesCreated: false;
  notice: string;
} {
  return {
    transferred: false,
    duplicatesCreated: false,
    notice: previewNotices.transfer,
  };
}
