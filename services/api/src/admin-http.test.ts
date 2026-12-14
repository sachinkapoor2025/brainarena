import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import type { PlayerReport, StoredAppeal } from "@brainarena/shared-types";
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

test("admin report and appeal routes use the verified Cognito group", async () => {
  const harness = await listen();
  try {
    const missing = await fetch(`${harness.base}/admin/reports`);
    assert.equal(missing.status, 401);
    const registered = await postJson(harness, "/players", "register-admin-1", registration(), {
      subject: "subject-1",
      origin: "origin-a",
    });
    assert.equal(registered.status, 201);
    const created = await postJson(harness, "/reports", "admin-http-report", reportBody(), {
      subject: "subject-1",
      origin: "origin-a",
    });
    assert.equal(created.status, 201);
    const report = created.body.data as PlayerReport;
    const playerRead = await fetch(`${harness.base}/admin/reports`, {
      headers: { authorization: `Bearer ${harness.token({ subject: "subject-1" })}` },
    });
    assert.equal(playerRead.status, 403);
    const ambiguous = await fetch(`${harness.base}/admin/reports`, {
      headers: {
        authorization: `Bearer ${harness.token({
          subject: "admin-both",
          groups: ["operations_manager", "super_admin"],
        })}`,
      },
    });
    assert.equal(ambiguous.status, 403);
    const listed = await fetch(`${harness.base}/admin/reports?limit=1`, {
      headers: { authorization: `Bearer ${harness.token(manager)}` },
    });
    assert.equal(listed.status, 200);
    const listedBody = (await listed.json()) as {
      data: { items: PlayerReport[]; nextCursor: string | null };
    };
    assert.equal(listedBody.data.items[0]?.id, report.id);
    assert.equal(listedBody.data.items[0]?.moderatedBy, null);
    const detail = await fetch(`${harness.base}/admin/reports/${report.id}`, {
      headers: { authorization: `Bearer ${harness.token(reviewer)}` },
    });
    assert.equal(detail.status, 200);
    const blocked = await postEmpty(harness, `/admin/reports/${report.id}/act`, manager);
    assert.equal(blocked.status, 403);
    const early = await postEmpty(harness, `/admin/reports/${report.id}/act`, operations);
    assert.equal(early.status, 409);
    const claimed = await fetch(`${harness.base}/admin/reports/${report.id}/review`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(operations)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ role: "super_admin" }),
    });
    assert.equal(claimed.status, 400);
    const reviewed = await postEmpty(harness, `/admin/reports/${report.id}/review`, operations);
    assert.equal(reviewed.status, 200);
    assert.equal(reviewed.body.data.status, "under_review");
    assert.equal(reviewed.body.data.moderatedBy, operations.subject);
    const actioned = await postEmpty(harness, `/admin/reports/${report.id}/act`, operations);
    assert.equal(actioned.status, 200);
    assert.equal(actioned.body.data.status, "actioned");
    const visible = await fetch(`${harness.base}/reports/${report.id}`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
      },
    });
    assert.equal(visible.status, 200);
    const visibleBody = (await visible.json()) as { data: PlayerReport };
    assert.equal(visibleBody.data.status, "actioned");
    assert.equal(Object.hasOwn(visibleBody.data, "moderatedBy"), false);
    const appeal = await postJson(harness, "/appeals", "admin-http-appeal", appealBody(report.id), {
      subject: "subject-1",
      origin: "origin-a",
    });
    assert.equal(appeal.status, 201);
    const stored = appeal.body.data as unknown as StoredAppeal;
    assert.equal(stored.slaDueAt, "2026-06-04T00:00:00.000Z");
    const appealQueue = await fetch(`${harness.base}/admin/appeals?limit=1`, {
      headers: { authorization: `Bearer ${harness.token(manager)}` },
    });
    assert.equal(appealQueue.status, 200);
    const appealQueueBody = (await appealQueue.json()) as {
      data: {
        items: StoredAppeal[];
        nextCursor: string | null;
        viewer: { subject: string; role: string };
      };
    };
    assert.equal(appealQueueBody.data.items[0]?.id, stored.id);
    assert.equal(appealQueueBody.data.viewer.subject, manager.subject);
    assert.equal(appealQueueBody.data.viewer.role, "content_manager");
    const appealFilter = await fetch(`${harness.base}/admin/appeals?status=submitted`, {
      headers: { authorization: `Bearer ${harness.token(manager)}` },
    });
    assert.equal(appealFilter.status, 400);
    const fixtureAppeal = await fetch(`${harness.base}/admin/appeals`, {
      headers: { authorization: "Bearer fixture" },
    });
    assert.equal(fixtureAppeal.status, 401);
    const forgedOutcome = await fetch(`${harness.base}/admin/appeals/${stored.id}/resolve`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(chief)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ outcome: "upheld" }),
    });
    assert.equal(forgedOutcome.status, 400);
    const forgedOutcomeBody = (await forgedOutcome.json()) as { error: { code: string } };
    assert.equal(forgedOutcomeBody.error.code, "client_identity_rejected");
    const forgedClock = await fetch(`${harness.base}/admin/appeals/${stored.id}/resolve`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token(chief)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ resolvedAt: "2020-01-01T00:00:00.000Z" }),
    });
    assert.equal(forgedClock.status, 400);
    const forgedClockBody = (await forgedClock.json()) as { error: { code: string } };
    assert.equal(forgedClockBody.error.code, "client_clock_rejected");
    const managerReview = await postEmpty(harness, `/admin/appeals/${stored.id}/review`, manager);
    assert.equal(managerReview.status, 403);
    const beforeReview = await fetch(`${harness.base}/admin/appeals/${stored.id}`, {
      headers: { authorization: `Bearer ${harness.token(reviewer)}` },
    });
    assert.equal(beforeReview.status, 200);
    const beforeBody = (await beforeReview.json()) as { data: StoredAppeal };
    assert.equal(beforeBody.data.status, "submitted");
    assert.equal(beforeBody.data.outcome, null);
    assert.equal(beforeBody.data.resolvedAt, null);
    const own = await postEmpty(harness, `/admin/appeals/${stored.id}/resolve`, operations);
    assert.equal(own.status, 403);
    const started = await postEmpty(harness, `/admin/appeals/${stored.id}/review`, chief);
    assert.equal(started.status, 200);
    assert.equal(started.body.data.status, "under_review");
    const resolved = await postEmpty(harness, `/admin/appeals/${stored.id}/resolve`, chief);
    assert.equal(resolved.status, 503);
    assert.equal(resolved.body.error.code, "policy_unconfigured");
    const held = await fetch(`${harness.base}/admin/appeals/${stored.id}`, {
      headers: { authorization: `Bearer ${harness.token(chief)}` },
    });
    assert.equal(held.status, 200);
    const heldBody = (await held.json()) as { data: StoredAppeal };
    assert.equal(heldBody.data.status, "under_review");
    assert.equal(heldBody.data.outcome, null);
    assert.equal(heldBody.data.resolvedAt, null);
    const owner = await fetch(`${harness.base}/appeals/${stored.id}`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
      },
    });
    assert.equal(owner.status, 200);
    const ownerBody = (await owner.json()) as { data: StoredAppeal };
    assert.equal(ownerBody.data.status, "under_review");
    assert.equal(ownerBody.data.outcome, null);
    assert.equal(Object.hasOwn(ownerBody.data, "moderatedBy"), false);
    await postJson(
      harness,
      "/players",
      "register-admin-2",
      registration("Ravi", "register-admin-2"),
      {
        subject: "subject-2",
        origin: "origin-b",
      },
    );
    const otherPlayer = await fetch(`${harness.base}/appeals/${stored.id}`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-2", origin: "origin-b" })}`,
      },
    });
    assert.equal(otherPlayer.status, 404);
    const otherBody = (await otherPlayer.json()) as { error: { message: string } };
    assert.equal(otherBody.error.message.includes("Please review this decision."), false);
    const revoked = await fetch(`${harness.base}/players/me/sessions/origin-a/revoke`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token({
          subject: "subject-1",
          origin: "origin-a",
          groups: ["operations_manager"],
        })}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });
    assert.equal(revoked.status, 200);
    const blockedAdmin = await fetch(`${harness.base}/admin/reports`, {
      headers: {
        authorization: `Bearer ${harness.token({
          subject: "subject-1",
          origin: "origin-a",
          groups: ["operations_manager"],
        })}`,
      },
    });
    assert.equal(blockedAdmin.status, 401);
    const unregistered = await fetch(`${harness.base}/admin/reports`, { method: "POST" });
    assert.equal(unregistered.status, 404);
    const filtered = await fetch(`${harness.base}/admin/reports?status=submitted`, {
      headers: { authorization: `Bearer ${harness.token(manager)}` },
    });
    assert.equal(filtered.status, 400);
    const content = await fetch(`${harness.base}/admin/content`, {
      headers: { authorization: `Bearer ${harness.token(manager)}` },
    });
    assert.equal(content.status, 200);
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
    const players = await fetch(`${harness.base}/admin/players`, {
      headers: { authorization: `Bearer ${harness.token(chief)}` },
    });
    const playerBody = (await players.json()) as { data: { available: boolean } };
    assert.equal(players.status, 200);
    assert.equal(playerBody.data.available, false);
  } finally {
    await close(harness.server);
  }
});

