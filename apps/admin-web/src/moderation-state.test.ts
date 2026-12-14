import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { moderationPanelState } from "./moderation-state.ts";

describe("moderation panel state", () => {
  it("keeps an access failure separate from an empty queue", () => {
    assert.equal(moderationPanelState("unauthenticated"), "restricted");
    assert.equal(moderationPanelState("forbidden"), "restricted");
  });

  it("keeps a missing or rejected report separate from an unavailable service", () => {
    assert.equal(moderationPanelState("not_found"), "invalid");
    assert.equal(moderationPanelState("validation_error"), "invalid");
    assert.equal(moderationPanelState("invalid_transition"), "invalid");
    assert.equal(moderationPanelState("client_identity_rejected"), "invalid");
    assert.equal(moderationPanelState("client_clock_rejected"), "invalid");
  });

  it("treats an unreachable service as unavailable", () => {
    assert.equal(moderationPanelState("policy_unconfigured"), "unavailable");
    assert.equal(moderationPanelState("unavailable"), "unavailable");
  });
});
