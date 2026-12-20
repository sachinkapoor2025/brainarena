import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createMemoryAdapters } from "./adapters/memory.js";
import { createApplication } from "./app.js";
import { createCognitoAccessTokenVerifier } from "./auth/access-token-verifier.js";
import { createMemoryPlayerDirectory, type PlayerDirectory } from "./auth/player-directory.js";
import { createTokenFixture } from "./auth/token-fixture.js";
import { startServer } from "./server.js";

const config = {
  region: "us-east-1",
  userPoolId: "us-east-1_examplepool",
  appClientId: "exampleappclientid",
};
const password = "horse-battery-staple";
const issuedAt = Math.floor(Date.parse("2026-06-01T00:00:00.000Z") / 1000);

test("account lookup uses only the verified caller and ignores a requested account", async () => {
  const lookups: string[] = [];
  const harness = await listen((directory) => ({
    ...directory,
    async readAccount(input) {
      lookups.push(input.username);
      return directory.readAccount(input);
    },
  }));
  try {
    const missing = await fetch(`${harness.base}/auth/account?username=other@example.com`);
    assert.equal(missing.status, 401);
    const created = await post(harness, "/auth/sign-up", {
      email: "nitin@example.com",
      password,
      name: "Nitin Bhatt",
    });
    assert.equal(created.status, 200);
    const code = harness.directory.testing.confirmationCode("nitin@example.com");
    assert.equal(typeof code, "string");
    const confirmed = await post(harness, "/auth/confirm", {
      email: "nitin@example.com",
      code,
    });
    assert.equal(confirmed.status, 200);
    const signed = await post(harness, "/auth/sign-in", {
      email: "nitin@example.com",
      password,
    });
    assert.equal(signed.status, 200);
    const signedBody = (await signed.json()) as { data: { accessToken: string } };
    const player = await fetch(
      `${harness.base}/auth/account?username=other@example.com&sub=subject-attacker`,
      { headers: { authorization: `Bearer ${signedBody.data.accessToken}` } },
    );
    assert.equal(player.status, 403);
    const account = await fetch(`${harness.base}/auth/account?username=other@example.com`, {
      headers: { authorization: `Bearer ${harness.adminToken("nitin@example.com")}` },
    });
    assert.equal(account.status, 200);
    const body = (await account.json()) as {
      ok: boolean;
      data: { name: string | null; createdAt: string | null; role?: string; email?: string };
    };
    assert.equal(body.ok, true);
    assert.equal(body.data.name, "Nitin Bhatt");
    assert.equal(typeof body.data.createdAt, "string");
    assert.equal(body.data.role, undefined);
    assert.equal(body.data.email, undefined);
    assert.deepEqual(lookups, ["nitin@example.com"]);
    assert.equal(JSON.stringify(body).includes(password), false);
    assert.equal(JSON.stringify(body).includes("other@example.com"), false);
    assert.equal(JSON.stringify(body).includes("nitin@example.com"), false);
  } finally {
    harness.server.close();
    await once(harness.server, "close");
  }
});

test("an authorized profile failure returns empty metadata and keeps authorization unchanged", async () => {
  const harness = await listen((directory) => ({
    ...directory,
    readAccount() {
      return Promise.reject(new Error("AdminGetUser secret detail"));
    },
  }));
  try {
    const account = await fetch(`${harness.base}/auth/account?username=other@example.com`, {
      headers: { authorization: `Bearer ${harness.adminToken("missing@example.com")}` },
    });
    assert.equal(account.status, 200);
    const body = (await account.json()) as {
      ok: boolean;
      data: { name: string | null; createdAt: string | null };
    };
    assert.deepEqual(body, { ok: true, data: { name: null, createdAt: null } });
    assert.equal(JSON.stringify(body).includes("secret"), false);
    const unnamed = await fetch(`${harness.base}/auth/account`, {
      headers: { authorization: `Bearer ${harness.adminToken(null)}` },
    });
    assert.equal(unnamed.status, 200);
    assert.deepEqual(await unnamed.json(), { ok: true, data: { name: null, createdAt: null } });
  } finally {
    harness.server.close();
    await once(harness.server, "close");
  }
});

async function listen(
  wrap: (directory: ReturnType<typeof createMemoryPlayerDirectory>) => PlayerDirectory,
) {
  const adapters = createMemoryAdapters();
  const clock = { nowIso: () => "2026-06-01T00:00:00.000Z" };
  const fixture = createTokenFixture(config);
  const memory = createMemoryPlayerDirectory({
    issue(input) {
      return {
        accessToken: fixture.sign(
          fixture.accessClaims({
            sub: input.subject,
            username: "nitin@example.com",
            email_verified: input.emailVerified,
            iat: issuedAt,
            exp: issuedAt + 3600,
          }),
        ),
        expiresIn: 3600,
      };
    },
  });
  const verifier = createCognitoAccessTokenVerifier({ config, jwks: fixture.jwks, clock });
  const server = startServer(
    0,
    "127.0.0.1",
    createApplication({ adapters, clock, verifier, playerDirectory: wrap(memory) }),
  );
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  return {
    directory: memory,
    server,
    base: `http://127.0.0.1:${address.port}`,
    adminToken(username: string | null) {
      return fixture.sign(
        fixture.accessClaims({
          sub: "subject-admin",
          ...(username === null ? {} : { username }),
          email_verified: true,
          iat: issuedAt,
          exp: issuedAt + 3600,
          "cognito:groups": ["super_admin"],
        }),
      );
    },
  };
}

function post(harness: { base: string }, path: string, body: unknown): Promise<Response> {
  return fetch(`${harness.base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
