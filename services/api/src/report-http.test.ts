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

test("report and appeal routes stay on the player contract and the verified subject", async () => {
  const harness = await listen();
  try {
    const missing = await fetch(`${harness.base}/reports`);
    assert.equal(missing.status, 401);
    const registered = await postJson(
      harness,
      "/players",
      "register-safety-1",
      registration("register-safety-1"),
      {
        subject: "subject-1",
      },
    );
    assert.equal(registered.status, 201);
    const playerId = registered.body.data.playerId;
    if (typeof playerId !== "string") {
      throw new Error("registration did not return a player id");
    }
    await postJson(
      harness,
      "/players",
      "register-safety-2",
      registration("register-safety-2", "Ravi"),
      {
        subject: "subject-2",
      },
    );
    const claimed = await postJson(
      harness,
      "/reports",
      "report-http-claim",
      { ...reportBody("report-http-claim"), playerId: "player-other" },
      { subject: "subject-1", origin: "origin-a" },
    );
    assert.equal(claimed.status, 400);
    assert.equal(claimed.body.error.code, "client_identity_rejected");
    const status = await postJson(
      harness,
      "/reports",
      "report-http-status",
      { ...reportBody("report-http-status"), status: "dismissed" },
      { subject: "subject-1", origin: "origin-a" },
    );
    assert.equal(status.status, 400);
    assert.equal(status.body.error.code, "client_identity_rejected");
    const created = await postJson(
      harness,
      "/reports",
      "report-http-1",
      reportBody("report-http-1"),
      { subject: "subject-1", origin: "origin-a" },
    );
    assert.equal(created.status, 201);
    const report = created.body.data as PlayerReport;
    assert.equal(report.playerId, playerId);
    assert.equal(report.status, "submitted");
    assert.equal(report.submittedAt, "2026-06-01T00:00:00.000Z");
    assert.equal(JSON.stringify(report).includes("moderatorNote"), false);
    const replay = await postJson(
      harness,
      "/reports",
      "report-http-1",
      reportBody("report-http-1"),
      { subject: "subject-1", origin: "origin-a" },
    );
    assert.equal(replay.status, 201);
    assert.equal((replay.body.data as PlayerReport).id, report.id);
    const second = await postJson(
      harness,
      "/reports",
      "report-http-2",
      reportBody("report-http-2"),
      { subject: "subject-1", origin: "origin-a" },
    );
    assert.equal(second.status, 201);
    const listed = await fetch(`${harness.base}/reports?limit=1`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
      },
    });
    assert.equal(listed.status, 200);
    const listedBody = (await listed.json()) as {
      data: { items: PlayerReport[]; nextCursor: string | null };
    };
    assert.equal(listedBody.data.items.length, 1);
    assert.ok(listedBody.data.nextCursor !== null);
    const read = await fetch(`${harness.base}/reports/${report.id}`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
      },
    });
    assert.equal(read.status, 200);
    const other = await fetch(`${harness.base}/reports/${report.id}`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-2", origin: "origin-b" })}`,
      },
    });
    assert.equal(other.status, 404);
    const otherBody = (await other.json()) as { error: { code: string } };
    assert.equal(otherBody.error.code, "not_found");
    const alias = await fetch(`${harness.base}/players/me/reports`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
      },
    });
    assert.equal(alias.status, 404);

    await harness.adapters.reports.save({
      id: "decision-http",
      playerId,
      target: "profile",
      reason: "spam",
      explanation: "The review already recorded a decision.",
      attachments: [],
      status: "actioned",
      submittedAt: "2026-05-01T00:00:00.000Z",
      moderatedBy: null,
    });
    const clientDeadline = await postJson(
      harness,
      "/appeals",
      "appeal-http-deadline",
      {
        ...appealBody("appeal-http-deadline", "decision-http"),
        slaDueAt: "2026-06-04T00:00:00.000Z",
      },
      { subject: "subject-1", origin: "origin-a" },
    );
    assert.equal(clientDeadline.status, 400);
    assert.equal(clientDeadline.body.error.code, "client_clock_rejected");
    const clientStatus = await postJson(
      harness,
      "/appeals",
      "appeal-http-status",
      { ...appealBody("appeal-http-status", "decision-http"), status: "resolved" },
      { subject: "subject-1", origin: "origin-a" },
    );
    assert.equal(clientStatus.status, 400);
    assert.equal(clientStatus.body.error.code, "client_identity_rejected");
    const appealed = await postJson(
      harness,
      "/appeals",
      "appeal-http-1",
      appealBody("appeal-http-1", "decision-http"),
      { subject: "subject-1", origin: "origin-a" },
    );
    assert.equal(appealed.status, 201);
    const appeal = appealed.body.data as StoredAppeal;
    assert.equal(appeal.playerId, playerId);
    assert.equal(appeal.decisionId, "decision-http");
    assert.equal(appeal.status, "submitted");
    assert.equal(appeal.slaDueAt, "2026-06-04T00:00:00.000Z");
    assert.equal(appeal.outcome, null);
    assert.equal(appeal.explanation, "Please review this decision.");
    const decide = await fetch(`${harness.base}/appeals/${appeal.id}/resolve`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
        "content-type": "application/json",
        "idempotency-key": "appeal-http-resolve",
      },
      body: JSON.stringify({}),
    });
    assert.equal(decide.status, 404);
    const appealRead = await fetch(`${harness.base}/appeals/${appeal.id}`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
      },
    });
    assert.equal(appealRead.status, 200);
    const appealReadBody = (await appealRead.json()) as { data: StoredAppeal };
    assert.equal(appealReadBody.data.explanation, "Please review this decision.");
    const appealHidden = await fetch(`${harness.base}/appeals/${appeal.id}`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-2", origin: "origin-b" })}`,
      },
    });
    assert.equal(appealHidden.status, 404);
    const appealHiddenBody = (await appealHidden.json()) as { error: { message: string } };
    assert.equal(appealHiddenBody.error.message.includes("Please review this decision."), false);
    const appealList = await fetch(`${harness.base}/appeals`, {
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-2", origin: "origin-b" })}`,
      },
    });
    assert.equal(appealList.status, 200);
    const appealListBody = (await appealList.json()) as { data: { items: StoredAppeal[] } };
    assert.equal(appealListBody.data.items.length, 0);

    const revoked = await fetch(`${harness.base}/players/me/sessions/origin-a/revoke`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${harness.token({ subject: "subject-1", origin: "origin-a" })}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({}),
    });
    assert.equal(revoked.status, 200);
    const blocked = await postJson(
      harness,
      "/reports",
      "report-http-3",
      reportBody("report-http-3"),
      { subject: "subject-1", origin: "origin-a" },
    );
    assert.equal(blocked.status, 401);
  } finally {
    await close(harness.server);
  }
});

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
    adapters,
    server,
    base: `http://127.0.0.1:${address.port}`,
    token(input: { subject: string; origin?: string }) {
      return fixture.sign(
        fixture.accessClaims({
          sub: input.subject,
          email_verified: true,
          iat: issuedAt,
          exp: issuedAt + 3600,
          ...(input.origin === undefined ? {} : { origin_jti: input.origin }),
        }),
      );
    },
  };
}

function registration(idempotencyKey: string, displayName = "Ananya") {
  return {
    displayName,
    ageCategory: "18+",
    countryCode: "IN",
    guestSessionId: null,
    idempotencyKey,
  };
}

function reportBody(idempotencyKey: string) {
  return {
    target: "profile",
    reason: "spam",
    explanation: "This profile repeats a promo link.",
    idempotencyKey,
    attachments: [],
  };
}

function appealBody(idempotencyKey: string, decisionId: string) {
  return {
    decisionId,
    explanation: "Please review this decision.",
    idempotencyKey,
    attachments: [],
  };
}

async function postJson(
  harness: {
    base: string;
    token(input: { subject: string; origin?: string }): string;
  },
  path: string,
  key: string,
  body: unknown,
  input: { subject: string; origin?: string },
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
      data: { playerId?: string };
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
