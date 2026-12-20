import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  jsonWithCookies,
  probeWorkspaceSession,
  readAdminSession,
  signInAdmin,
  signOutAdmin,
} from "./admin-auth.ts";
import { cookieSecure, requestSignalsHttps, serializeCookie } from "./admin-cookies.ts";
import { csrfRejected, mutationCsrfValid, originAllowed } from "./admin-csrf.ts";
import { readTrustedAdminOrigin } from "./admin-origin.ts";
import { forwardAdminRequest } from "./admin-proxy.ts";
import { sessionMaxAge } from "./admin-token.ts";

const password = "fixture-password";
const hostedOrigin = "https://admin.example";
const localOrigin = "http://127.0.0.1:3000";

describe("admin authentication", () => {
  beforeEach(() => {
    process.env.BRAINARENA_ADMIN_PUBLIC_ORIGIN = hostedOrigin;
  });

  afterEach(() => {
    delete process.env.BRAINARENA_ADMIN_PUBLIC_ORIGIN;
    delete process.env.BRAINARENA_ADMIN_ACCESS_TOKEN;
  });

  it("creates a secure session after a successful administrator sign-in", async () => {
    const token = accessToken({ groups: ["content_manager"], expiresIn: 3600 });
    const result = await signInAdmin({
      request: jsonRequest("https://admin.example/api/session", {
        email: "author@example.com",
        password,
      }),
      body: { email: "author@example.com", password },
      fetchImpl: mockApi({
        signIn: {
          status: 200,
          body: {
            ok: true,
            data: { accessToken: token, expiresIn: 3600, tokenType: "Bearer" },
          },
        },
        platform: {
          status: 200,
          body: { ok: true, data: { viewer: { role: "content_manager" } } },
        },
      }),
      nowSeconds: 1_700_000_000,
    });
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.data.signedIn, true);
    assert.equal(result.data.role, "content_manager");
    assert.equal(JSON.stringify(result.data).includes(token), false);
    const access = result.cookies.find((cookie) => cookie.name === "ba_admin_access");
    assert.ok(access);
    assert.equal(access.httpOnly, true);
    assert.equal(access.secure, true);
    assert.equal(access.sameSite, "Lax");
    assert.equal(access.path, "/");
    assert.equal(access.maxAge, 3600);
    const serialized = serializeCookie(access);
    assert.equal(serialized.includes("HttpOnly"), true);
    assert.equal(serialized.includes("Secure"), true);
    assert.equal(serialized.includes("SameSite=Lax"), true);
    assert.equal(serialized.includes("Path=/"), true);
    assert.equal(serialized.includes("Domain="), false);
  });

  it("sets Secure cookies for a hosted HTTPS origin even when the request looks like HTTP", async () => {
    const token = accessToken({ groups: ["reviewer"], expiresIn: 1800 });
    const result = await signInAdmin({
      request: jsonRequest(
        "http://internal.amplify/api/session",
        { email: "reviewer@example.com", password },
        hostedOrigin,
      ),
      body: { email: "reviewer@example.com", password },
      fetchImpl: successfulSignIn(token, "reviewer", 1800),
      nowSeconds: Math.floor(Date.now() / 1000),
    });
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(
      result.cookies.every((cookie) => cookie.secure),
      true,
    );
  });

  it("omits Secure on a loopback HTTP origin", async () => {
    process.env.BRAINARENA_ADMIN_PUBLIC_ORIGIN = localOrigin;
    const token = accessToken({ groups: ["content_manager"], expiresIn: 1200 });
    const result = await signInAdmin({
      request: jsonRequest(
        "http://127.0.0.1:3000/api/session",
        { email: "author@example.com", password },
        localOrigin,
      ),
      body: { email: "author@example.com", password },
      fetchImpl: successfulSignIn(token, "content_manager", 1200),
    });
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(
      result.cookies.every((cookie) => cookie.secure === false),
      true,
    );
  });

  it("treats missing and comma-separated forwarded proto headers as HTTPS signals", () => {
    const missing = new Request("http://internal.example/api/session");
    assert.equal(requestSignalsHttps(missing), false);
    const comma = new Request("http://internal.example/api/session", {
      headers: { "x-forwarded-proto": "https,http" },
    });
    assert.equal(requestSignalsHttps(comma), true);
    const trailing = new Request("http://internal.example/api/session", {
      headers: { "x-forwarded-proto": "http, https" },
    });
    assert.equal(requestSignalsHttps(trailing), true);
    process.env.BRAINARENA_ADMIN_PUBLIC_ORIGIN = hostedOrigin;
    assert.equal(cookieSecure(missing), true);
    process.env.BRAINARENA_ADMIN_PUBLIC_ORIGIN = localOrigin;
    assert.equal(cookieSecure(comma), false);
  });

  it("uses the shorter of expiresIn and remaining JWT lifetime", () => {
    assert.equal(
      sessionMaxAge({ expiresIn: 3600, exp: 1_700_000_100, nowSeconds: 1_700_000_000 }),
      100,
    );
    assert.equal(
      sessionMaxAge({ expiresIn: 60, exp: 1_700_003_600, nowSeconds: 1_700_000_000 }),
      60,
    );
    assert.equal(
      sessionMaxAge({ expiresIn: 3600, exp: 1_699_999_999, nowSeconds: 1_700_000_000 }),
      null,
    );
  });

  it("rejects invalid credentials without creating a session", async () => {
    const result = await signInAdmin({
      request: jsonRequest("https://admin.example/api/session", {
        email: "author@example.com",
        password,
      }),
      body: { email: "author@example.com", password },
      fetchImpl: mockApi({
        signIn: {
          status: 401,
          body: {
            ok: false,
            error: { code: "unauthenticated", message: "The email or password is not valid." },
          },
        },
      }),
    });
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.status, 401);
    assert.equal(result.message, "The email or password is not valid.");
  });

  it("rejects a signed-in user who has no admin group", async () => {
    const result = await signInAdmin({
      request: jsonRequest("https://admin.example/api/session", {
        email: "player@example.com",
        password,
      }),
      body: { email: "player@example.com", password },
      fetchImpl: mockApi({
        signIn: {
          status: 200,
          body: {
            ok: true,
            data: {
              accessToken: accessToken({ groups: [], expiresIn: 3600 }),
              expiresIn: 3600,
              tokenType: "Bearer",
            },
          },
        },
      }),
    });
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.status, 403);
    assert.equal(
      result.message,
      "Your account has been created and is awaiting administrator access. After an administrator assigns a role, sign in again.",
    );
  });

  it("rejects a signed-in user who has multiple admin groups", async () => {
    const result = await signInAdmin({
      request: jsonRequest("https://admin.example/api/session", {
        email: "lead@example.com",
        password,
      }),
      body: { email: "lead@example.com", password },
      fetchImpl: mockApi({
        signIn: {
          status: 200,
          body: {
            ok: true,
            data: {
              accessToken: accessToken({
                groups: ["content_manager", "super_admin"],
                expiresIn: 3600,
              }),
              expiresIn: 3600,
              tokenType: "Bearer",
            },
          },
        },
      }),
    });
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.status, 403);
    assert.equal(result.message, "This account is not an administrator.");
  });

  it("fails closed when the trusted public origin is not configured", async () => {
    delete process.env.BRAINARENA_ADMIN_PUBLIC_ORIGIN;
    assert.equal(readTrustedAdminOrigin(), null);
    const result = await signInAdmin({
      request: jsonRequest("https://admin.example/api/session", {
        email: "author@example.com",
        password,
      }),
      body: { email: "author@example.com", password },
      fetchImpl: mockApi({}),
    });
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.status, 503);
  });

  it("requires the CSRF cookie and header pair for login", () => {
    const missingPair = new Request("https://admin.example/api/session", {
      method: "POST",
      headers: { origin: hostedOrigin, cookie: "ba_admin_csrf=csrf-token" },
    });
    assert.equal(mutationCsrfValid(missingPair), false);
    const matched = new Request("https://admin.example/api/session", {
      method: "POST",
      headers: {
        origin: hostedOrigin,
        cookie: "ba_admin_csrf=csrf-token",
        "x-brainarena-csrf": "csrf-token",
      },
    });
    assert.equal(mutationCsrfValid(matched), true);
  });

  it("rejects missing, null, malformed, mismatched, and hostile Origins on login", async () => {
    const cases = [
      undefined,
      "",
      "null",
      "not-a-url",
      "https://evil.example",
      "https://admin.example.evil",
    ];
    for (const origin of cases) {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (origin !== undefined) {
        headers.origin = origin;
      }
      const request = new Request("https://admin.example/api/session", {
        method: "POST",
        headers,
        body: JSON.stringify({ email: "author@example.com", password }),
      });
      assert.equal(originAllowed(request), false);
      const result = await signInAdmin({
        request,
        body: { email: "author@example.com", password },
        fetchImpl: mockApi({}),
      });
      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.status, 403);
    }
    assert.equal(
      originAllowed(
        new Request("https://admin.example/api/session", {
          method: "POST",
          headers: { origin: hostedOrigin },
        }),
      ),
      true,
    );
  });

  it("treats a missing or expired session as signed out", async () => {
    const missing = await readAdminSession({
      request: new Request("https://admin.example/api/session"),
    });
    assert.equal(missing.signedIn, false);
    assert.equal(missing.expired, false);

    const expired = await readAdminSession({
      request: new Request("https://admin.example/api/session", {
        headers: {
          cookie: `ba_admin_access=${accessToken({
            groups: ["reviewer"],
            expiresIn: -10,
            nowSeconds: 1_700_000_000,
          })}`,
        },
      }),
      fetchImpl: mockApi({}),
    });
    assert.equal(expired.signedIn, false);
    assert.equal(expired.expired, true);
    assert.equal(
      expired.cookies.some((cookie) => cookie.name === "ba_admin_access" && cookie.maxAge === 0),
      true,
    );
  });

  it("clears the session when the authorizer returns 401 or 403", async () => {
    for (const status of [401, 403] as const) {
      const session = await readAdminSession({
        request: new Request("https://admin.example/api/session", {
          headers: {
            cookie: `ba_admin_access=${accessToken({ groups: ["reviewer"], expiresIn: 3600 })}`,
          },
        }),
        fetchImpl: mockApi({
          platform: {
            status,
            body: {
              ok: false,
              error: {
                code: status === 401 ? "unauthenticated" : "forbidden",
                message: "denied",
              },
            },
          },
        }),
      });
      assert.equal(session.signedIn, false);
      assert.equal(session.unavailable, false);
      assert.equal(
        session.cookies.some((cookie) => cookie.name === "ba_admin_access" && cookie.maxAge === 0),
        true,
      );
    }
  });

  it("returns the registered name and assigned role from the verified session", async () => {
    const session = await readAdminSession({
      request: new Request("https://admin.example/api/session", {
        headers: {
          cookie: `ba_admin_access=${accessToken({ groups: ["super_admin"], expiresIn: 3600 })}`,
        },
      }),
      fetchImpl: mockApi({
        platform: {
          status: 200,
          body: { ok: true, data: { viewer: { role: "super_admin" } } },
        },
        account: {
          status: 200,
          body: {
            ok: true,
            data: { name: "Nitin Bhatt", createdAt: "2026-12-20T08:15:00.000Z" },
          },
        },
      }),
    });
    assert.equal(session.signedIn, true);
    if (!session.signedIn) {
      return;
    }
    assert.equal(session.role, "super_admin");
    assert.equal(session.name, "Nitin Bhatt");
    assert.equal(session.createdAt, "2026-12-20T08:15:00.000Z");
  });

  it("keeps the platform role when account metadata fails or tries to supply a role", async () => {
    const session = await readAdminSession({
      request: new Request("https://admin.example/api/session", {
        headers: {
          cookie: `ba_admin_access=${accessToken({ groups: ["super_admin"], expiresIn: 3600 })}`,
        },
      }),
      fetchImpl: mockApi({
        platform: {
          status: 200,
          body: { ok: true, data: { viewer: { role: "super_admin" } } },
        },
        account: {
          status: 503,
          body: {
            ok: false,
            error: { code: "policy_unconfigured", message: "Internal Cognito failure" },
            data: { role: "content_manager", name: "Invented Name" },
          },
        },
      }),
    });
    assert.equal(session.signedIn, true);
    if (!session.signedIn) {
      return;
    }
    assert.equal(session.role, "super_admin");
    assert.equal(session.name, null);
    assert.equal(session.createdAt, null);
    assert.equal(
      session.cookies.some((cookie) => cookie.name === "ba_admin_access" && cookie.maxAge === 0),
      false,
    );
  });

  it("keeps a signed-in session when account metadata is missing", async () => {
    const session = await readAdminSession({
      request: new Request("https://admin.example/api/session", {
        headers: {
          cookie: `ba_admin_access=${accessToken({ groups: ["reviewer"], expiresIn: 3600 })}`,
        },
      }),
      fetchImpl: mockApi({
        platform: {
          status: 200,
          body: { ok: true, data: { viewer: { role: "reviewer" } } },
        },
        account: {
          status: 200,
          body: { ok: true, data: { name: null, createdAt: null } },
        },
      }),
    });
    assert.equal(session.signedIn, true);
    if (!session.signedIn) {
      return;
    }
    assert.equal(session.role, "reviewer");
    assert.equal(session.name, null);
    assert.equal(session.createdAt, null);
  });

  it("keeps a valid session cookie when /admin/platform returns 503", async () => {
    const session = await readAdminSession({
      request: new Request("https://admin.example/api/session", {
        headers: {
          cookie: `ba_admin_access=${accessToken({ groups: ["reviewer"], expiresIn: 3600 })}; ba_admin_csrf=csrf-token`,
        },
      }),
      fetchImpl: mockApi({
        platform: {
          status: 503,
          body: { ok: false, error: { code: "policy_unconfigured", message: "unavailable" } },
        },
      }),
    });
    assert.equal(session.signedIn, false);
    assert.equal(session.unavailable, true);
    assert.equal(
      session.cookies.some((cookie) => cookie.name === "ba_admin_access" && cookie.maxAge === 0),
      false,
    );
  });

  it("does not treat a fabricated cookie as an authorized workspace session", async () => {
    assert.equal(
      await probeWorkspaceSession("fabricated-cookie", async () =>
        Response.json(
          {
            ok: false,
            error: { code: "unauthenticated", message: "A verified access token is required." },
          },
          { status: 401 },
        ),
      ),
      "unauthorized",
    );
  });

  it("clears the session cookies on logout with matching security attributes", async () => {
    const result = await signOutAdmin({
      request: new Request("https://admin.example/api/session/logout", {
        method: "POST",
        headers: { cookie: "ba_admin_access=session-token; ba_admin_csrf=csrf-token" },
      }),
      fetchImpl: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    });
    assert.equal(result.upstreamRevoked, true);
    assert.deepEqual(
      result.cookies.map((cookie) => ({
        name: cookie.name,
        maxAge: cookie.maxAge,
        httpOnly: cookie.httpOnly,
        secure: cookie.secure,
        sameSite: cookie.sameSite,
        path: cookie.path,
      })),
      [
        {
          name: "ba_admin_access",
          maxAge: 0,
          httpOnly: true,
          secure: true,
          sameSite: "Lax",
          path: "/",
        },
        {
          name: "ba_admin_csrf",
          maxAge: 0,
          httpOnly: false,
          secure: true,
          sameSite: "Lax",
          path: "/",
        },
      ],
    );
    for (const cookie of result.cookies) {
      const serialized = serializeCookie(cookie);
      assert.equal(serialized.includes("Path=/"), true);
      assert.equal(serialized.includes("SameSite=Lax"), true);
      assert.equal(serialized.includes("Secure"), true);
      assert.equal(serialized.includes("Max-Age=0"), true);
    }
    assert.equal(serializeCookie(result.cookies[0]!).includes("HttpOnly"), true);
    assert.equal(serializeCookie(result.cookies[1]!).includes("HttpOnly"), false);
  });

  it("clears local cookies and reports an upstream sign-out failure honestly", async () => {
    const result = await signOutAdmin({
      request: new Request("https://admin.example/api/session/logout", {
        method: "POST",
        headers: { cookie: "ba_admin_access=session-token; ba_admin_csrf=csrf-token" },
      }),
      fetchImpl: async () => {
        throw new Error("upstream unavailable");
      },
    });
    assert.equal(result.hadSession, true);
    assert.equal(result.upstreamRevoked, false);
    assert.equal(
      result.cookies.every((cookie) => cookie.maxAge === 0),
      true,
    );
  });
});

