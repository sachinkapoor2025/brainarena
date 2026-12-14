import assert from "node:assert/strict";
import test from "node:test";
import { createPlatformService } from "./platform-service.js";

const service = createPlatformService();
const chief = { subject: "super-platform", role: "super_admin" as const };

test("platform status uses the permission map and invents no metric", () => {
  const read = service.snapshot(chief, {});
  assert.equal(read.ok, true);
  if (!read.ok) {
    return;
  }
  assert.equal(read.data.viewer.role, "super_admin");
  assert.equal(read.data.leaderboards.available, false);
  assert.equal(read.data.leaderboards.drift, null);
  assert.equal(read.data.communications.available, false);
  assert.equal(read.data.analytics.available, false);
  assert.equal(read.data.budget.available, false);
  assert.equal(read.data.budget.spend, null);
  assert.deepEqual(read.data.budget.alertPercents, [50, 80, 100]);
  assert.equal(read.data.settings.available, false);
  assert.equal(read.data.matrix.grants, false);
  assert.equal(read.data.matrix.selfApprovalAllowed, false);
  assert.equal(read.data.matrix.selfAppealAllowed, false);
  assert.equal(read.data.actions.length, 0);
  const draft = row(read.data, "draft_content");
  const approve = row(read.data, "approve_content");
  const publish = row(read.data, "publish");
  const moderate = row(read.data, "moderate");
  const dlq = row(read.data, "dlq_override");
  const assign = row(read.data, "assign_roles");
  assert.equal(draft.allowed.content_manager, true);
  assert.equal(draft.allowed.reviewer, false);
  assert.equal(approve.allowed.content_manager, false);
  assert.equal(approve.allowed.reviewer, true);
  assert.equal(publish.allowed.operations_manager, false);
  assert.equal(publish.allowed.super_admin, true);
  assert.equal(moderate.allowed.operations_manager, true);
  assert.equal(moderate.allowed.reviewer, false);
  assert.equal(dlq.allowed.operations_manager, false);
  assert.equal(dlq.allowed.super_admin, true);
  assert.equal(assign.allowed.super_admin, true);
  assert.equal(JSON.stringify(read.data).includes("0 drift"), false);
  assert.equal(JSON.stringify(read.data).includes("46%"), false);
  assert.equal(
    failure(service.snapshot(chief, { role: "super_admin" })),
    "client_identity_rejected",
  );
  assert.equal(
    failure(service.snapshot(chief, { at: "2026-12-12T00:00:00.000Z" })),
    "client_clock_rejected",
  );
  assert.equal(failure(service.snapshot(chief, { spend: "46" })), "validation_error");
  assert.equal(failure(service.mutate(chief, { role: "super_admin" })), "client_identity_rejected");
  assert.equal(failure(service.mutate(chief, {})), "not_found");
});

function row(
  data: {
    matrix: { rows: readonly { capability: string; allowed: Record<string, boolean> }[] };
  },
  capability: string,
) {
  const found = data.matrix.rows.find((item) => item.capability === capability);
  assert.ok(found);
  return found;
}

function failure(result: { ok: boolean; code?: string }): string {
  assert.equal(result.ok, false);
  if (result.ok) {
    return "";
  }
  return result.code ?? "";
}
