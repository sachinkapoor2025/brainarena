import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createMemoryDynamoPort } from "../adapters/dynamodb/memory-port.js";
import { createApplication } from "../app.js";
import { logInfo } from "../logging/log.js";
import { startServer } from "../server.js";
import { createApiHandler, createLambdaApplication } from "./api.js";
import { dispatchApiEvent } from "./api-gateway.js";

const secret = "queue-password-must-stay-out";

test("an HTTP API event uses the same application as the local server", async () => {
  const application = createApplication();
  const server = startServer(0, "127.0.0.1", application);
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  try {
    const local = await fetch(`http://127.0.0.1:${address.port}/health`);
    const localBody = await local.text();
    const lambda = await dispatchApiEvent(event("GET", "/health"), application);
    assert.equal(lambda.statusCode, local.status);
    assert.equal(lambda.body, localBody);
    assert.equal(lambda.isBase64Encoded, false);
    assert.equal(lambda.headers["content-type"], "application/json; charset=utf-8");
  } finally {
    await close(server);
  }
});

test("HTTP API v2 events preserve method, path, query, and JSON bodies", async () => {
  const application = createApplication();
  const health = await dispatchApiEvent(
    event("GET", "/health", { pathParameters: { proxy: "not-used" } }),
    application,
  );
  assert.equal(health.statusCode, 200);
  assert.equal(JSON.parse(health.body).data.service, "api");

  const query = await dispatchApiEvent(
    event("GET", "/daily", { rawQueryString: "role=super_admin" }),
    application,
  );
  assert.equal(query.statusCode, 400);
  assert.equal(JSON.parse(query.body).error.code, "client_identity_rejected");

  const created = await dispatchApiEvent(
    event("POST", "/guest-sessions", {
      body: {},
      headers: { "idempotency-key": "lambda-guest-1", "content-type": "application/json" },
    }),
    application,
  );
  assert.equal(created.statusCode, 201);
  const createdBody = JSON.parse(created.body) as { data: { credential: string } };
  assert.equal(typeof createdBody.data.credential, "string");

  const encoded = Buffer.from("{}").toString("base64");
  const encodedCreate = await dispatchApiEvent(
    event("POST", "/guest-sessions", {
      rawBody: encoded,
      isBase64Encoded: true,
      headers: { "idempotency-key": "lambda-guest-2" },
    }),
    application,
  );
  assert.equal(encodedCreate.statusCode, 201);

  const missingToken = await dispatchApiEvent(
    event("POST", "/players", {
      body: {
        displayName: "Ada",
        ageCategory: "18+",
        countryCode: "IN",
        guestSessionId: null,
        idempotencyKey: "lambda-player-1",
      },
      headers: { "idempotency-key": "lambda-player-1" },
    }),
    application,
  );
  assert.equal(missingToken.statusCode, 401);
  assert.equal(JSON.parse(missingToken.body).error.code, "unauthenticated");

  const forgedRole = await dispatchApiEvent(
    event("POST", "/guest-sessions", {
      body: { role: "super_admin" },
      headers: { "idempotency-key": "lambda-guest-3" },
    }),
    application,
  );
  assert.equal(forgedRole.statusCode, 400);
  assert.equal(JSON.parse(forgedRole.body).error.code, "client_identity_rejected");

  const invalid = await dispatchApiEvent(
    event("POST", "/guest-sessions", { rawBody: "{", headers: { "idempotency-key": "bad-json" } }),
    application,
  );
  assert.equal(invalid.statusCode, 400);
  assert.equal(JSON.parse(invalid.body).error.message, "The request body is not valid JSON.");
  assert.equal(invalid.body.includes("SyntaxError"), false);

  const missing = await dispatchApiEvent(event("GET", "/not-a-route"), application);
  assert.equal(missing.statusCode, 404);
  assert.equal(JSON.parse(missing.body).error.code, "not_found");

  const rejected = await dispatchApiEvent({ version: "1.0" }, application);
  assert.equal(rejected.statusCode, 400);
  assert.equal(JSON.parse(rejected.body).error.code, "validation_error");

  const detail = "internal-detail-must-stay-out";
  const chunks: string[] = [];
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  let failed;
  try {
    failed = await dispatchApiEvent(event("GET", "/health"), {
      adapters: application.adapters,
      handle() {
        throw new Error(detail);
      },
    });
  } finally {
    process.stdout.write = original;
  }
  assert.equal(failed.statusCode, 500);
  assert.deepEqual(JSON.parse(failed.body), {
    error: "internal_error",
    message: "An internal server error occurred.",
  });
  assert.equal(failed.body.includes(detail), false);
  const logged = chunks.join("");
  assert.equal(logged.includes(detail), false);
  assert.match(logged, /"event":"request_failed"/);
  assert.match(logged, /"code":"internal_error"/);
});

