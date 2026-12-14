const redactedFields = new Set([
  "authorization",
  "password",
  "secret",
  "token",
  "bearer",
  "jwt",
  "accesstoken",
  "credential",
  "guestcredential",
  "guest-credential",
  "cookie",
  "dateofbirth",
  "dob",
  "smtppassword",
  "recoverycode",
  "verificationcode",
  "recipient",
  "pushtoken",
  "previouspushtoken",
  "deliverychannel",
  "privatekey",
  "assertion",
]);

export function logInfo(
  event: string,
  fields: Readonly<Record<string, string | number | boolean>>,
): void {
  const safe: Record<string, string | number | boolean> = { level: "info", event };
  for (const [key, value] of Object.entries(fields)) {
    if (!redactedFields.has(key.toLowerCase())) {
      safe[key] = value;
    }
  }
  process.stdout.write(`${JSON.stringify(safe)}\n`);
}
