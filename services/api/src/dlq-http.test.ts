import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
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

test("DLQ reads use the verified admin and override writes nothing", async () => {
  const adapters = createMemoryAdapters();
  const harness = await listen(adapters);
  try {
    const missing = await fetch(`${harness.base}/admin/dlq`);
    assert.equal(missing.status, 401);
    const player = await fetch(`${harness.base}/admin/dlq`, {
      headers: { authorization: `Bearer ${harness.token({ subject: "player-dlq" })}` },
    });
    assert.equal(player.status, 403);
    const fixture = await fetch(`${harness.base}/admin/dlq`, {
      headers: { authorization: "Bearer fixture" },
    });
    assert.equal(fixture.status, 401);
    for (const actor of [manager, reviewer, operations, chief]) {
      const read = await fetch(`${harness.base}/admin/dlq`, {
        headers: { authorization: `Bearer ${harness.token(actor)}` },
      });
      const body = (await read.json()) as {
        data: {
          viewer: { subject: string; role: string };
          messages: { items: unknown[]; available: boolean };
          chain: { items: unknown[]; available: boolean };
          override: { available: boolean };
          actions: unknown[];
        };
      };
      assert.equal(read.status, 200);
      assert.equal(body.data.viewer.subject, actor.subject);
      assert.equal(body.data.viewer.role, actor.groups[0]);
      assert.equal(body.data.messages.available, false);
      assert.equal(body.data.messages.items.length, 0);
      assert.equal(body.data.chain.available, false);
      assert.equal(body.data.chain.items.length, 0);
      assert.equal(body.data.override.available, false);
      assert.equal(body.data.actions.length, 0);
    }
    const forgedRole = await fetch(`${harness.base}/admin/dlq?role=super_admin`, {
      headers: { authorization: `Bearer ${harness.token(operations)}` },
    });
    assert.equal(await errorCode(forgedRole), "client_identity_rejected");
    const forgedClock = await fetch(`${harness.base}/admin/dlq?failedAt=2026-12-10T00:00:00.000Z`, {
      headers: { authorization: `Bearer ${harness.token(operations)}` },
    });
    assert.equal(await errorCode(forgedClock), "client_clock_rejected");
    const forgedDepth = await fetch(`${harness.base}/admin/dlq?depth=3`, {
      headers: { authorization: `Bearer ${harness.token(operations)}` },
    });
    assert.equal(await errorCode(forgedDepth), "validation_error");
    for (const actor of [manager, reviewer, operations]) {
      const denied = await post(harness, actor, {});
      assert.equal(denied.status, 403);
    }
    const claimed = await post(harness, chief, { role: "super_admin", jobId: "job_88412" });
    assert.equal(await errorCode(claimed), "client_identity_rejected");
    const timed = await post(harness, chief, { executedAt: "2026-12-10T14:18:00.000Z" });
    assert.equal(await errorCode(timed), "client_clock_rejected");
    const reasoned = await post(harness, chief, { reason: "DATA_CORRECTION" });
    assert.equal(await errorCode(reasoned), "validation_error");
    const claimedStatus = await post(harness, chief, { status: "recovered" });
    assert.equal(await errorCode(claimedStatus), "client_identity_rejected");
    const first = await post(harness, chief, {});
    const second = await post(harness, chief, {});
    assert.equal(first.status, 503);
    assert.equal(await errorCode(first), "policy_unconfigured");
    assert.equal(second.status, 503);
    assert.equal(await errorCode(second), "policy_unconfigured");
    const unsigned = await fetch(`${harness.base}/admin/dlq`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    assert.equal(unsigned.status, 401);
    assert.equal((await adapters.audit.list()).length, 0);
  } finally {
    await close(harness.server);
  }
});

const manager = { subject: "manager-dlq", groups: ["content_manager"] as const };
const reviewer = { subject: "reviewer-dlq", groups: ["reviewer"] as const };
const operations = { subject: "ops-dlq", groups: ["operations_manager"] as const };
const chief = { subject: "super-dlq", groups: ["super_admin"] as const };

async function post(
  harness: Awaited<ReturnType<typeof listen>>,
  actor: { subject: string; groups: readonly string[] },
  body: unknown,
): Promise<Response> {
  return fetch(`${harness.base}/admin/dlq`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${harness.token(actor)}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

async function listen(adapters: ReturnType<typeof createMemoryAdapters>) {
  const clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };
  const fixture = createTokenFixture(config);
  const verifier = createCognitoAccessTokenVerifier({ config, jwks: fixture.jwks, clock });
  const server = startServer(
    0,
    "127.0.0.1",
    createApplication({
      adapters,
      clock,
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

async function errorCode(response: Response): Promise<string> {
  const body = (await response.json()) as { error: { code: string } };
  return body.error.code;
}

async function close(server: ReturnType<typeof startServer>): Promise<void> {
  server.close();
  await once(server, "close");
}
