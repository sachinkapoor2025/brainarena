import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createApplication } from "../app.js";
import { startServer } from "../server.js";

test("loopback pages can call the local API and other origins cannot", async () => {
  const server = startServer(
    0,
    "127.0.0.1",
    createApplication({
      clock: { nowIso: () => "2026-06-01T00:00:00.000Z" },
      playerDirectory: null,
    }),
  );
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  try {
    const allowed = await fetch(`${base}/auth/sign-in`, {
      method: "OPTIONS",
      headers: { origin: "http://127.0.0.1:8081" },
    });
    assert.equal(allowed.status, 204);
    assert.equal(allowed.headers.get("access-control-allow-origin"), "http://127.0.0.1:8081");
    const localhost = await fetch(`${base}/health`, {
      headers: { origin: "http://localhost:8081" },
    });
    assert.equal(localhost.status, 200);
    assert.equal(localhost.headers.get("access-control-allow-origin"), "http://localhost:8081");
    const foreign = await fetch(`${base}/health`, {
      method: "OPTIONS",
      headers: { origin: "https://example.com" },
    });
    assert.equal(foreign.status, 204);
    assert.equal(foreign.headers.get("access-control-allow-origin"), null);
    const player = await fetch(`${base}/health`, {
      headers: { origin: "https://dev.d1ol3nxdq7kgy.amplifyapp.com" },
    });
    assert.equal(player.status, 200);
    assert.equal(
      player.headers.get("access-control-allow-origin"),
      "https://dev.d1ol3nxdq7kgy.amplifyapp.com",
    );
    const admin = await fetch(`${base}/health`, {
      method: "OPTIONS",
      headers: { origin: "https://dev.d3484357ufz8ii.amplifyapp.com" },
    });
    assert.equal(admin.status, 204);
    assert.equal(admin.headers.get("access-control-allow-origin"), null);
    const wildcard = await fetch(`${base}/health`, {
      method: "OPTIONS",
      headers: { origin: "https://dev.d1ol3nxdq7kgy.amplifyapp.com.evil.example" },
    });
    assert.equal(wildcard.headers.get("access-control-allow-origin"), null);
  } finally {
    await close(server);
  }
});

function close(server: { close: (callback: (error?: Error) => void) => void }): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error !== undefined) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}
