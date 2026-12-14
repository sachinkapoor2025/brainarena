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

test("operations reads use the verified admin and reject forged fields without an action", async () => {
  const adapters = createMemoryAdapters();
  const harness = await listen(adapters);
  try {
    const missing = await fetch(`${harness.base}/admin/operations`);
    assert.equal(missing.status, 401);
    const player = await fetch(`${harness.base}/admin/operations`, {
      headers: { authorization: `Bearer ${harness.token({ subject: "player-ops" })}` },
    });
    assert.equal(player.status, 403);
    const ambiguous = await fetch(`${harness.base}/admin/operations`, {
      headers: {
        authorization: `Bearer ${harness.token({
          subject: "both-ops",
          groups: ["operations_manager", "super_admin"],
        })}`,
      },
    });
    assert.equal(ambiguous.status, 403);
    const fixture = await fetch(`${harness.base}/admin/operations`, {
      headers: { authorization: "Bearer fixture" },
    });
    assert.equal(fixture.status, 401);
    for (const actor of [manager, reviewer, operations, chief]) {
      const read = await fetch(`${harness.base}/admin/operations`, {
        headers: { authorization: `Bearer ${harness.token(actor)}` },
      });
      const body = (await read.json()) as {
        data: {
          viewer: { subject: string; role: string };
          queues: { available: boolean; depth: null; status: string }[];
          jobs: { items: unknown[]; available: boolean; source: string };
          notifications: { available: boolean };
          email: { available: boolean };
          executions: { items: unknown[]; limit: number; nextCursor: null };
          actions: unknown[];
          api: { productRoutesEnabled: boolean; source: string };
        };
      };
      assert.equal(read.status, 200);
      assert.equal(body.data.viewer.subject, actor.subject);
      assert.equal(body.data.viewer.role, actor.groups[0]);
      assert.equal(body.data.api.source, "health");
      assert.equal(body.data.api.productRoutesEnabled, true);
      assert.equal(body.data.queues.length, 3);
      assert.equal(
        body.data.queues.every((queue) => queue.available === false && queue.depth === null),
        true,
      );
      assert.equal(body.data.jobs.source, "mastery");
      assert.equal(body.data.jobs.available, false);
      assert.equal(body.data.jobs.items.length, 0);
      assert.equal(body.data.notifications.available, false);
      assert.equal(body.data.email.available, false);
      assert.equal(body.data.executions.limit, 5);
      assert.equal(body.data.executions.nextCursor, null);
      assert.equal(body.data.executions.items.length, 0);
      assert.equal(body.data.actions.length, 0);
    }
    const forgedRole = await fetch(`${harness.base}/admin/operations?role=super_admin`, {
      headers: { authorization: `Bearer ${harness.token(operations)}` },
    });
    assert.equal(await errorCode(forgedRole), "client_identity_rejected");
    const forgedClock = await fetch(
      `${harness.base}/admin/operations?at=2026-12-12T00:00:00.000Z`,
      {
        headers: { authorization: `Bearer ${harness.token(operations)}` },
      },
    );
    assert.equal(await errorCode(forgedClock), "client_clock_rejected");
    const forgedDepth = await fetch(`${harness.base}/admin/operations?depth=4`, {
      headers: { authorization: `Bearer ${harness.token(operations)}` },
    });
    assert.equal(await errorCode(forgedDepth), "validation_error");
    const forgedCursor = await fetch(`${harness.base}/admin/operations?cursor=page-2`, {
      headers: { authorization: `Bearer ${harness.token(operations)}` },
    });
    assert.equal(forgedCursor.status, 400);
    const claimed = await fetch(`${harness.base}/admin/operations`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(chief)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ role: "super_admin", depth: 4 }),
    });
    assert.equal(claimed.status, 400);
    assert.equal(await errorCode(claimed), "client_identity_rejected");
    const timed = await fetch(`${harness.base}/admin/operations`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(chief)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ executedAt: "2026-12-10T14:18:00.000Z" }),
    });
    assert.equal(await errorCode(timed), "client_clock_rejected");
    const retry = await fetch(`${harness.base}/admin/operations`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(operations)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ retry: true }),
    });
    assert.equal(retry.status, 400);
    const unauthenticatedAction = await fetch(`${harness.base}/admin/operations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ retry: true }),
    });
    assert.equal(unauthenticatedAction.status, 401);
    const closed = await fetch(`${harness.base}/admin/operations`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(chief)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });
    assert.equal(closed.status, 404);
    const players = await fetch(`${harness.base}/admin/players`, {
      headers: { authorization: `Bearer ${harness.token(manager)}` },
    });
    const playersBody = (await players.json()) as {
      data: { available: boolean; items: unknown[] };
    };
    assert.equal(players.status, 200);
    assert.equal(playersBody.data.available, false);
    assert.equal(playersBody.data.items.length, 0);
    const reports = await fetch(`${harness.base}/admin/reports`, {
      headers: { authorization: `Bearer ${harness.token(reviewer)}` },
    });
    assert.equal(reports.status, 200);
    const appeals = await fetch(`${harness.base}/admin/appeals`, {
      headers: { authorization: `Bearer ${harness.token(operations)}` },
    });
    const appealsBody = (await appeals.json()) as { data: { viewer: { role: string } } };
    assert.equal(appeals.status, 200);
    assert.equal(appealsBody.data.viewer.role, "operations_manager");
    assert.equal((await adapters.audit.list()).length, 0);
  } finally {
    await close(harness.server);
  }
});

const manager = { subject: "manager-ops", groups: ["content_manager"] as const };
const reviewer = { subject: "reviewer-ops", groups: ["reviewer"] as const };
const operations = { subject: "ops-http", groups: ["operations_manager"] as const };
const chief = { subject: "super-http", groups: ["super_admin"] as const };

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
