import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Application } from "../app.js";
import { applyLoopbackCors } from "../http/cors.js";
import { logInfo } from "../logging/log.js";

export interface HttpApiResult {
  readonly statusCode: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
  readonly isBase64Encoded: false;
}

const methods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

/**
 * Runs one API Gateway HTTP API payload 2.0 event through the same application
 * the local server uses. This function does not listen on a port.
 */
export async function dispatchApiEvent(
  event: unknown,
  application: Application | null,
): Promise<HttpApiResult> {
  if (application === null) {
    return jsonResult(503, {
      ok: false,
      error: { code: "policy_unconfigured", message: "The API is not configured." },
    });
  }
  const request = requestFromEvent(event);
  if (request === null) {
    logInfo("api_event_rejected", { code: "validation_error" });
    return jsonResult(400, {
      ok: false,
      error: { code: "validation_error", message: "The request is not valid." },
    });
  }
  const captured = captureResponse();
  try {
    if (applyLoopbackCors(request, captured.response)) {
      return captured.toResult();
    }
    await application.handle(request, captured.response);
    return captured.toResult();
  } catch {
    logInfo("request_failed", { code: "internal_error" });
    return jsonResult(500, {
      error: "internal_error",
      message: "An internal server error occurred.",
    });
  }
}

function requestFromEvent(event: unknown): IncomingMessage | null {
  if (!isRecord(event) || event["version"] !== "2.0") {
    return null;
  }
  const context = event["requestContext"];
  const http = isRecord(context) ? context["http"] : undefined;
  const method = isRecord(http) ? contextMethod(http["method"]) : null;
  const rawPath = event["rawPath"];
  if (method === null || typeof rawPath !== "string" || !rawPath.startsWith("/")) {
    return null;
  }
  const query = queryFromEvent(event);
  if (query === null) {
    return null;
  }
  const body = bodyFromEvent(event);
  if (body === null) {
    return null;
  }
  const stream = Readable.from(body.length > 0 ? [body] : []);
  const request = stream as IncomingMessage;
  request.method = method;
  request.url = query.length > 0 ? `${rawPath}?${query}` : rawPath;
  request.headers = headersFromEvent(event);
  return request;
}

function queryFromEvent(event: Record<string, unknown>): string | null {
  if (typeof event["rawQueryString"] === "string") {
    return event["rawQueryString"];
  }
  const parameters = event["queryStringParameters"];
  if (parameters === undefined || parameters === null) {
    return "";
  }
  if (!isRecord(parameters)) {
    return null;
  }
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(parameters)) {
    if (typeof value !== "string") {
      return null;
    }
    search.append(key, value);
  }
  return search.toString();
}

function bodyFromEvent(event: Record<string, unknown>): Buffer | null {
  const body = event["body"];
  if (body === undefined || body === null) {
    return Buffer.alloc(0);
  }
  if (typeof body !== "string") {
    return null;
  }
  if (event["isBase64Encoded"] === true) {
    return Buffer.from(body, "base64");
  }
  return Buffer.from(body);
}

function headersFromEvent(event: Record<string, unknown>): IncomingMessage["headers"] {
  const headers: Record<string, string> = {};
  const source = event["headers"];
  if (isRecord(source)) {
    for (const [name, value] of Object.entries(source)) {
      if (typeof value === "string") {
        headers[name.toLowerCase()] = value;
      }
    }
  }
  const cookies = event["cookies"];
  if (headers["cookie"] === undefined && Array.isArray(cookies)) {
    const parts = cookies.filter((cookie): cookie is string => typeof cookie === "string");
    if (parts.length > 0) {
      headers["cookie"] = parts.join("; ");
    }
  }
  return headers;
}

function contextMethod(value: unknown): string | null {
  if (typeof value !== "string" || !methods.has(value)) {
    return null;
  }
  return value;
}

function captureResponse(): {
  readonly response: ServerResponse;
  toResult(): HttpApiResult;
} {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body = "";
  let sent = false;
  const response = {
    get headersSent() {
      return sent;
    },
    setHeader(name: string, value: number | string | readonly string[]) {
      headers[name.toLowerCase()] = Array.isArray(value) ? value.join(",") : String(value);
    },
    writeHead(
      status: number,
      extra?: Readonly<Record<string, number | string | readonly string[]>>,
    ) {
      statusCode = status;
      if (extra !== undefined) {
        for (const [name, value] of Object.entries(extra)) {
          headers[name.toLowerCase()] = Array.isArray(value) ? value.join(",") : String(value);
        }
      }
      sent = true;
      return response;
    },
    end(chunk?: string | Buffer) {
      sent = true;
      if (typeof chunk === "string") {
        body = chunk;
      } else if (Buffer.isBuffer(chunk)) {
        body = chunk.toString("utf8");
      }
      return response;
    },
  };
  return {
    response: response as unknown as ServerResponse,
    toResult() {
      return { statusCode, headers, body, isBase64Encoded: false };
    },
  };
}

function jsonResult(statusCode: number, body: unknown): HttpApiResult {
  return {
    statusCode,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
    body: JSON.stringify(body),
    isBase64Encoded: false,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
