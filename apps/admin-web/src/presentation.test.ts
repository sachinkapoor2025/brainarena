import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { adminRoles } from "@brainarena/shared-types";
import type { EnvironmentState } from "./environment.ts";
import {
  developmentFixtures,
  resolveDevelopmentFixture,
  withFixture,
  type DevelopmentFixture,
} from "./fixtures.ts";
import {
  appealPresentation,
  contentStudioLines,
  dlqLine,
  moderationLines,
  platformLines,
  type CapabilityLine,
} from "./presentation.ts";

const development: EnvironmentState = { status: "configured", name: "DEV" };
const production: EnvironmentState = { status: "configured", name: "PROD" };
const unconfigured: EnvironmentState = { status: "unconfigured", name: "UNCONFIGURED" };

function fixture(id: DevelopmentFixture["id"]): DevelopmentFixture {
  const found = developmentFixtures.find((item) => item.id === id);
  if (found === undefined) {
    throw new Error(`Missing fixture ${id}`);
  }
  return found;
}

function previewValue<T>(result: { status: "closed" } | { status: "preview"; value: T }): T {
  if (result.status !== "preview") {
    throw new Error("Expected a development preview.");
  }
  return result.value;
}

function allowed(lines: readonly { id: string; allowed: boolean }[], id: string): boolean {
  const found = lines.find((line) => line.id === id);
  if (found === undefined) {
    throw new Error(`Missing line ${id}`);
  }
  return found.allowed;
}

describe("development fixtures", () => {
  it("covers the four administrative roles and no others", () => {
    assert.deepEqual(
      [...developmentFixtures.map((item) => item.role)].sort(),
      [...adminRoles].sort(),
    );
  });

  it("rejects a client-supplied role even when a fixture id is also present", () => {
    const rejected = resolveDevelopmentFixture({
      fixture: "super-admin",
      role: "super_admin",
      environment: development,
    });
    assert.equal(rejected.status, "rejected");
    assert.equal(rejected.identity, "none");
    assert.equal(
      resolveDevelopmentFixture({ fixture: null, role: "reviewer", environment: development })
        .status,
      "rejected",
    );
    assert.equal(
      resolveDevelopmentFixture({ fixture: "root", role: null, environment: unconfigured }).status,
      "rejected",
    );
    assert.deepEqual(
      resolveDevelopmentFixture({ fixture: null, role: null, environment: development }),
      { status: "none", identity: "none" },
    );
    assert.deepEqual(
      resolveDevelopmentFixture({ fixture: "", role: "", environment: development }),
      { status: "none", identity: "none" },
    );
  });

  it("resolves a known fixture id as an unauthenticated development preview", () => {
    const selected = resolveDevelopmentFixture({
      fixture: "content-manager",
      role: null,
      environment: development,
    });
    assert.equal(selected.status, "selected");
    assert.equal(selected.identity, "none");
    if (selected.status === "selected") {
      assert.equal(selected.fixture.role, "content_manager");
    }
    assert.equal(withFixture("/content", "content-manager"), "/content?fixture=content-manager");
    assert.equal(withFixture("/content", null), "/content");
  });

  it("keeps development fixtures closed in production", () => {
    for (const input of [
      { fixture: "super-admin", role: null },
      { fixture: "super-admin", role: "super_admin" },
      { fixture: null, role: null },
      { fixture: "root", role: null },
    ]) {
      const resolution = resolveDevelopmentFixture({ ...input, environment: production });
      assert.deepEqual(resolution, { status: "closed", identity: "none" });
    }
    assert.equal(contentStudioLines(fixture("super-admin"), production).status, "closed");
    assert.equal(moderationLines(fixture("operations-manager"), production).status, "closed");
    assert.equal(appealPresentation(fixture("operations-manager"), production).status, "closed");
    assert.equal(dlqLine(fixture("super-admin"), production).status, "closed");
    assert.equal(platformLines(fixture("super-admin"), production).status, "closed");
  });
});

describe("authorization presentation", () => {
  it("shows content-studio states from authorizeAdmin", () => {
    const manager = previewValue(contentStudioLines(fixture("content-manager"), development));
    assert.equal(allowed(manager, "draft"), true);
    assert.equal(allowed(manager, "approve-other"), false);
    assert.equal(allowed(manager, "approve-own"), false);
    assert.equal(allowed(manager, "publish"), false);

    const reviewer = previewValue(contentStudioLines(fixture("reviewer"), development));
    assert.equal(allowed(reviewer, "draft"), false);
    assert.equal(allowed(reviewer, "approve-other"), true);
    assert.equal(allowed(reviewer, "approve-own"), false);
    assert.equal(allowed(reviewer, "publish"), false);

    const admin = previewValue(contentStudioLines(fixture("super-admin"), development));
    assert.equal(allowed(admin, "draft"), true);
    assert.equal(allowed(admin, "approve-other"), true);
    assert.equal(allowed(admin, "approve-own"), false);
    assert.equal(allowed(admin, "publish"), true);
  });

  it("keeps content manager and reviewer view-only for moderation", () => {
    for (const id of ["content-manager", "reviewer"] as const) {
      const lines: readonly CapabilityLine[] = previewValue(
        moderationLines(fixture(id), development),
      );
      assert.equal(allowed(lines, "view"), true);
      assert.equal(allowed(lines, "act"), false);
    }
    for (const id of ["operations-manager", "super-admin"] as const) {
      const lines: readonly CapabilityLine[] = previewValue(
        moderationLines(fixture(id), development),
      );
      assert.equal(allowed(lines, "view"), true);
      assert.equal(allowed(lines, "act"), true);
    }
  });

  it("locks an appeal when the fixture issued the original moderation action", () => {
    const operations = previewValue(appealPresentation(fixture("operations-manager"), development));
    assert.equal(operations.conflict, true);
    assert.equal(operations.decideOwn.allowed, false);
    assert.equal(operations.decideSample.allowed, false);

    const admin = previewValue(appealPresentation(fixture("super-admin"), development));
    assert.equal(admin.conflict, false);
    assert.equal(admin.decideOwn.allowed, false);
    assert.equal(admin.decideSample.allowed, true);

    const manager = previewValue(appealPresentation(fixture("content-manager"), development));
    assert.equal(manager.conflict, false);
    assert.equal(manager.decideSample.allowed, false);
    assert.equal(manager.view.allowed, true);
  });

  it("does not grant mastery recalculation or role assignment outside the map", () => {
    const manager = previewValue(platformLines(fixture("content-manager"), development));
    assert.equal(allowed(manager, "mastery"), false);
    assert.equal(allowed(manager, "assign-roles"), false);
    const admin = previewValue(platformLines(fixture("super-admin"), development));
    assert.equal(allowed(admin, "mastery"), true);
    assert.equal(allowed(admin, "assign-roles"), true);
    assert.equal(allowed(admin, "approve-own"), false);
  });

  it("denies DLQ override except for super admin", () => {
    assert.equal(previewValue(dlqLine(fixture("content-manager"), development)).allowed, false);
    assert.equal(previewValue(dlqLine(fixture("reviewer"), development)).allowed, false);
    assert.equal(previewValue(dlqLine(fixture("operations-manager"), development)).allowed, false);
    assert.equal(previewValue(dlqLine(fixture("super-admin"), development)).allowed, true);
  });
});
