import assert from "node:assert/strict";
import test from "node:test";
import { createDlqService, dlqMaxChainDepth, dlqRetentionDays } from "./dlq-service.js";

const service = createDlqService();
const chief = { subject: "super-dlq", role: "super_admin" as const };
const manager = { subject: "ops-dlq", role: "operations_manager" as const };

test("the DLQ snapshot stores no message and does not accept a client field", () => {
  const read = service.snapshot(chief, {});
  assert.equal(read.ok, true);
  if (!read.ok) {
    return;
  }
  assert.equal(read.data.viewer.subject, chief.subject);
  assert.equal(read.data.viewer.role, "super_admin");
  assert.equal(read.data.retentionDays, dlqRetentionDays);
  assert.equal(read.data.maxChainDepth, dlqMaxChainDepth);
  assert.equal(read.data.messages.available, false);
  assert.equal(read.data.messages.items.length, 0);
  assert.equal(read.data.chain.available, false);
  assert.equal(read.data.chain.items.length, 0);
  assert.equal(read.data.categories.length, 3);
  assert.equal(
    read.data.categories.every((category) => category.count === null),
    true,
  );
  assert.equal(read.data.override.available, false);
  assert.equal(read.data.actions.length, 0);
  assert.equal(service.snapshot(manager, { role: "super_admin" }).ok, false);
  assert.equal(
    failure(service.snapshot(manager, { role: "super_admin" })),
    "client_identity_rejected",
  );
  assert.equal(
    failure(service.snapshot(manager, { failedAt: "2026-12-10T00:00:00.000Z" })),
    "client_clock_rejected",
  );
  assert.equal(failure(service.snapshot(manager, { depth: "3" })), "validation_error");
});

test("final override stays closed for every role and writes nothing", () => {
  assert.equal(failure(service.override(manager, {})), "forbidden");
  assert.equal(
    failure(service.override(chief, { jobId: "job_88412" })),
    "client_identity_rejected",
  );
  assert.equal(
    failure(service.override(chief, { executedAt: "2026-12-10T14:18:00.000Z" })),
    "client_clock_rejected",
  );
  assert.equal(failure(service.override(chief, { reason: "DATA_CORRECTION" })), "validation_error");
  assert.equal(
    failure(service.override(chief, { outcome: "recovered" })),
    "client_identity_rejected",
  );
  const first = service.override(chief, {});
  const second = service.override(chief, {});
  assert.equal(failure(first), "policy_unconfigured");
  assert.equal(failure(second), "policy_unconfigured");
});

function failure(result: { ok: boolean; code?: string }): string {
  assert.equal(result.ok, false);
  if (result.ok) {
    return "";
  }
  return result.code ?? "";
}
