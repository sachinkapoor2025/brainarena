import assert from "node:assert/strict";
import test from "node:test";
import type { AdminRole } from "@brainarena/shared-types";
import { healthPayload } from "../../handlers/health.js";
import { masteryRecalculationReason } from "../achievements/achievement-management-service.js";
import {
  createOperationsService,
  emailDeliveryReason,
  executionHistoryLimit,
  executionRetentionDays,
  notificationDeliveryReason,
  queueMetricReason,
} from "./operations-service.js";

const roles = ["content_manager", "reviewer", "operations_manager", "super_admin"] as const;

test("operations snapshot reads health and leaves every queue and job unconfigured", () => {
  const operations = createOperationsService();
  for (const role of roles) {
    const actor = { subject: `${role}-1`, role: role satisfies AdminRole };
    const read = operations.snapshot(actor, {});
    assert.equal(read.ok, true);
    if (!read.ok) {
      return;
    }
    assert.deepEqual(read.data.viewer, actor);
    assert.equal(read.data.api.service, healthPayload().data.service);
    assert.equal(read.data.api.productRoutesEnabled, healthPayload().data.productRoutesEnabled);
    assert.equal(read.data.api.source, "health");
    assert.equal(read.data.queues.length, 3);
    assert.deepEqual(
      read.data.queues.map((queue) => queue.name),
      ["critical", "standard", "analytics"],
    );
    assert.equal(
      read.data.queues.every(
        (queue) =>
          queue.available === false &&
          queue.depth === null &&
          queue.oldestAge === null &&
          queue.latencyP95 === null &&
          queue.errors === null &&
          queue.dlqDepth === null &&
          queue.status === "unconfigured" &&
          queue.reason === queueMetricReason,
      ),
      true,
    );
    assert.deepEqual(read.data.jobs.items, []);
    assert.equal(read.data.jobs.available, false);
    assert.equal(read.data.jobs.source, "mastery");
    assert.equal(read.data.jobs.reason, masteryRecalculationReason);
    assert.equal(read.data.notifications.available, false);
    assert.equal(read.data.notifications.reason, notificationDeliveryReason);
    assert.equal(read.data.email.available, false);
    assert.equal(read.data.email.reason, emailDeliveryReason);
    assert.deepEqual(read.data.executions.items, []);
    assert.equal(read.data.executions.limit, executionHistoryLimit);
    assert.equal(read.data.executions.retentionDays, executionRetentionDays);
    assert.equal(read.data.executions.nextCursor, null);
    assert.equal(read.data.executions.available, false);
    assert.deepEqual(read.data.actions, []);
    assert.equal(JSON.stringify(read.data).includes("job_88412"), false);
    assert.equal(JSON.stringify(read.data).includes("HEALTHY"), false);
  }
});

test("operations rejects forged identity, clock, metric, and cursor fields and does not act", () => {
  const operations = createOperationsService();
  const actor = { subject: "ops-1", role: "operations_manager" as const };
  const chief = { subject: "super-1", role: "super_admin" as const };
  assert.equal(
    failure(operations.snapshot(actor, { role: "super_admin" })),
    "client_identity_rejected",
  );
  assert.equal(
    failure(operations.snapshot(actor, { actorId: "forged" })),
    "client_identity_rejected",
  );
  assert.equal(
    failure(operations.snapshot(actor, { at: "2026-12-12T00:00:00.000Z" })),
    "client_clock_rejected",
  );
  assert.equal(failure(operations.snapshot(actor, { depth: "4" })), "validation_error");
  assert.equal(failure(operations.snapshot(actor, { cursor: "page-2" })), "validation_error");
  assert.equal(failure(operations.snapshot(actor, { limit: "50" })), "validation_error");
  assert.equal(failure(operations.act(chief, { role: "super_admin" })), "client_identity_rejected");
  assert.equal(failure(operations.act(chief, { outcome: "upheld" })), "client_identity_rejected");
  assert.equal(
    failure(operations.act(chief, { executedAt: "2026-12-10T14:18:00.000Z" })),
    "client_clock_rejected",
  );
  assert.equal(failure(operations.act(chief, { retry: true })), "validation_error");
  assert.equal(failure(operations.act(chief, { status: "healthy" })), "validation_error");
  assert.equal(failure(operations.act(actor, {})), "not_found");
  const after = operations.snapshot(actor, {});
  assert.equal(after.ok && after.data.jobs.items.length, 0);
  assert.equal(after.ok && after.data.actions.length, 0);
});

function failure(result: { ok: true } | { ok: false; code: string }): string | undefined {
  return result.ok ? undefined : result.code;
}
