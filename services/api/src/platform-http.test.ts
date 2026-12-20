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

test("platform status does not grant a role or write a metric", async () => {
  const adapters = createMemoryAdapters();
  const harness = await listen(adapters);
  try {
    const missing = await fetch(`${harness.base}/admin/platform`);
    assert.equal(missing.status, 401);
    const player = await fetch(`${harness.base}/admin/platform`, {
      headers: { authorization: `Bearer ${harness.token({ subject: "player-platform" })}` },
    });
    assert.equal(player.status, 403);
    const playerBody = (await player.json()) as { error: { code: string; message: string } };
    assert.equal(playerBody.error.code, "forbidden");
    assert.equal(playerBody.error.message, "This account is not an administrator.");
    const fixture = await fetch(`${harness.base}/admin/platform`, {
      headers: { authorization: "Bearer fixture" },
    });
    assert.equal(fixture.status, 401);
    for (const actor of [manager, reviewer, operations, chief]) {
      const read = await fetch(`${harness.base}/admin/platform`, {
        headers: { authorization: `Bearer ${harness.token(actor)}` },
      });
      const body = (await read.json()) as {
        data: {
          viewer: { subject: string; role: string };
          leaderboards: { available: boolean; drift: null };
          analytics: { available: boolean };
          budget: { spend: null; available: boolean };
          matrix: { grants: boolean; selfApprovalAllowed: boolean };
          actions: unknown[];
        };
      };
      assert.equal(read.status, 200);
      assert.equal(body.data.viewer.subject, actor.subject);
      assert.equal(body.data.viewer.role, actor.groups[0]);
      assert.equal(body.data.leaderboards.available, false);
      assert.equal(body.data.leaderboards.drift, null);
      assert.equal(body.data.analytics.available, false);
      assert.equal(body.data.budget.spend, null);
      assert.equal(body.data.matrix.grants, false);
      assert.equal(body.data.matrix.selfApprovalAllowed, false);
      assert.equal(body.data.actions.length, 0);
    }
    const forged = await fetch(`${harness.base}/admin/platform?role=super_admin`, {
      headers: { authorization: `Bearer ${harness.token(manager)}` },
    });
    assert.equal(await errorCode(forged), "client_identity_rejected");
    const spend = await fetch(`${harness.base}/admin/platform?spend=46`, {
      headers: { authorization: `Bearer ${harness.token(chief)}` },
    });
    assert.equal(await errorCode(spend), "validation_error");
    const claimed = await post(harness, chief, { role: "super_admin", spend: 46 });
    assert.equal(await errorCode(claimed), "client_identity_rejected");
    const closed = await post(harness, operations, {});
    const again = await post(harness, chief, {});
    assert.equal(closed.status, 404);
    assert.equal(again.status, 404);
    assert.equal((await adapters.audit.list()).length, 0);
  } finally {
    await close(harness.server);
  }
});

const manager = { subject: "manager-platform", groups: ["content_manager"] as const };
const reviewer = { subject: "reviewer-platform", groups: ["reviewer"] as const };
const operations = { subject: "ops-platform", groups: ["operations_manager"] as const };
const chief = { subject: "super-platform", groups: ["super_admin"] as const };

async function post(
  harness: Awaited<ReturnType<typeof listen>>,
  actor: { subject: string; groups: readonly string[] },
  body: unknown,
): Promise<Response> {
  return fetch(`${harness.base}/admin/platform`, {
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
