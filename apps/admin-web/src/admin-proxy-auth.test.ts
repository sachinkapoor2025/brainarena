import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { adminProxyAuthorization } from "./admin-proxy-auth.ts";

const token = "dev-only-token";

describe("admin proxy development token", () => {
  it("forwards the development token only for exact DEV", () => {
    assert.equal(
      adminProxyAuthorization({
        incoming: null,
        environment: "DEV",
        developmentToken: token,
      }),
      `Bearer ${token}`,
    );
    assert.equal(
      adminProxyAuthorization({
        incoming: null,
        environment: "DEV",
        developmentToken: `  ${token}  `,
      }),
      `Bearer ${token}`,
    );
  });

  it("keeps an explicit Authorization header in every environment", () => {
    for (const environment of ["DEV", "PROD", undefined, "", "dev", "staging"]) {
      assert.equal(
        adminProxyAuthorization({
          incoming: "Bearer caller-token",
          environment,
          developmentToken: token,
        }),
        "Bearer caller-token",
      );
    }
  });

  it("does not forward the development token outside exact DEV", () => {
    for (const environment of [
      "PROD",
      undefined,
      "",
      " ",
      "dev",
      "Dev",
      "development",
      "PROD ",
      "production",
      "staging",
      "UNCONFIGURED",
    ]) {
      assert.equal(
        adminProxyAuthorization({
          incoming: null,
          environment,
          developmentToken: token,
        }),
        null,
      );
    }
  });

  it("does not invent a token when DEV has none", () => {
    assert.equal(
      adminProxyAuthorization({
        incoming: null,
        environment: "DEV",
        developmentToken: undefined,
      }),
      null,
    );
    assert.equal(
      adminProxyAuthorization({
        incoming: null,
        environment: "DEV",
        developmentToken: "   ",
      }),
      null,
    );
  });
});