const manager = { subject: "content-1", groups: ["content_manager"] };
const reviewer = { subject: "review-1", groups: ["reviewer"] };
const operations = { subject: "ops-1", groups: ["operations_manager"] };
const chief = { subject: "super-1", groups: ["super_admin"] };

async function listen() {
  const adapters = createMemoryAdapters();
  const clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };
  let sequence = 0;
  const ids = {
    next(prefix: string) {
      sequence += 1;
      return `${prefix}-${String(sequence)}`;
    },
  };
  const fixture = createTokenFixture(config);
  const verifier = createCognitoAccessTokenVerifier({ config, jwks: fixture.jwks, clock });
  const server = startServer(
    0,
    "127.0.0.1",
    createApplication({ adapters, clock, ids, verifier, deletionPolicy: { gracePeriodMs: null } }),
  );
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  const issuedAt = Math.floor(Date.parse(clock.nowIso()) / 1000);
  return {
    server,
    base: `http://127.0.0.1:${address.port}`,
    token(input: { subject: string; origin?: string; groups?: readonly string[] }) {
      return fixture.sign(
        fixture.accessClaims({
          sub: input.subject,
          email_verified: true,
          iat: issuedAt,
          exp: issuedAt + 3600,
          ...(input.origin === undefined ? {} : { origin_jti: input.origin }),
          ...(input.groups === undefined ? {} : { "cognito:groups": [...input.groups] }),
        }),
      );
    },
  };
}

