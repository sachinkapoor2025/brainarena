import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import type { ContentVersion } from "@brainarena/shared-types";
import { createMemoryAdapters } from "./adapters/memory.js";
import { createApplication } from "./app.js";
import { createCognitoAccessTokenVerifier } from "./auth/access-token-verifier.js";
import { createTokenFixture } from "./auth/token-fixture.js";
import { startServer } from "./server.js";

const config = {
  region: "us-east-1",
  userPoolId: "us-east-1_examplepool",
  appClientId: "exampleappclientid",
};

test("admin content routes require a verified role and ignore client identity", async () => {
  const harness = await listen();
  try {
    const missing = await fetch(`${harness.base}/admin/content`);
    assert.equal(missing.status, 401);
    const created = await post(harness, "/admin/content", manager, {
      zone: "puzzle",
      title: "Locked room",
      answerId: "key",
      idempotencyKey: "http-content-1",
      role: "super_admin",
    });
    assert.equal(created.status, 400);
    assert.equal(created.body.error.code, "client_identity_rejected");
    const draft = await post(harness, "/admin/content", manager, {
      zone: "puzzle",
      title: "Locked room",
      answerId: "key",
      idempotencyKey: "http-content-1",
    });
    assert.equal(draft.status, 201);
    const version = draft.body.data.version;
    assert.equal(version?.authorId, manager.subject);
    assert.equal(version?.status, "draft");
    const authorRead = await fetch(`${harness.base}/admin/content/${version?.id ?? ""}`, {
      headers: { authorization: `Bearer ${harness.token(manager)}` },
    });
    const authorBody = (await authorRead.json()) as {
      data: { version?: { answerId?: string; title?: string } };
    };
    assert.equal(authorRead.status, 200);
    assert.equal(authorBody.data.version?.answerId, "key");
    const operationsRead = await fetch(`${harness.base}/admin/content/${version?.id ?? ""}`, {
      headers: {
        authorization: `Bearer ${harness.token({
          subject: "ops-http",
          groups: ["operations_manager"],
        })}`,
      },
    });
    const operationsBody = (await operationsRead.json()) as {
      data: { version?: { title?: string } };
    };
    assert.equal(operationsRead.status, 200);
    assert.equal(operationsBody.data.version?.title, "Locked room");
    assert.equal(JSON.stringify(operationsBody).includes("key"), false);
    const denied = await fetch(`${harness.base}/admin/content/${version?.id ?? ""}/publish`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(manager)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        revision: draft.body.data.revision,
        idempotencyKey: "http-publish-1",
      }),
    });
    assert.equal(denied.status, 403);
    const unauthenticatedPublish = await fetch(
      `${harness.base}/admin/content/${version?.id ?? ""}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          zone: "puzzle",
          title: "Locked room",
          answerId: "key",
          revision: 1,
          authorId: "someone-else",
        }),
      },
    );
    assert.equal(unauthenticatedPublish.status, 401);
  } finally {
    await close(harness.server);
  }
});

const manager = { subject: "content-http", groups: ["content_manager"] as const };

async function listen() {
  const adapters = createMemoryAdapters();
  const clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };
  let sequence = 0;
  const fixture = createTokenFixture(config);
  const verifier = createCognitoAccessTokenVerifier({ config, jwks: fixture.jwks, clock });
  const server = startServer(
    0,
    "127.0.0.1",
    createApplication({
      adapters,
      clock,
      ids: {
        next(prefix: string) {
          sequence += 1;
          return `${prefix}-${String(sequence)}`;
        },
      },
      verifier,
      deletionPolicy: { gracePeriodMs: null },
    }),
  );
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  const issuedAt = Math.floor(Date.parse(clock.nowIso()) / 1000);
  return {
    server,
    base: `http://127.0.0.1:${address.port}`,
    token(input: { subject: string; groups?: readonly string[] }) {
      return fixture.sign(
        fixture.accessClaims({
          sub: input.subject,
          email_verified: true,
          iat: issuedAt,
          exp: issuedAt + 3600,
          ...(input.groups === undefined ? {} : { "cognito:groups": [...input.groups] }),
        }),
      );
    },
  };
}

async function post(
  harness: Awaited<ReturnType<typeof listen>>,
  path: string,
  input: { subject: string; groups: readonly string[] },
  body: unknown,
) {
  const response = await fetch(`${harness.base}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${harness.token(input)}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  return {
    status: response.status,
    body: (await response.json()) as {
      data: { revision?: number; version?: ContentVersion };
      error: { code: string };
    },
  };
}

function close(server: { close: (callback: (error?: Error) => void) => void }): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error !== undefined) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}
