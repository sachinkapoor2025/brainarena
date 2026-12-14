import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { healthPayload } from "./handlers/health.js";
import { startServer } from "./server.js";

test("health payload reports the service and the registered product routes", () => {
  const payload = healthPayload();
  assert.equal(payload.ok, true);
  assert.equal(payload.data.productRoutesEnabled, true);
  assert.equal(payload.data.phase, "foundation");
});

test("health stays available and unimplemented routes stay closed", async () => {
  const server = startServer(0);
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");

  try {
    const health = await fetch(`http://127.0.0.1:${address.port}/health`);
    assert.equal(health.status, 200);
    const healthBody: unknown = await health.json();
    assert.equal(
      typeof healthBody === "object" &&
        healthBody !== null &&
        "ok" in healthBody &&
        healthBody.ok === true,
      true,
    );

    const missing = await fetch(`http://127.0.0.1:${address.port}/players`);
    const guest = await fetch(`http://127.0.0.1:${address.port}/guest-sessions`, {
      method: "POST",
    });
    assert.equal(missing.status, 404);
    const missingBody: unknown = await missing.json();
    assert.deepEqual(missingBody, {
      ok: false,
      error: {
        code: "not_found",
        message: "This route is not implemented.",
      },
    });
    assert.equal(guest.status, 400);
    const guestBody = (await guest.json()) as { error: { code: string } };
    assert.equal(guestBody.error.code, "validation_error");
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error !== undefined) {
          reject(error);
          return;
        }
        resolve();
      });
    });
  }
});
