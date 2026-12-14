import { createServer, type Server } from "node:http";
import { createApplication, type Application } from "./app.js";
import { applyLoopbackCors } from "./http/cors.js";
import { writeJson } from "./http/json.js";
import { logInfo } from "./logging/log.js";

export function startServer(
  port: number,
  host = "127.0.0.1",
  application: Application = createApplication(),
): Server {
  const server = createServer((request, response) => {
    if (applyLoopbackCors(request, response)) {
      return;
    }
    void application.handle(request, response).catch(() => {
      if (!response.headersSent) {
        writeJson(response, 400, {
          ok: false,
          error: { code: "validation_error", message: "The request could not be read." },
        });
      }
      logInfo("request_failed", { method: request.method ?? "unknown" });
    });
  });
  server.listen(port, host, () => {
    logInfo("api_listening", { host, port, productRoutesEnabled: true });
  });
  return server;
}

export function readPort(value: string | undefined): number {
  if (value === undefined || value.length === 0) {
    return 4000;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("PORT must be an integer from 0 to 65535.");
  }
  return port;
}
