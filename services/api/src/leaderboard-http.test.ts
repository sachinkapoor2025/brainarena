import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createMemoryAdapters } from "./adapters/memory.js";
import { createApplication } from "./app.js";
import { createCognitoAccessTokenVerifier } from "./auth/access-token-verifier.js";
import { createTokenFixture } from "./auth/token-fixture.js";
import {
  lifetimeRankingReason,
  seasonRankingReason,
} from "./modules/leaderboards/leaderboard-service.js";
import { startServer } from "./server.js";

const config = {
  region: "us-east-1",
  userPoolId: "us-east-1_examplepool",
  appClientId: "exampleappclientid",
};

test("leaderboard reads stay unconfigured and reject a client ranking", async () => {
  const harness = await listen();
  try {
    const registered = await fetch(`${harness.base}/players`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token()}`,
        "content-type": "application/json",
        "idempotency-key": "register-board",
      },
      body: JSON.stringify({
        displayName: "Ananya",
        ageCategory: "18+",
        countryCode: "IN",
        guestSessionId: null,
        idempotencyKey: "register-board",
      }),
    });
    assert.equal(registered.status, 201);
    const missing = await fetch(`${harness.base}/leaderboards/world?period=season`);
    assert.equal(missing.status, 401);
    const world = await fetch(`${harness.base}/leaderboards/world?period=season`, {
      headers: { authorization: `Bearer ${harness.token()}` },
    });
    const worldBody = (await world.json()) as {
      data: { available: boolean; items: unknown[]; seasonActive: boolean; reason: string };
    };
    assert.equal(world.status, 200);
    assert.equal(worldBody.data.available, false);
    assert.equal(worldBody.data.seasonActive, false);
    assert.equal(worldBody.data.items.length, 0);
    assert.equal(worldBody.data.reason, seasonRankingReason);
    const country = await fetch(`${harness.base}/leaderboards/countries/IN?period=all-time`, {
      headers: { authorization: "Guest guest-session-1" },
    });
    const countryBody = (await country.json()) as {
      data: {
        scope: string;
        countryCode: string;
        changesRegisteredCountry: boolean;
        items: unknown[];
        reason: string;
      };
    };
    assert.equal(country.status, 200);
    assert.equal(countryBody.data.scope, "country");
    assert.equal(countryBody.data.countryCode, "IN");
    assert.equal(countryBody.data.changesRegisteredCountry, false);
    assert.equal(countryBody.data.items.length, 0);
    assert.equal(countryBody.data.reason, lifetimeRankingReason);
    const scored = await fetch(
      `${harness.base}/leaderboards/world?period=season&points=100&rank=1`,
      {
        headers: { authorization: `Bearer ${harness.token()}` },
      },
    );
    const scoredBody = (await scored.json()) as { error: { code: string } };
    assert.equal(scored.status, 400);
    assert.equal(scoredBody.error.code, "client_score_rejected");
    const named = await fetch(
      `${harness.base}/leaderboards/countries/IN?period=season&playerId=player-1`,
      {
        headers: { authorization: `Bearer ${harness.token()}` },
      },
    );
    const namedBody = (await named.json()) as { error: { code: string } };
    assert.equal(named.status, 400);
    assert.equal(namedBody.error.code, "client_identity_rejected");
    const paged = await fetch(
      `${harness.base}/leaderboards/world?period=all-time&cursor=next&country=IN`,
      {
        headers: { authorization: `Bearer ${harness.token()}` },
      },
    );
    const pagedBody = (await paged.json()) as { error: { code: string } };
    assert.equal(paged.status, 400);
    assert.equal(pagedBody.error.code, "validation_error");
    const written = await fetch(`${harness.base}/leaderboards/world`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token()}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ points: 100, rank: 1, playerId: "player-1" }),
    });
    assert.equal(written.status, 404);
  } finally {
    await close(harness.server);
  }
});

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
    token() {
      return fixture.sign(
        fixture.accessClaims({
          sub: "player-http",
          email_verified: true,
          iat: issuedAt,
          exp: issuedAt + 3600,
          "cognito:groups": [],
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
