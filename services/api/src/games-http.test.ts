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

test("game routes require a verified admin and do not accept a client score or season", async () => {
  const harness = await listen();
  try {
    const missing = await fetch(`${harness.base}/admin/games/zones`);
    assert.equal(missing.status, 401);
    const zones = await fetch(`${harness.base}/admin/games/zones`, {
      headers: { authorization: `Bearer ${harness.token(operations)}` },
    });
    const zoneBody = (await zones.json()) as { data: { slug: string; thresholds: null }[] };
    assert.equal(zones.status, 200);
    assert.equal(zoneBody.data.length, 5);
    assert.equal(
      zoneBody.data.every((zone) => zone.thresholds === null),
      true,
    );
    const daily = await fetch(`${harness.base}/admin/games/daily`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(operations)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ challengeId: "case-1", role: "super_admin" }),
    });
    const dailyBody = (await daily.json()) as { error: { code: string } };
    assert.equal(daily.status, 400);
    assert.equal(dailyBody.error.code, "client_identity_rejected");
    const closed = await fetch(`${harness.base}/admin/games/seasons`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(chief)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ seasonId: "season-12", points: 100 }),
    });
    const closedBody = (await closed.json()) as { error: { code: string } };
    assert.equal(closed.status, 400);
    assert.equal(closedBody.error.code, "client_score_rejected");
    const unavailable = await fetch(`${harness.base}/admin/games/daily`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(chief)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ challengeId: "case-1" }),
    });
    const unavailableBody = (await unavailable.json()) as { error: { code: string } };
    assert.equal(unavailable.status, 503);
    assert.equal(unavailableBody.error.code, "policy_unconfigured");
    const edit = await fetch(
      `${harness.base}/admin/games/ledger?playerId=player-1&challengeId=case-1&version=1&finalScore=1`,
      { headers: { authorization: `Bearer ${harness.token(operations)}` } },
    );
    const editBody = (await edit.json()) as { error: { code: string } };
    assert.equal(edit.status, 400);
    assert.equal(editBody.error.code, "client_score_rejected");
    const write = await fetch(`${harness.base}/admin/games/ledger`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(chief)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ playerId: "player-1", finalScore: 100 }),
    });
    assert.equal(write.status, 404);
    const open = await fetch(`${harness.base}/daily`);
    const openBody = (await open.json()) as {
      data: {
        available: boolean;
        utcDay: string;
        nextResetAt: string;
        challengeId: null;
        difficulty: null;
      };
    };
    assert.equal(open.status, 200);
    assert.equal(openBody.data.available, false);
    assert.equal(openBody.data.utcDay, "2026-06-01");
    assert.equal(openBody.data.nextResetAt, "2026-06-02T00:00:00.000Z");
    assert.equal(openBody.data.challengeId, null);
    assert.equal(openBody.data.difficulty, null);
    const guest = await fetch(`${harness.base}/daily`, {
      headers: { authorization: "Guest guest-session-1" },
    });
    assert.equal(guest.status, 200);
    const dated = await fetch(`${harness.base}/daily?date=2026-06-02`);
    const datedBody = (await dated.json()) as { error: { code: string } };
    assert.equal(dated.status, 400);
    assert.equal(datedBody.error.code, "client_clock_rejected");
    const chosen = await fetch(
      `${harness.base}/seasons/current?seasonId=season-12&difficulty=Beginner`,
    );
    const chosenBody = (await chosen.json()) as { error: { code: string } };
    assert.equal(chosen.status, 400);
    assert.equal(chosenBody.error.code, "validation_error");
    const season = await fetch(`${harness.base}/seasons/current`);
    const seasonBody = (await season.json()) as {
      data: { active: null; seasonPoints: null; available: boolean; seasons: unknown[] };
    };
    assert.equal(season.status, 200);
    assert.equal(seasonBody.data.available, false);
    assert.equal(seasonBody.data.active, null);
    assert.equal(seasonBody.data.seasonPoints, null);
    assert.equal(seasonBody.data.seasons.length, 0);
  } finally {
    await close(harness.server);
  }
});

const operations = { subject: "ops-http", groups: ["operations_manager"] as const };
const chief = { subject: "super-http", groups: ["super_admin"] as const };

async function listen() {
  const clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };
  const fixture = createTokenFixture(config);
  const verifier = createCognitoAccessTokenVerifier({ config, jwks: fixture.jwks, clock });
  const server = startServer(
    0,
    "127.0.0.1",
    createApplication({
      adapters: createMemoryAdapters(),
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
    token(input: { subject: string; groups: readonly string[] }) {
      return fixture.sign(
        fixture.accessClaims({
          sub: input.subject,
          email_verified: true,
          iat: issuedAt,
          exp: issuedAt + 3600,
          "cognito:groups": [...input.groups],
        }),
      );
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