describe("admin session routes and proxies", () => {
  beforeEach(() => {
    process.env.BRAINARENA_ADMIN_PUBLIC_ORIGIN = hostedOrigin;
  });

  afterEach(() => {
    delete process.env.BRAINARENA_ADMIN_PUBLIC_ORIGIN;
    delete process.env.BRAINARENA_ADMIN_ACCESS_TOKEN;
  });

  it("returns a safe login result and never includes the access token", async () => {
    const token = accessToken({ groups: ["super_admin"], expiresIn: 1800 });
    const signed = await signInAdmin({
      request: jsonRequest("https://admin.example/api/session", {
        email: "publisher@example.com",
        password,
      }),
      body: { email: "publisher@example.com", password },
      fetchImpl: successfulSignIn(token, "super_admin", 1800),
    });
    assert.equal(signed.ok, true);
    if (!signed.ok) {
      return;
    }
    const response = jsonWithCookies({ ok: true, data: signed.data }, 200, signed.cookies);
    const body = (await response.json()) as { ok: boolean; data?: { signedIn?: boolean } };
    const cookies = response.headers.getSetCookie();
    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.data?.signedIn, true);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(JSON.stringify(body).includes(token), false);
    assert.equal(
      cookies.some(
        (cookie) => cookie.startsWith("ba_admin_access=") && cookie.includes("HttpOnly"),
      ),
      true,
    );
  });

  it("forwards the session cookie through the content proxy", async () => {
    const original = globalThis.fetch;
    let authorization: string | null = null;
    let forwardedCookie: string | null = null;
    globalThis.fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      authorization = headers.get("authorization");
      forwardedCookie = headers.get("cookie");
      assert.equal(String(input), "http://127.0.0.1:4000/admin/content");
      return new Response(JSON.stringify({ ok: true, data: { items: [] } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    try {
      const response = await forwardAdminRequest({
        request: new Request("https://admin.example/api/content", {
          headers: {
            cookie: "ba_admin_access=session-token",
            authorization: "Bearer caller-token",
          },
        }),
        method: "GET",
        targetPath: "/admin/content",
        unavailable: "The content service is unavailable.",
      });
      assert.equal(response.status, 200);
      assert.equal(authorization, "Bearer session-token");
      assert.equal(forwardedCookie, null);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("does not use the old shared development token when no session cookie is present", async () => {
    process.env.BRAINARENA_ADMIN_ACCESS_TOKEN = "shared-dev-token";
    const original = globalThis.fetch;
    let authorization: string | null = "unset";
    globalThis.fetch = async (_input, init) => {
      authorization = new Headers(init?.headers).get("authorization");
      return new Response(JSON.stringify({ ok: false }), { status: 401 });
    };
    try {
      const response = await forwardAdminRequest({
        request: new Request("https://admin.example/api/content"),
        method: "GET",
        targetPath: "/admin/content",
        unavailable: "The content service is unavailable.",
      });
      assert.equal(response.status, 401);
      assert.equal(authorization, null);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("rejects a cookie-authenticated mutation without a matching CSRF token", async () => {
    const request = new Request("https://admin.example/api/content", {
      method: "POST",
      headers: {
        cookie: "ba_admin_access=session-token; ba_admin_csrf=csrf-token",
        origin: hostedOrigin,
      },
    });
    assert.equal(csrfRejected(request), true);
    const response = await forwardAdminRequest({
      request,
      method: "POST",
      targetPath: "/admin/content",
      unavailable: "The content service is unavailable.",
    });
    assert.equal(response.status, 403);
  });

  it("rejects mutating proxy requests with missing, null, malformed, or hostile Origins", async () => {
    for (const origin of [undefined, "null", "%%%", "https://evil.example"]) {
      const headers: Record<string, string> = {
        cookie: "ba_admin_access=session-token; ba_admin_csrf=csrf-token",
        "x-brainarena-csrf": "csrf-token",
      };
      if (origin !== undefined) {
        headers.origin = origin;
      }
      const request = new Request("https://admin.example/api/content", {
        method: "POST",
        headers,
      });
      assert.equal(csrfRejected(request), true);
      const response = await forwardAdminRequest({
        request,
        method: "POST",
        targetPath: "/admin/content",
        unavailable: "The content service is unavailable.",
      });
      assert.equal(response.status, 403);
    }
  });

  it("requires the CSRF pair for a mutating proxy request even without a session cookie", async () => {
    const request = new Request("https://admin.example/api/content", {
      method: "POST",
      headers: { origin: hostedOrigin },
    });
    assert.equal(mutationCsrfValid(request), false);
    const response = await forwardAdminRequest({
      request,
      method: "POST",
      targetPath: "/admin/content",
      unavailable: "The content service is unavailable.",
    });
    assert.equal(response.status, 403);
  });

  it("returns the authorizer status for a fabricated session cookie", async () => {
    const original = globalThis.fetch;
    globalThis.fetch = async (_input, init) => {
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer fabricated-cookie");
      return new Response(
        JSON.stringify({
          ok: false,
          error: { code: "unauthenticated", message: "A verified access token is required." },
        }),
        { status: 401, headers: { "content-type": "application/json" } },
      );
    };
    try {
      const response = await forwardAdminRequest({
        request: new Request("https://admin.example/api/content", {
          headers: { cookie: "ba_admin_access=fabricated-cookie" },
        }),
        method: "GET",
        targetPath: "/admin/content",
        unavailable: "The content service is unavailable.",
      });
      assert.equal(response.status, 401);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("clears cookies through logout", async () => {
    const signedOut = await signOutAdmin({
      request: new Request("https://admin.example/api/session/logout", {
        method: "POST",
        headers: {
          cookie: "ba_admin_access=session-token; ba_admin_csrf=csrf-token",
          "x-brainarena-csrf": "csrf-token",
          origin: hostedOrigin,
        },
      }),
      fetchImpl: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    });
    const response = jsonWithCookies(
      { ok: true, data: { signedIn: false } },
      200,
      signedOut.cookies,
    );
    const cookies = response.headers.getSetCookie();
    assert.equal(response.status, 200);
    assert.equal(
      cookies.some(
        (cookie) => cookie.startsWith("ba_admin_access=") && cookie.includes("Max-Age=0"),
      ),
      true,
    );
  });
});

function jsonRequest(url: string, body: unknown, origin = new URL(url).origin): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify(body),
  });
}

function accessToken(input: {
  readonly groups: readonly string[];
  readonly expiresIn: number;
  readonly nowSeconds?: number;
}): string {
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({ exp: now + input.expiresIn, "cognito:groups": input.groups }),
  ).toString("base64url");
  return `header.${payload}.sig`;
}

function successfulSignIn(token: string, role: string, expiresIn: number): typeof fetch {
  return mockApi({
    signIn: {
      status: 200,
      body: { ok: true, data: { accessToken: token, expiresIn, tokenType: "Bearer" } },
    },
    platform: {
      status: 200,
      body: { ok: true, data: { viewer: { role } } },
    },
  });
}

function mockApi(input: {
  readonly signIn?: { readonly status: number; readonly body: unknown };
  readonly platform?: { readonly status: number; readonly body: unknown };
  readonly account?: { readonly status: number; readonly body: unknown };
}): typeof fetch {
  return async (resource) => {
    const url = String(resource);
    if (url.endsWith("/auth/sign-in") && input.signIn !== undefined) {
      return Response.json(input.signIn.body, { status: input.signIn.status });
    }
    if (url.endsWith("/admin/platform") && input.platform !== undefined) {
      return Response.json(input.platform.body, { status: input.platform.status });
    }
    if (url.endsWith("/auth/account") && input.account !== undefined) {
      return Response.json(input.account.body, { status: input.account.status });
    }
    if (url.endsWith("/auth/account")) {
      return Response.json({ ok: true, data: { name: null, createdAt: null } }, { status: 200 });
    }
    return Response.json({ ok: false }, { status: 500 });
  };
}
