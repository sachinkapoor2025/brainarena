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

test("audit status does not list, verify, or mutate stored records", async () => {
  const adapters = createMemoryAdapters();
  const harness = await listen(adapters);
  try {
    await adapters.audit.append({
      action: "player_registered",
      actorId: "player-1",
      at: "2026-06-01T00:00:00.000Z",
      clockSource: "server",
    });
    const before = JSON.stringify(await adapters.audit.list());
    const missing = await fetch(`${harness.base}/admin/audit`);
    assert.equal(missing.status, 401);
    const player = await fetch(`${harness.base}/admin/audit`, {
      headers: { authorization: `Bearer ${harness.token({ subject: "player-audit" })}` },
    });
    assert.equal(player.status, 403);
    const fixture = await fetch(`${harness.base}/admin/audit`, {
      headers: { authorization: "Bearer fixture" },
    });
    assert.equal(fixture.status, 401);
    for (const actor of [manager, reviewer, operations, chief]) {
      const read = await fetch(`${harness.base}/admin/audit`, {
        headers: { authorization: `Bearer ${harness.token(actor)}` },
      });
      const body = (await read.json()) as {
        data: {
          viewer: { subject: string; role: string };
          integrity: { status: string; checked: boolean };
          checkpoints: { latest: null; available: boolean };
          history: { items: unknown[]; nextCursor: null; available: boolean };
          actions: unknown[];
        };
      };
      assert.equal(read.status, 200);
      assert.equal(body.data.viewer.subject, actor.subject);
      assert.equal(body.data.viewer.role, actor.groups[0]);
      assert.equal(body.data.integrity.status, "not_verified");
      assert.equal(body.data.integrity.checked, false);
      assert.equal(body.data.checkpoints.available, false);
      assert.equal(body.data.checkpoints.latest, null);
      assert.equal(body.data.history.available, false);
      assert.equal(body.data.history.items.length, 0);
      assert.equal(body.data.history.nextCursor, null);
      assert.equal(body.data.actions.length, 0);
      assert.equal(JSON.stringify(body).includes("player_registered"), false);
    }
    const forgedHash = await fetch(`${harness.base}/admin/audit?previousHash=9f8c`, {
      headers: { authorization: `Bearer ${harness.token(chief)}` },
    });
    assert.equal(await errorCode(forgedHash), "client_identity_rejected");
    const forgedClock = await fetch(`${harness.base}/admin/audit?at=2026-12-10T14:20:00.000Z`, {
      headers: { authorization: `Bearer ${harness.token(chief)}` },
    });
    assert.equal(await errorCode(forgedClock), "client_clock_rejected");
    const forgedCursor = await fetch(`${harness.base}/admin/audit?cursor=page-2`, {
      headers: { authorization: `Bearer ${harness.token(reviewer)}` },
    });
    assert.equal(await errorCode(forgedCursor), "validation_error");
    const claimed = await post(harness, chief, {
      actorId: "player-1",
      action: "CHECKPOINT_VERIFIED",
      previousHash: "9f8c",
      currentHash: "a4e2",
    });
    assert.equal(await errorCode(claimed), "client_identity_rejected");
    const timed = await post(harness, operations, { verifiedAt: "2026-12-10T14:20:00.000Z" });
    assert.equal(await errorCode(timed), "client_clock_rejected");
    const first = await post(harness, chief, {});
    const second = await post(harness, manager, {});
    assert.equal(first.status, 404);
    assert.equal(await errorCode(first), "not_found");
    assert.equal(second.status, 404);
    const unsigned = await fetch(`${harness.base}/admin/audit`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "HEALTHY" }),
    });
    assert.equal(unsigned.status, 401);
    assert.equal(JSON.stringify(await adapters.audit.list()), before);
  } finally {
    await close(harness.server);
  }
});

const manager = { subject: "manager-audit", groups: ["content_manager"] as const };
const reviewer = { subject: "reviewer-audit", groups: ["reviewer"] as const };
const operations = { subject: "ops-audit", groups: ["operations_manager"] as const };
const chief = { subject: "super-audit", groups: ["super_admin"] as const };

async function post(
  harness: Awaited<ReturnType<typeof listen>>,
  actor: { subject: string; groups: readonly string[] },
  body: unknown,
): Promise<Response> {
  return fetch(`${harness.base}/admin/audit`, {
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