function registration(displayName = "Ananya", idempotencyKey = "register-admin-1") {
  return {
    displayName,
    ageCategory: "18+",
    countryCode: "IN",
    guestSessionId: null,
    idempotencyKey,
  };
}

function reportBody() {
  return {
    target: "profile",
    reason: "spam",
    explanation: "This profile repeats a promo link.",
    idempotencyKey: "admin-http-report",
    attachments: [],
  };
}

function appealBody(decisionId: string) {
  return {
    decisionId,
    explanation: "Please review this decision.",
    idempotencyKey: "admin-http-appeal",
    attachments: [],
  };
}

async function postJson(
  harness: Awaited<ReturnType<typeof listen>>,
  path: string,
  key: string,
  body: unknown,
  input: { subject: string; origin?: string; groups?: readonly string[] },
) {
  const response = await fetch(`${harness.base}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "idempotency-key": key,
      authorization: `Bearer ${harness.token(input)}`,
    },
    body: JSON.stringify(body),
  });
  return {
    status: response.status,
    body: (await response.json()) as {
      data: { playerId?: string; status?: string; moderatedBy?: string | null };
      error: { code: string };
    },
  };
}

async function postEmpty(
  harness: Awaited<ReturnType<typeof listen>>,
  path: string,
  input: { subject: string; groups: readonly string[] },
) {
  const response = await fetch(`${harness.base}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${harness.token(input)}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({}),
  });
  return {
    status: response.status,
    body: (await response.json()) as {
      data: {
        status?: string;
        moderatedBy?: string | null;
        outcome?: null;
        withinSla?: boolean | null;
        explanation?: string;
      };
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
