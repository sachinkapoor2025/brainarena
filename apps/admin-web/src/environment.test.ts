import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readEnvironment } from "./environment.ts";

describe("readEnvironment", () => {
  it("accepts only exact DEV and PROD", () => {
    assert.deepEqual(readEnvironment("DEV"), { status: "configured", name: "DEV" });
    assert.deepEqual(readEnvironment("PROD"), { status: "configured", name: "PROD" });
  });

  it("does not treat a missing or invalid value as production", () => {
    for (const value of [undefined, "", "prod", "production", "dev", " DEV ", "PROD ", "staging"]) {
      const state = readEnvironment(value);
      assert.equal(state.status, "unconfigured");
      assert.equal(state.name, "UNCONFIGURED");
      assert.notEqual(state.name, "PROD");
    }
  });
});
