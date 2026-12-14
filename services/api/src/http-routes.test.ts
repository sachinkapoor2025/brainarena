import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createMemoryAdapters } from "./adapters/memory.js";
import { createApplication } from "./app.js";
import { startServer } from "./server.js";

test("guest and challenge routes reject untrusted fields and keep health available", async () => {
  const adapters = createMemoryAdapters();
  adapters.catalogue.seed(
    {
      id: "mango",
      zone: "mystery",
      version: 1,
      publication: "published",
      title: "The Missing Mango Cake",
    },
    "suspect-1",
  );
  const server = startServer(0, "127.0.0.1", createApplication({ adapters }));
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const health = await fetch(`${base}/health`);
    const healthBody = (await health.json()) as { data: { productRoutesEnabled: boolean } };
    assert.equal(health.status, 200);
    assert.equal(healthBody.data.productRoutesEnabled, true);
    const missing = await fetch(`${base}/players`);
    assert.equal(missing.status, 404);
    const created = await post(base, "/guest-sessions", "create-http-1", {});
    assert.equal(created.status, 201);
    const createdBody = (await created.json()) as {
      data: { credential: string; session: { id: string } };
    };
    assert.equal(typeof createdBody.data.credential, "string");
    const identity = await post(base, "/guest-sessions", "create-http-2", { id: "client-guest" });
    assert.equal(identity.status, 400);
    const identityBody = (await identity.json()) as { error: { code: string } };
    assert.equal(identityBody.error.code, "client_identity_rejected");
    const role = await post(base, "/guest-sessions", "create-http-3", { role: "super_admin" });
    const roleBody = (await role.json()) as { error: { code: string } };
    assert.equal(roleBody.error.code, "client_identity_rejected");
    const current = await fetch(`${base}/guest-sessions/current`, {
      headers: { authorization: `Guest ${createdBody.data.credential}` },
    });
    assert.equal(current.status, 200);
    const unknown = await fetch(`${base}/guest-sessions/current`, {
      headers: { authorization: "Guest not-issued" },
    });
    assert.equal(unknown.status, 401);
    const scored = await post(
      base,
      "/challenge-sessions",
      "start-http-1",
      { challengeId: "mango", mode: "ranked", finalScore: 100 },
      createdBody.data.credential,
    );
    const scoredBody = (await scored.json()) as { error: { code: string } };
    assert.equal(scoredBody.error.code, "client_score_rejected");
    const merge = await post(base, "/guest-sessions/current/merge", "merge-http-1", {
      idempotencyKey: "merge-http-1",
    });
    assert.equal(merge.status, 401);
    const mergeBody = (await merge.json()) as { error: { code: string } };
    assert.equal(mergeBody.error.code, "unauthenticated");
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error !== undefined) {
          reject(error);
          return;
        }
        resolve();
      });
    });
  }
});

function post(base: string, path: string, key: string, body: unknown, credential?: string) {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": key,
      ...(credential === undefined ? {} : { authorization: `Guest ${credential}` }),
    },
    body: JSON.stringify(body),
  });
}
