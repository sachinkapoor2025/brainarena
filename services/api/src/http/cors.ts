import type { IncomingMessage, ServerResponse } from "node:http";
import { headerValue } from "./body.js";

const loopbackOrigin = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/;

/**
 * Allows the local player web app to call this process from a loopback page.
 * Other origins receive no allow-origin header.
 */
export function applyLoopbackCors(request: IncomingMessage, response: ServerResponse): boolean {
  const origin = allowedOrigin(request);
  if (origin !== null) {
    response.setHeader("access-control-allow-origin", origin);
    response.setHeader("vary", "origin");
    response.setHeader(
      "access-control-allow-headers",
      "authorization, content-type, idempotency-key, guest-credential",
    );
    response.setHeader("access-control-allow-methods", "GET, POST, PATCH, OPTIONS");
  }
  if (request.method === "OPTIONS") {
    response.writeHead(204);
    response.end();
    return true;
  }
  return false;
}

function allowedOrigin(request: IncomingMessage): string | null {
  const origin = headerValue(request, "origin");
  if (origin === null || !loopbackOrigin.test(origin)) {
    return null;
  }
  return origin;
}
