import assert from "node:assert/strict";
import test from "node:test";
import { recordAudit } from "./record.js";
import { createAuditReadService } from "./audit-read-service.js";

const service = createAuditReadService();
const chief = { subject: "super-audit", role: "super_admin" as const };

test("the audit status does not verify an empty history or accept a client hash", () => {
  const read = service.snapshot(chief, {});
  assert.equal(read.ok, true);
  if (!read.ok) {
    return;
  }
  assert.equal(read.data.viewer.subject, chief.subject);
  assert.equal(read.data.integrity.status, "not_verified");
  assert.equal(read.data.integrity.checked, false);
  assert.equal(read.data.checkpoints.interval, 10);
  assert.equal(read.data.checkpoints.latest, null);
  assert.equal(read.data.checkpoints.available, false);
  assert.equal(read.data.history.available, false);
  assert.equal(read.data.history.items.length, 0);
  assert.equal(read.data.history.nextCursor, null);
  assert.equal(read.data.actions.length, 0);
  assert.equal(JSON.stringify(read.data).includes("HEALTHY"), false);
  assert.equal(
    failure(service.snapshot(chief, { previousHash: "9f8c" })),
    "client_identity_rejected",
  );
  assert.equal(
    failure(service.snapshot(chief, { at: "2026-12-10T14:20:00.000Z" })),
    "client_clock_rejected",
  );
  assert.equal(failure(service.snapshot(chief, { cursor: "page-2" })), "validation_error");
  assert.equal(
    failure(service.snapshot(chief, { actorId: "player-1" })),
    "client_identity_rejected",
  );
});

test("a mutation does not append or rewrite, and record creation still requires a server clock", () => {
  assert.equal(
    failure(service.mutate(chief, { action: "CHECKPOINT_VERIFIED" })),
    "client_identity_rejected",
  );
  assert.equal(failure(service.mutate(chief, { currentHash: "a4e2" })), "client_identity_rejected");
  assert.equal(failure(service.mutate(chief, { status: "HEALTHY" })), "client_identity_rejected");
  assert.equal(failure(service.mutate(chief, {})), "not_found");
  assert.equal(failure(service.mutate(chief, {})), "not_found");
  const client = recordAudit({
    action: "account_deletion_requested",
    actorId: "player-1",
    clock: { source: "client", at: "2026-01-01T00:00:00.000Z" },
  });
  assert.equal(client.ok, false);
  const recorded = recordAudit({
    action: "account_deletion_requested",
    actorId: "player-1",
    clock: { source: "server", at: "2026-01-01T00:00:00.000Z" },
  });
  assert.equal(recorded.ok, true);
  if (recorded.ok) {
    assert.equal("previousHash" in recorded.record, false);
    assert.equal("currentHash" in recorded.record, false);
  }
});

function failure(result: { ok: boolean; code?: string }): string {
  assert.equal(result.ok, false);
  if (result.ok) {
    return "";
  }
  return result.code ?? "";
}