test("loopback preflight stays on the Lambda path and other origins are not allowlisted", async () => {
  const application = createApplication();
  const local = await dispatchApiEvent(
    event("OPTIONS", "/health", { headers: { origin: "http://127.0.0.1:8095" } }),
    application,
  );
  assert.equal(local.statusCode, 204);
  assert.equal(local.headers["access-control-allow-origin"], "http://127.0.0.1:8095");
  const remote = await dispatchApiEvent(
    event("OPTIONS", "/health", { headers: { origin: "https://example.com" } }),
    application,
  );
  assert.equal(remote.statusCode, 204);
  assert.equal(remote.headers["access-control-allow-origin"], undefined);
});

test("Lambda initialization fails closed and a warm handler reuses one port", async () => {
  const lines = captureLogs();
  try {
    const memory = await createLambdaApplication({
      BRAINARENA_PERSISTENCE: "memory",
      BRAINARENA_SMTP_PASSWORD: secret,
    });
    assert.equal(memory, null);
    const invalid = await createLambdaApplication({ BRAINARENA_PERSISTENCE: "local" });
    assert.equal(invalid, null);
    const incomplete = await createLambdaApplication({
      BRAINARENA_PERSISTENCE: "dynamodb",
      BRAINARENA_AWS_REGION: "eu-west-1",
    });
    assert.equal(incomplete, null);
    const unavailable = await dispatchApiEvent(event("GET", "/health"), null);
    assert.equal(unavailable.statusCode, 503);
    assert.equal(JSON.parse(unavailable.body).error.code, "policy_unconfigured");
  } finally {
    lines.restore();
  }
  assert.equal(lines.text.includes(secret), false);

  let calls = 0;
  let seenRegion = "";
  const handle = createApiHandler(
    {
      BRAINARENA_PERSISTENCE: "dynamodb",
      BRAINARENA_AWS_REGION: "eu-west-1",
      BRAINARENA_DYNAMODB_TABLE_NAME: "brainarena-dev-app",
    },
    {
      createPort(region) {
        calls += 1;
        seenRegion = region;
        return createMemoryDynamoPort();
      },
    },
  );
  const first = await handle(event("GET", "/health"));
  const second = await handle(event("GET", "/health"));
  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 200);
  assert.equal(calls, 1);
  assert.equal(seenRegion, "eu-west-1");
});

function event(
  method: string,
  rawPath: string,
  input: {
    readonly rawQueryString?: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: unknown;
    readonly rawBody?: string;
    readonly isBase64Encoded?: boolean;
    readonly pathParameters?: Readonly<Record<string, string>>;
  } = {},
): {
  readonly version: "2.0";
  readonly rawPath: string;
  readonly rawQueryString: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: string;
  readonly isBase64Encoded: boolean;
  readonly pathParameters?: Readonly<Record<string, string>>;
  readonly requestContext: { readonly http: { readonly method: string } };
} {
  const body = input.rawBody ?? (input.body === undefined ? undefined : JSON.stringify(input.body));
  return {
    version: "2.0",
    rawPath,
    rawQueryString: input.rawQueryString ?? "",
    headers: input.headers ?? {},
    ...(body === undefined ? {} : { body }),
    isBase64Encoded: input.isBase64Encoded === true,
    ...(input.pathParameters === undefined ? {} : { pathParameters: input.pathParameters }),
    requestContext: { http: { method } },
  };
}

function captureLogs(): { readonly text: string; restore(): void } {
  const chunks: string[] = [];
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  logInfo("api_gateway_probe", { password: secret });
  return {
    get text() {
      return chunks.join("");
    },
    restore() {
      process.stdout.write = original;
    },
  };
}

function close(server: { close: (callback: () => void) => void }): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => {
      resolve();
    });
  });
}
