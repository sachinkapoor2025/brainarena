import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { adminProxyAuthorization, adminProxyAuthorizationFromRequest } from "./admin-proxy-auth.ts";

describe("admin proxy session authorization", () => {
  it("forwards only the server-side session cookie", () => {
    assert.equal(adminProxyAuthorization({ sessionToken: "cookie-token" }), "Bearer cookie-token");
    assert.equal(
      adminProxyAuthorization({ sessionToken: "  cookie-token  " }),
      "Bearer cookie-token",
    );
  });

  it("does not invent a token when the session cookie is missing", () => {
    assert.equal(adminProxyAuthorization({ sessionToken: null }), null);
    assert.equal(adminProxyAuthorization({}), null);
    assert.equal(adminProxyAuthorization({ sessionToken: "   " }), null);
  });

  it("ignores an incoming Authorization header", () => {
    const request = new Request("https://admin.example/api/content", {
      headers: {
        authorization: "Bearer caller-token",
        cookie: "ba_admin_access=session-token",
      },
    });
    assert.equal(adminProxyAuthorizationFromRequest(request), "Bearer session-token");
  });

  it("does not forward a caller-supplied bearer token without a session cookie", () => {
    const previous = process.env.BRAINARENA_ADMIN_ACCESS_TOKEN;
    process.env.BRAINARENA_ADMIN_ACCESS_TOKEN = "shared-dev-token";
    try {
      const request = new Request("https://admin.example/api/content", {
        headers: { authorization: "Bearer caller-token" },
      });
      assert.equal(adminProxyAuthorizationFromRequest(request), null);
    } finally {
      if (previous === undefined) {
        delete process.env.BRAINARENA_ADMIN_ACCESS_TOKEN;
      } else {
        process.env.BRAINARENA_ADMIN_ACCESS_TOKEN = previous;
      }
    }
  });
});
