import { createTransport } from "nodemailer";
import type { SmtpConfig } from "./smtp-config.js";

export interface OutboundEmail {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
}

export interface EmailTransport {
  send(message: OutboundEmail): Promise<void>;
}

export function createSmtpTransport(config: SmtpConfig): EmailTransport {
  const transport = createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: {
      user: config.username,
      pass: config.password,
    },
  });
  return {
    async send(message) {
      await transport.sendMail({
        from: message.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
      });
    },
  };
}

export function smtpFailureKind(error: unknown): "transient" | "permanent" {
  if (typeof error !== "object" || error === null) {
    return "transient";
  }
  const record = error as { readonly code?: unknown; readonly responseCode?: unknown };
  const response = record.responseCode;
  if (typeof response === "number") {
    if (response === 421 || response === 450 || response === 451 || response === 452) {
      return "transient";
    }
    if (response >= 500 && response <= 599) {
      return "permanent";
    }
  }
  if (record.code === "EENVELOPE") {
    return "permanent";
  }
  if (
    record.code === "ECONNECTION" ||
    record.code === "ETIMEDOUT" ||
    record.code === "ESOCKET" ||
    record.code === "ECONNRESET" ||
    record.code === "EDNS"
  ) {
    return "transient";
  }
  return "transient";
}
