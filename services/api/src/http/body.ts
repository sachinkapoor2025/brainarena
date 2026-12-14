import type { IncomingMessage } from "node:http";

export async function readJson(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 16_384) {
      throw new Error("body_too_large");
    }
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (text.length === 0) {
    return {};
  }
  return JSON.parse(text) as unknown;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function headerValue(request: IncomingMessage, name: string): string | null {
  const value = request.headers[name];
  if (typeof value === "string" && value.trim().length > 0) {
    return value.trim();
  }
  return null;
}

export type PresentedCredential =
  | { readonly kind: "none" }
  | { readonly kind: "guest"; readonly credential: string }
  | { readonly kind: "bearer"; readonly token: string }
  | { readonly kind: "rejected" };

export function presentedCredential(request: IncomingMessage): PresentedCredential {
  const header = headerValue(request, "authorization");
  if (header === null) {
    return { kind: "none" };
  }
  const guest = /^Guest\s+(\S+)$/i.exec(header);
  const guestSecret = guest?.[1];
  if (guestSecret !== undefined) {
    return { kind: "guest", credential: guestSecret };
  }
  const bearer = /^Bearer\s+(\S+)$/i.exec(header);
  const token = bearer?.[1];
  if (token !== undefined) {
    return { kind: "bearer", token };
  }
  return { kind: "rejected" };
}

export function guestCredentialHeader(request: IncomingMessage): string | null {
  return headerValue(request, "guest-credential");
}
