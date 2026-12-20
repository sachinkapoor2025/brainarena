import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { greetingName, memberSince, roleBadge } from "./account-display.ts";

describe("account display", () => {
  it("uses the registered name and the assigned role", () => {
    assert.equal(greetingName("Nitin Bhatt"), "Nitin");
    assert.equal(roleBadge("super_admin"), "SUPER ADMIN");
    assert.equal(memberSince("2026-12-20T08:15:00.000Z"), "Member since 20 Dec 2026");
  });

  it("does not invent missing account metadata", () => {
    assert.equal(greetingName(null), null);
    assert.equal(greetingName("   "), null);
    assert.equal(roleBadge(undefined), null);
    assert.equal(roleBadge("admin"), null);
    assert.equal(memberSince(null), null);
    assert.equal(memberSince("not-a-date"), null);
  });
});
