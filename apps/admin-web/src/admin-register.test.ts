import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  confirmAdminRegistration,
  pendingAdministratorAccess,
  registerAdmin,
  validateAdminRegistration,
  validateAdminVerification,
} from "./admin-register.ts";
import { officialCompanyEmailRequired } from "./admin-email-domains.ts";
import { signInAdmin } from "./admin-auth.ts";

const password = "fixture-password";
const hostedOrigin = "https://admin.example";
const companyEmail = "author@mydgv.com";

describe("admin registration", () => {
  beforeEach(() => {
    process.env.BRAINARENA_ADMIN_PUBLIC_ORIGIN = hostedOrigin;
  });

  afterEach(() => {
    delete process.env.BRAINARENA_ADMIN_PUBLIC_ORIGIN;
  });

  it("validates the registration form before calling Cognito", () => {
    assert.equal(
      validateAdminRegistration({
        name: "N",
        email: companyEmail,
        password,
        confirmPassword: password,
      }),
      "Enter your name.",
    );
    assert.equal(
      validateAdminRegistration({
        name: "Nitin Bhatt",
        email: "not-an-email",
        password,
        confirmPassword: password,
      }),
      "Enter a work email.",
    );
    assert.equal(
      validateAdminRegistration({
        name: "Nitin Bhatt",
        email: companyEmail,
        password: "short",
        confirmPassword: "short",
      }),
      "Use a password of at least 8 characters.",
    );
    assert.equal(
      validateAdminRegistration({
        name: "Nitin Bhatt",
        email: companyEmail,
        password,
        confirmPassword: "another-password",
      }),
      "The passwords do not match.",
    );
    assert.equal(
      validateAdminRegistration({
        name: "Nitin Bhatt",
        email: companyEmail,
        password,
        confirmPassword: password,
      }),
      null,
    );
    assert.equal(
      validateAdminRegistration({
        name: "Nitin Bhatt",
        email: "author@occasionfun.co.uk",
        password,
        confirmPassword: password,
      }),
      null,
    );
    assert.equal(
      validateAdminRegistration({
        name: "Nitin Bhatt",
        email: "Author@OccasionFun.CO.UK",
        password,
        confirmPassword: password,
      }),
      null,
    );
    assert.equal(
      validateAdminRegistration({
        name: "Nitin Bhatt",
        email: "Author@MyDGV.COM",
        password,
        confirmPassword: password,
      }),
      null,
    );
    assert.equal(
      validateAdminRegistration({
        name: "Nitin Bhatt",
        email: "author@gmail.com",
        password,
        confirmPassword: password,
      }),
      officialCompanyEmailRequired,
    );
    assert.equal(
      validateAdminRegistration({
        name: "Nitin Bhatt",
        email: "author@yahoo.com",
        password,
        confirmPassword: password,
      }),
      officialCompanyEmailRequired,
    );
    assert.equal(
      validateAdminRegistration({
        name: "Nitin Bhatt",
        email: "author@occasionfun.co.uk.attacker.com",
        password,
        confirmPassword: password,
      }),
      officialCompanyEmailRequired,
    );
    assert.equal(
      validateAdminRegistration({
        name: "Nitin Bhatt",
        email: "author@mydgv.com.example.com",
        password,
        confirmPassword: password,
      }),
      officialCompanyEmailRequired,
    );
    assert.equal(
      validateAdminRegistration({
        name: "Nitin Bhatt",
        email: "author@mail.mydgv.com",
        password,
        confirmPassword: password,
      }),
      officialCompanyEmailRequired,
    );
    assert.equal(
      validateAdminVerification({ email: "author@example.com", code: "12" }),
      "Enter the verification code from the email.",
    );
  });

  it("accepts both approved domains and mixed-case addresses", async () => {
    for (const email of [
      "author@occasionfun.co.uk",
      "author@mydgv.com",
      "Author@OccasionFun.CO.UK",
      "Author@MyDGV.COM",
    ]) {
      const result = await registerAdmin({
        request: jsonRequest("https://admin.example/api/register", {
          name: "Nitin Bhatt",
          email,
          password,
          confirmPassword: password,
        }),
        body: {
          name: "Nitin Bhatt",
          email,
          password,
          confirmPassword: password,
        },
        fetchImpl: async () =>
          Response.json({ ok: true, data: { verificationRequired: true } }, { status: 200 }),
      });
      assert.deepEqual(result, { ok: true, data: { verificationRequired: true } });
    }
  });

  it("rejects unapproved domains without calling the registration API", async () => {
    for (const email of [
      "author@gmail.com",
      "author@yahoo.com",
      "author@occasionfun.co.uk.attacker.com",
      "author@mydgv.com.example.com",
      "author@mail.mydgv.com",
      "author@example.com",
    ]) {
      const result = await registerAdmin({
        request: jsonRequest("https://admin.example/api/register", {
          name: "Nitin Bhatt",
          email,
          password,
          confirmPassword: password,
        }),
        body: {
          name: "Nitin Bhatt",
          email,
          password,
          confirmPassword: password,
        },
        fetchImpl: async () => {
          throw new Error("unapproved domains must not reach the API");
        },
      });
      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.status, 400);
      assert.equal(result.message, officialCompanyEmailRequired);
    }
  });

  it("creates an account through the existing sign-up API and never assigns a group", async () => {
    const calls: { url: string; body: unknown }[] = [];
    const result = await registerAdmin({
      request: jsonRequest("https://admin.example/api/register", {
        name: "Nitin Bhatt",
        email: companyEmail,
        password,
        confirmPassword: password,
      }),
      body: {
        name: "Nitin Bhatt",
        email: companyEmail,
        password,
        confirmPassword: password,
      },
      fetchImpl: async (resource, init) => {
        calls.push({
          url: String(resource),
          body: JSON.parse(String(init?.body ?? "{}")) as unknown,
        });
        return Response.json({ ok: true, data: { verificationRequired: true } }, { status: 200 });
      },
    });
    assert.equal(result.ok, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url.endsWith("/auth/sign-up"), true);
    assert.deepEqual(calls[0]?.body, {
      name: "Nitin Bhatt",
      email: companyEmail,
      password,
    });
    assert.equal(JSON.stringify(calls[0]?.body).includes("super_admin"), false);
    assert.equal(JSON.stringify(calls[0]?.body).includes("groups"), false);
    assert.equal(JSON.stringify(result).includes(password), false);
  });

  it("treats a duplicate email as a verification request", async () => {
    const result = await registerAdmin({
      request: jsonRequest("https://admin.example/api/register", {
        name: "Nitin Bhatt",
        email: companyEmail,
        password,
        confirmPassword: password,
      }),
      body: {
        name: "Nitin Bhatt",
        email: companyEmail,
        password,
        confirmPassword: password,
      },
      fetchImpl: async () =>
        Response.json({ ok: true, data: { verificationRequired: true } }, { status: 200 }),
    });
    assert.deepEqual(result, { ok: true, data: { verificationRequired: true } });
  });

  it("returns a generic Cognito registration error", async () => {
    const result = await registerAdmin({
      request: jsonRequest("https://admin.example/api/register", {
        name: "Nitin Bhatt",
        email: companyEmail,
        password,
        confirmPassword: password,
      }),
      body: {
        name: "Nitin Bhatt",
        email: companyEmail,
        password,
        confirmPassword: password,
      },
      fetchImpl: async () =>
        Response.json(
          {
            ok: false,
            error: { code: "validation_error", message: "The account could not be created." },
          },
          { status: 400 },
        ),
    });
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.status, 400);
    assert.equal(result.message, "The account could not be created.");
    assert.equal(result.message.includes(password), false);
  });

  it("rejects a role or group on the registration request", async () => {
    const result = await registerAdmin({
      request: jsonRequest("https://admin.example/api/register", {
        name: "Nitin Bhatt",
        email: companyEmail,
        password,
        confirmPassword: password,
        role: "super_admin",
      }),
      body: {
        name: "Nitin Bhatt",
        email: companyEmail,
        password,
        confirmPassword: password,
        role: "super_admin",
      },
      fetchImpl: async () => {
        throw new Error("registration must not reach the API");
      },
    });
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.status, 400);
  });

  it("confirms the email verification code", async () => {
    const result = await confirmAdminRegistration({
      request: jsonRequest("https://admin.example/api/register/confirm", {
        email: companyEmail,
        code: "123456",
      }),
      body: { email: companyEmail, code: "123456" },
      fetchImpl: async (resource, init) => {
        assert.equal(String(resource).endsWith("/auth/confirm"), true);
        assert.deepEqual(JSON.parse(String(init?.body ?? "{}")), {
          email: companyEmail,
          code: "123456",
        });
        return Response.json({ ok: true, data: { confirmed: true } }, { status: 200 });
      },
    });
    assert.deepEqual(result, { ok: true, data: { confirmed: true } });
  });

  it("rejects an invalid verification code", async () => {
    const result = await confirmAdminRegistration({
      request: jsonRequest("https://admin.example/api/register/confirm", {
        email: companyEmail,
        code: "000000",
      }),
      body: { email: companyEmail, code: "000000" },
      fetchImpl: async () =>
        Response.json(
          { ok: false, error: { code: "validation_error", message: "The code is not valid." } },
          { status: 400 },
        ),
    });
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.message, "The code is not valid.");
  });

  it("keeps an unassigned user out of the admin session", async () => {
    const result = await signInAdmin({
      request: jsonRequest("https://admin.example/api/session", {
        email: "author@example.com",
        password,
      }),
      body: { email: "author@example.com", password },
      fetchImpl: async (resource) => {
        const url = String(resource);
        if (url.endsWith("/auth/sign-in")) {
          return Response.json(
            {
              ok: true,
              data: {
                accessToken: accessToken([]),
                expiresIn: 3600,
                tokenType: "Bearer",
              },
            },
            { status: 200 },
          );
        }
        return Response.json({ ok: false }, { status: 500 });
      },
    });
    assert.equal(result.ok, false);
    if (result.ok) {
      return;
    }
    assert.equal(result.status, 403);
    assert.equal(result.message, pendingAdministratorAccess);
  });

  it("still admits an assigned administrator", async () => {
    const token = accessToken(["reviewer"]);
    const result = await signInAdmin({
      request: jsonRequest("https://admin.example/api/session", {
        email: "reviewer@example.com",
        password,
      }),
      body: { email: "reviewer@example.com", password },
      fetchImpl: async (resource) => {
        const url = String(resource);
        if (url.endsWith("/auth/sign-in")) {
          return Response.json(
            {
              ok: true,
              data: { accessToken: token, expiresIn: 3600, tokenType: "Bearer" },
            },
            { status: 200 },
          );
        }
        if (url.endsWith("/admin/platform")) {
          return Response.json(
            { ok: true, data: { viewer: { role: "reviewer" } } },
            { status: 200 },
          );
        }
        return Response.json({ ok: false }, { status: 500 });
      },
    });
    assert.equal(result.ok, true);
    if (!result.ok) {
      return;
    }
    assert.equal(result.data.role, "reviewer");
  });
});

function jsonRequest(url: string, body: unknown): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", origin: hostedOrigin },
    body: JSON.stringify(body),
  });
}

function accessToken(groups: readonly string[]): string {
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({ exp: now + 3600, "cognito:groups": groups }),
  ).toString("base64url");
  return `header.${payload}.sig`;
}
