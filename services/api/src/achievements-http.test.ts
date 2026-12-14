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

test("achievement routes read stored awards and refuse a client mastery value", async () => {
  const adapters = createMemoryAdapters();
  await adapters.achievements.saveAward({
    definitionId: "ach-1",
    playerId: "player-1",
    awardedAt: "2026-06-01T00:00:00.000Z",
    source: "server",
  });
  const harness = await listen(adapters);
  try {
    const missing = await fetch(`${harness.base}/admin/achievements/definitions`);
    assert.equal(missing.status, 401);
    const catalogue = await fetch(`${harness.base}/admin/achievements/definitions?q=ace`, {
      headers: { authorization: `Bearer ${harness.token(reviewer)}` },
    });
    const catalogueBody = (await catalogue.json()) as {
      data: { items: unknown[]; available: boolean };
    };
    assert.equal(catalogue.status, 200);
    assert.equal(catalogueBody.data.items.length, 0);
    assert.equal(catalogueBody.data.available, false);
    const definition = await fetch(`${harness.base}/admin/achievements/definitions/ace`, {
      headers: { authorization: `Bearer ${harness.token(manager)}` },
    });
    const definitionBody = (await definition.json()) as { error: { code: string } };
    assert.equal(definition.status, 404);
    assert.equal(definitionBody.error.code, "not_found");
    const create = await fetch(`${harness.base}/admin/achievements/definitions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(chief)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ title: "First-Try Ace" }),
    });
    assert.equal(create.status, 404);
    const awards = await fetch(`${harness.base}/admin/achievements/awards?playerId=player-1`, {
      headers: { authorization: `Bearer ${harness.token(operations)}` },
    });
    const awardBody = (await awards.json()) as {
      data: { items: { source: string; awardedAt: string }[] };
    };
    assert.equal(awards.status, 200);
    assert.equal(awardBody.data.items.length, 1);
    assert.equal(awardBody.data.items[0]?.source, "server");
    assert.equal(awardBody.data.items[0]?.awardedAt, "2026-06-01T00:00:00.000Z");
    const edited = await fetch(
      `${harness.base}/admin/achievements/awards?playerId=player-1&finalScore=1`,
      { headers: { authorization: `Bearer ${harness.token(operations)}` } },
    );
    const editedBody = (await edited.json()) as { error: { code: string } };
    assert.equal(edited.status, 400);
    assert.equal(editedBody.error.code, "client_score_rejected");
    const grant = await fetch(`${harness.base}/admin/achievements/awards`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(chief)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ playerId: "player-1", definitionId: "ach-2" }),
    });
    assert.equal(grant.status, 404);
    const mastery = await fetch(`${harness.base}/admin/achievements/mastery`, {
      headers: { authorization: `Bearer ${harness.token(reviewer)}` },
    });
    const masteryBody = (await mastery.json()) as {
      data: { available: boolean; jobs: unknown[]; zones: { thresholds: null }[] };
    };
    assert.equal(mastery.status, 200);
    assert.equal(masteryBody.data.available, false);
    assert.equal(masteryBody.data.jobs.length, 0);
    assert.equal(masteryBody.data.zones.length, 5);
    const forbidden = await fetch(`${harness.base}/admin/achievements/mastery`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(manager)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ zone: "mystery" }),
    });
    const forbiddenBody = (await forbidden.json()) as { error: { code: string } };
    assert.equal(forbidden.status, 403);
    assert.equal(forbiddenBody.error.code, "forbidden");
    const closed = await fetch(`${harness.base}/admin/achievements/mastery`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(chief)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ zone: "mystery", idempotencyKey: "job-http" }),
    });
    const closedBody = (await closed.json()) as { error: { code: string } };
    assert.equal(closed.status, 503);
    assert.equal(closedBody.error.code, "policy_unconfigured");
    const valued = await fetch(`${harness.base}/admin/achievements/mastery`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(operations)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ points: 5 }),
    });
    const valuedBody = (await valued.json()) as { error: { code: string } };
    assert.equal(valued.status, 400);
    assert.equal(valuedBody.error.code, "client_score_rejected");
    const role = await fetch(`${harness.base}/admin/achievements/mastery`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(chief)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ role: "operations_manager" }),
    });
    const roleBody = (await role.json()) as { error: { code: string } };
    assert.equal(role.status, 400);
    assert.equal(roleBody.error.code, "client_identity_rejected");
    const stored = await adapters.achievements.findAwards("player-1");
    assert.equal(stored.items.length, 1);
    assert.equal(await adapters.idempotency.find("job-http"), null);
  } finally {
    await close(harness.server);
  }
});

test("a player reads only stored awards and cannot grant one", async () => {
  const adapters = createMemoryAdapters();
  const harness = await listen(adapters);
  try {
    const missing = await fetch(`${harness.base}/players/me/achievements`);
    assert.equal(missing.status, 401);
    const guest = await fetch(`${harness.base}/players/me/achievements`, {
      headers: { authorization: "Guest guest-session-1" },
    });
    assert.equal(guest.status, 401);
    const registered = await fetch(`${harness.base}/players`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.playerToken("player-subject")}`,
        "content-type": "application/json",
        "idempotency-key": "register-achievements",
      },
      body: JSON.stringify({
        displayName: "Ananya",
        ageCategory: "18+",
        countryCode: "IN",
        guestSessionId: null,
        idempotencyKey: "register-achievements",
      }),
    });
    const registeredBody = (await registered.json()) as { data: { playerId: string } };
    assert.equal(registered.status, 201);
    const playerId = registeredBody.data.playerId;
    const empty = await fetch(`${harness.base}/players/me/achievements`, {
      headers: { authorization: `Bearer ${harness.playerToken("player-subject")}` },
    });
    const emptyBody = (await empty.json()) as {
      data: { items: unknown[]; definitionsAvailable: boolean; criteriaAvailable: boolean };
    };
    assert.equal(empty.status, 200);
    assert.equal(emptyBody.data.items.length, 0);
    assert.equal(emptyBody.data.definitionsAvailable, false);
    assert.equal(emptyBody.data.criteriaAvailable, false);
    await adapters.achievements.saveAward({
      definitionId: "ach-1",
      playerId,
      awardedAt: "2026-06-01T00:00:00.000Z",
      source: "server",
    });
    const otherPlayer = await fetch(`${harness.base}/players`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.playerToken("other-subject")}`,
        "content-type": "application/json",
        "idempotency-key": "register-other",
      },
      body: JSON.stringify({
        displayName: "Ravi",
        ageCategory: "18+",
        countryCode: "IN",
        guestSessionId: null,
        idempotencyKey: "register-other",
      }),
    });
    assert.equal(otherPlayer.status, 201);
    const hidden = await fetch(`${harness.base}/players/me/achievements`, {
      headers: { authorization: `Bearer ${harness.playerToken("other-subject")}` },
    });
    const hiddenBody = (await hidden.json()) as { data: { items: unknown[] } };
    assert.equal(hidden.status, 200);
    assert.equal(hiddenBody.data.items.length, 0);
    const own = await fetch(`${harness.base}/players/me/achievements?playerId=${playerId}`, {
      headers: { authorization: `Bearer ${harness.playerToken("player-subject")}` },
    });
    const ownBody = (await own.json()) as { error: { code: string } };
    assert.equal(own.status, 400);
    assert.equal(ownBody.error.code, "client_identity_rejected");
    const listed = await fetch(`${harness.base}/players/me/achievements`, {
      headers: { authorization: `Bearer ${harness.playerToken("player-subject")}` },
    });
    const listedBody = (await listed.json()) as {
      data: { items: { definitionId: string; awardedAt: string; source: string }[] };
    };
    assert.equal(listed.status, 200);
    assert.equal(listedBody.data.items.length, 1);
    assert.equal(listedBody.data.items[0]?.definitionId, "ach-1");
    assert.equal(listedBody.data.items[0]?.source, "server");
    assert.equal(JSON.stringify(listedBody).includes("title"), false);
    const grant = await fetch(`${harness.base}/players/me/achievements`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.playerToken("player-subject")}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ definitionId: "ach-2", source: "server" }),
    });
    const grantBody = (await grant.json()) as { error: { code: string } };
    assert.equal(grant.status, 400);
    assert.equal(grantBody.error.code, "validation_error");
    const named = await fetch(`${harness.base}/players/me/achievements`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.playerToken("player-subject")}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ playerId, definitionId: "ach-2" }),
    });
    const namedBody = (await named.json()) as { error: { code: string } };
    assert.equal(named.status, 400);
    assert.equal(namedBody.error.code, "client_identity_rejected");
    const closed = await fetch(`${harness.base}/players/me/achievements`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.playerToken("player-subject")}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });
    const closedBody = (await closed.json()) as { error: { code: string } };
    assert.equal(closed.status, 404);
    assert.equal(closedBody.error.code, "not_found");
    const after = await adapters.achievements.findAwards(playerId);
    assert.equal(after.items.length, 1);
    assert.equal(await adapters.progression.find(playerId), null);
    assert.equal(await adapters.ledger.findAward(playerId, "mango", 1), null);
  } finally {
    await close(harness.server);
  }
});

const manager = { subject: "manager-http", groups: ["content_manager"] as const };
const reviewer = { subject: "review-http", groups: ["reviewer"] as const };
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
    playerToken(subject: string) {
      return fixture.sign(
        fixture.accessClaims({
          sub: subject,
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
