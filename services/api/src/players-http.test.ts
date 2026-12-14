import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import type { RegisteredPlayer } from "@brainarena/shared-types";
import { createMemoryAdapters } from "./adapters/memory.js";
import { createApplication } from "./app.js";
import { createCognitoAccessTokenVerifier } from "./auth/access-token-verifier.js";
import { createTokenFixture } from "./auth/token-fixture.js";
import {
  defaultAiHelper,
  defaultNotificationPreferences,
  defaultPrivacy,
} from "./modules/players/account-lifecycle.js";
import { startServer } from "./server.js";

const config = {
  region: "us-east-1",
  userPoolId: "us-east-1_examplepool",
  appClientId: "exampleappclientid",
};

test("player administration routes read one player and reject client identity and scores", async () => {
  const adapters = createMemoryAdapters();
  const player: RegisteredPlayer = {
    playerId: "player-1",
    kind: "registered",
    cognito: { provider: "cognito_user_pool", subject: "hidden-subject" },
    displayName: "Ananya",
    ageCategory: "15-17",
    countryCode: "IN",
    emailVerified: true,
    status: "active",
    privacy: defaultPrivacy("15-17"),
    aiHelper: defaultAiHelper(),
    notifications: defaultNotificationPreferences(),
    mergedGuestSessionIds: [],
  };
  await adapters.players.save(player);
  await adapters.achievements.saveAward({
    definitionId: "ach-1",
    playerId: "player-1",
    awardedAt: "2026-06-01T00:00:00.000Z",
    source: "server",
  });
  const harness = await listen(adapters);
  try {
    const missing = await fetch(`${harness.base}/admin/players`);
    assert.equal(missing.status, 401);
    const directory = await fetch(`${harness.base}/admin/players`, {
      headers: { authorization: `Bearer ${harness.token(reviewer)}` },
    });
    const directoryBody = (await directory.json()) as {
      data: { available: boolean; items: unknown[]; nextCursor: null };
    };
    assert.equal(directory.status, 200);
    assert.equal(directoryBody.data.available, false);
    assert.equal(directoryBody.data.items.length, 0);
    const country = await fetch(`${harness.base}/admin/players?country=IN&status=active`, {
      headers: { authorization: `Bearer ${harness.token(chief)}` },
    });
    const countryBody = (await country.json()) as { error: { code: string } };
    assert.equal(country.status, 503);
    assert.equal(countryBody.error.code, "policy_unconfigured");
    const role = await fetch(`${harness.base}/admin/players?role=super_admin`, {
      headers: { authorization: `Bearer ${harness.token(operations)}` },
    });
    const roleBody = (await role.json()) as { error: { code: string } };
    assert.equal(role.status, 400);
    assert.equal(roleBody.error.code, "client_identity_rejected");
    const scored = await fetch(`${harness.base}/admin/players?playerId=player-1&points=100`, {
      headers: { authorization: `Bearer ${harness.token(manager)}` },
    });
    const scoredBody = (await scored.json()) as { error: { code: string } };
    assert.equal(scored.status, 400);
    assert.equal(scoredBody.error.code, "client_score_rejected");
    const detail = await fetch(`${harness.base}/admin/players/player-1`, {
      headers: { authorization: `Bearer ${harness.token(manager)}` },
    });
    const detailText = await detail.text();
    const detailBody = JSON.parse(detailText) as {
      data: {
        player: { ageCategory: string; privacy: { worldLeaderboardVisibility: boolean } };
        awards: { items: { source: string }[] };
        activity: { masteryAvailable: boolean; zones: { thresholds: null }[] };
      };
    };
    assert.equal(detail.status, 200);
    assert.equal(detailBody.data.player.ageCategory, "15-17");
    assert.equal(detailBody.data.player.privacy.worldLeaderboardVisibility, false);
    assert.equal(detailBody.data.awards.items[0]?.source, "server");
    assert.equal(detailBody.data.activity.masteryAvailable, false);
    assert.equal(detailBody.data.activity.zones.length, 5);
    assert.equal(detailText.includes("dateOfBirth"), false);
    assert.equal(detailText.includes("hidden-subject"), false);
    assert.equal(detailText.includes("password"), false);
    const unknown = await fetch(`${harness.base}/admin/players/missing-player`, {
      headers: { authorization: `Bearer ${harness.token(reviewer)}` },
    });
    assert.equal(unknown.status, 404);
    const deleted = await fetch(`${harness.base}/admin/players/player-1`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(chief)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ status: "deleted", playerId: "other" }),
    });
    assert.equal(deleted.status, 404);
    const stored = await adapters.players.findById("player-1");
    assert.equal(stored?.status, "active");
    const games = await fetch(`${harness.base}/admin/games/zones`, {
      headers: { authorization: `Bearer ${harness.token(operations)}` },
    });
    assert.equal(games.status, 200);
    const achievements = await fetch(`${harness.base}/admin/achievements/definitions`, {
      headers: { authorization: `Bearer ${harness.token(reviewer)}` },
    });
    const achievementBody = (await achievements.json()) as { data: { available: boolean } };
    assert.equal(achievements.status, 200);
    assert.equal(achievementBody.data.available, false);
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
