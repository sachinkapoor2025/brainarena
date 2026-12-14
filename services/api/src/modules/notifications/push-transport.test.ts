import assert from "node:assert/strict";
import {
  createDecipheriv,
  createECDH,
  createHmac,
  createVerify,
  generateKeyPairSync,
  randomBytes,
  type KeyObject,
} from "node:crypto";
import test from "node:test";
import { createApnsPushTransport } from "./apns-push.js";
import { configuredPushProviders } from "./create-push-providers.js";
import { EXPO_PUSH_URL, createExpoPushTransport } from "./expo-push.js";
import { createFcmPushTransport } from "./fcm-push.js";
import type { ProviderHttp, ProviderHttpRequest, ProviderHttpResponse } from "./provider-http.js";
import {
  readApnsPushConfig,
  readExpoPushConfig,
  readFcmPushConfig,
  readWebPushConfig,
} from "./push-provider-config.js";
import { PushProviderError } from "./push-providers.js";
import { createWebPushTransport } from "./web-push.js";

const expoToken = "ExponentPushToken[transport-device]";
const fcmToken = "fcm-device-token-value";
const apnsToken = "ab".repeat(32);
const title = "Security notice";
const messageBody = "Signed in from a new browser.";
const accessToken = "expo-access-token-value";

test("Expo accepts, rejects, and classifies provider responses", async () => {
  const calls: ProviderHttpRequest[] = [];
  const transport = createExpoPushTransport({
    accessToken,
    http: scripted(calls, [
      json(200, { data: { status: "ok", id: "ticket-1" } }),
      json(200, { data: { status: "error", details: { error: "DeviceNotRegistered" } } }),
      json(503, { errors: [{ code: "PUSH_TOO_MANY_EXPERIENCE_IDS" }] }),
      json(200, { data: { status: "error", details: { error: "InvalidCredentials" } } }),
      { status: 200, body: "not-json" },
    ]),
  });
  const lines = captureLogs();
  try {
    await transport.send(message(expoToken));
    await expectKind(transport, expoToken, "invalid_token");
    await expectKind(transport, expoToken, "transient");
    await expectKind(transport, expoToken, "permanent");
    await expectKind(transport, expoToken, "transient");
  } finally {
    lines.restore();
  }
  assert.equal(calls.length, 5);
  assert.equal(calls[0]?.url, EXPO_PUSH_URL);
  assert.equal(calls[0]?.headers.authorization, `Bearer ${accessToken}`);
  const body = JSON.parse(Buffer.from(calls[0]?.body ?? []).toString("utf8")) as {
    to: string;
    title: string;
    body: string;
  };
  assert.equal(body.to, expoToken);
  assert.equal(body.title, title);
  assert.equal(body.body, messageBody);
  assert.equal(lines.text.includes(accessToken), false);
  assert.equal(lines.text.includes(expoToken), false);
  assert.equal(lines.text.includes(messageBody), false);
});

test("FCM signs a service account, then posts the HTTP v1 message", async () => {
  const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const privateKey = keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const calls: ProviderHttpRequest[] = [];
  const transport = createFcmPushTransport({
    config: {
      projectId: "brainarena-app",
      clientEmail: "push@brainarena-app.iam.gserviceaccount.com",
      privateKey,
    },
    http: scripted(calls, [
      json(200, { access_token: "fcm-access-token", token_type: "Bearer" }),
      json(200, { name: "projects/brainarena-app/messages/1" }),
      json(200, { access_token: "fcm-access-token", token_type: "Bearer" }),
      json(404, {
        error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] },
      }),
      json(200, { access_token: "fcm-access-token", token_type: "Bearer" }),
      json(503, { error: { status: "UNAVAILABLE", details: [{ errorCode: "UNAVAILABLE" }] } }),
      json(200, { access_token: "fcm-access-token", token_type: "Bearer" }),
      json(403, {
        error: { status: "PERMISSION_DENIED", details: [{ errorCode: "SENDER_ID_MISMATCH" }] },
      }),
      json(200, {}),
    ]),
    nowSeconds: () => 1_780_000_000,
  });
  const lines = captureLogs();
  try {
    await transport.send(message(fcmToken));
    await expectKind(transport, fcmToken, "invalid_token");
    await expectKind(transport, fcmToken, "transient");
    await expectKind(transport, fcmToken, "permanent");
    await expectKind(transport, fcmToken, "transient");
  } finally {
    lines.restore();
  }
  const oauth = calls[0];
  assert.equal(oauth?.url, "https://oauth2.googleapis.com/token");
  const form = Buffer.from(oauth?.body ?? []).toString("utf8");
  const assertion = new URLSearchParams(form).get("assertion") ?? "";
  assert.equal(verifyRs256(assertion, keys.publicKey), true);
  const send = calls[1];
  assert.equal(send?.url, "https://fcm.googleapis.com/v1/projects/brainarena-app/messages:send");
  assert.equal(send?.headers.authorization, "Bearer fcm-access-token");
  const posted = JSON.parse(Buffer.from(send?.body ?? []).toString("utf8")) as {
    message: { token: string; notification: { title: string; body: string } };
  };
  assert.equal(posted.message.token, fcmToken);
  assert.equal(posted.message.notification.title, title);
  assert.equal(lines.text.includes(privateKey), false);
  assert.equal(lines.text.includes("fcm-access-token"), false);
  assert.equal(lines.text.includes(fcmToken), false);
  assert.equal(lines.text.includes(messageBody), false);
});

test("APNs signs an ES256 provider token and posts to the device path", async () => {
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const privateKey = keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const calls: ProviderHttpRequest[] = [];
  const transport = createApnsPushTransport({
    config: {
      keyId: "KEYID12345",
      teamId: "TEAMID1234",
      privateKey,
      bundleId: "com.brainarena.app",
      host: "https://api.push.apple.com",
    },
    http: scripted(calls, [
      { status: 200, body: "" },
      json(410, { reason: "Unregistered" }),
      json(503, { reason: "Shutdown" }),
      json(403, { reason: "InvalidProviderToken" }),
      { status: 400, body: "not-json" },
    ]),
    nowSeconds: () => 1_780_000_000,
  });
  const lines = captureLogs();
  try {
    await transport.send(message(apnsToken));
    await expectKind(transport, apnsToken, "invalid_token");
    await expectKind(transport, apnsToken, "transient");
    await expectKind(transport, apnsToken, "permanent");
    await expectKind(transport, apnsToken, "permanent");
  } finally {
    lines.restore();
  }
  const request = calls[0];
  assert.equal(request?.url, `https://api.push.apple.com/3/device/${apnsToken}`);
  assert.equal(request?.headers["apns-topic"], "com.brainarena.app");
  assert.equal(request?.headers["apns-push-type"], "alert");
  const jwt = (request?.headers.authorization ?? "").replace("bearer ", "");
  assert.equal(verifyEs256(jwt, keys.publicKey), true);
  const header = JSON.parse(Buffer.from(jwt.split(".")[0] ?? "", "base64url").toString("utf8")) as {
    alg: string;
    kid: string;
  };
  assert.equal(header.alg, "ES256");
  assert.equal(header.kid, "KEYID12345");
  const payload = JSON.parse(Buffer.from(request?.body ?? []).toString("utf8")) as {
    aps: { alert: { title: string; body: string } };
  };
  assert.equal(payload.aps.alert.title, title);
  assert.equal(lines.text.includes(privateKey), false);
  assert.equal(lines.text.includes(apnsToken), false);
  assert.equal(lines.text.includes(messageBody), false);
});

test("Web Push signs VAPID and encrypts the payload for the subscription", async () => {
  const application = rawP256();
  const receiver = createECDH("prime256v1");
  receiver.generateKeys();
  const auth = randomBytes(16);
  const subscription = JSON.stringify({
    endpoint: "https://push.example/device/1",
    keys: {
      p256dh: receiver.getPublicKey().toString("base64url"),
      auth: auth.toString("base64url"),
    },
  });
  const calls: ProviderHttpRequest[] = [];
  const transport = createWebPushTransport({
    config: {
      publicKey: application.publicKey.toString("base64url"),
      privateKey: application.privateKey,
      subject: "mailto:push@example.com",
    },
    http: scripted(calls, [
      { status: 201, body: "" },
      { status: 410, body: "" },
      { status: 503, body: "" },
      { status: 401, body: "" },
      { status: 400, body: "not-json" },
    ]),
    nowSeconds: () => 1_780_000_000,
  });
  const lines = captureLogs();
  try {
    await transport.send(message(subscription));
    await expectKind(transport, subscription, "invalid_token");
    await expectKind(transport, subscription, "transient");
    await expectKind(transport, subscription, "permanent");
    await expectKind(transport, subscription, "permanent");
  } finally {
    lines.restore();
  }
  const request = calls[0];
  assert.equal(request?.url, "https://push.example/device/1");
  assert.equal(request?.headers["content-encoding"], "aes128gcm");
  const authorization = request?.headers.authorization ?? "";
  assert.equal(authorization.startsWith("vapid t="), true);
  assert.equal(authorization.endsWith(`, k=${application.publicKey.toString("base64url")}`), true);
  const jwt = authorization.slice("vapid t=".length).split(",")[0] ?? "";
  assert.equal(verifyEs256(jwt, application.publicObject), true);
  const claims = JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8")) as {
    aud: string;
    sub: string;
  };
  assert.equal(claims.aud, "https://push.example");
  assert.equal(claims.sub, "mailto:push@example.com");
  const encrypted = Buffer.from(request?.body ?? []);
  assert.equal(encrypted.includes(Buffer.from(title)), false);
  assert.equal(encrypted.includes(Buffer.from(messageBody)), false);
  const decrypted = decryptWebPush(
    encrypted,
    receiver.getPrivateKey(),
    receiver.getPublicKey(),
    auth,
  );
  assert.deepEqual(JSON.parse(decrypted.toString("utf8")), { title, body: messageBody });
  assert.equal(lines.text.includes(application.privateKey.toString("base64url")), false);
  assert.equal(lines.text.includes(messageBody), false);
});

test("missing or partial provider settings do not construct a client", () => {
  let requests = 0;
  const http: ProviderHttp = {
    async request() {
      requests += 1;
      return { status: 500, body: "" };
    },
  };
  assert.equal(readExpoPushConfig({}), null);
  assert.equal(readFcmPushConfig({ BRAINARENA_PUSH_FCM_PROJECT_ID: "brainarena-app" }), null);
  assert.equal(readApnsPushConfig({ BRAINARENA_PUSH_APNS_KEY_ID: "KEYID12345" }), null);
  assert.equal(readWebPushConfig({ BRAINARENA_PUSH_WEB_PUBLIC_KEY: "AAAA" }), null);
  assert.equal(
    readApnsPushConfig({
      ...apnsEnv(pemFrom(generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey)),
      BRAINARENA_PUSH_APNS_ENVIRONMENT: "local",
    }),
    null,
  );
  const providers = configuredPushProviders(
    {
      BRAINARENA_PUSH_FCM_PROJECT_ID: "brainarena-app",
      BRAINARENA_PUSH_EXPO_ACCESS_TOKEN: "short",
    },
    http,
  );
  assert.deepEqual(providers, { expo: null, fcm: null, apns: null, webPush: null });
  assert.equal(requests, 0);
});

async function expectKind(
  transport: {
    send(message: { deliveryChannel: string; title: string; body: string }): Promise<void>;
  },
  deliveryChannel: string,
  kind: "transient" | "permanent" | "invalid_token",
): Promise<void> {
  try {
    await transport.send(message(deliveryChannel));
    assert.fail(kind);
  } catch (error) {
    assert.equal(error instanceof PushProviderError, true);
    if (error instanceof PushProviderError) {
      assert.equal(error.kind, kind);
    }
  }
}

function message(deliveryChannel: string): {
  readonly deliveryChannel: string;
  readonly title: string;
  readonly body: string;
} {
  return { deliveryChannel, title, body: messageBody };
}

function scripted(
  calls: ProviderHttpRequest[],
  responses: readonly ProviderHttpResponse[],
): ProviderHttp {
  const pending = [...responses];
  return {
    async request(input) {
      calls.push(input);
      const next = pending.shift();
      if (next === undefined) {
        throw new Error("missing scripted response");
      }
      return next;
    },
  };
}

function json(status: number, body: unknown): ProviderHttpResponse {
  return { status, body: JSON.stringify(body) };
}

function verifyRs256(jwt: string, publicKey: KeyObject): boolean {
  const [header, payload, signature] = jwt.split(".");
  if (header === undefined || payload === undefined || signature === undefined) {
    return false;
  }
  return createVerify("RSA-SHA256")
    .update(`${header}.${payload}`)
    .verify(publicKey, Buffer.from(signature, "base64url"));
}

function verifyEs256(jwt: string, publicKey: KeyObject): boolean {
  const [header, payload, signature] = jwt.split(".");
  if (header === undefined || payload === undefined || signature === undefined) {
    return false;
  }
  return createVerify("SHA256")
    .update(`${header}.${payload}`)
    .verify({ key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
}

function pemFrom(key: KeyObject): string {
  return key.export({ type: "pkcs8", format: "pem" }).toString();
}

function apnsEnv(privateKey: string): NodeJS.ProcessEnv {
  return {
    BRAINARENA_PUSH_APNS_KEY_ID: "KEYID12345",
    BRAINARENA_PUSH_APNS_TEAM_ID: "TEAMID1234",
    BRAINARENA_PUSH_APNS_PRIVATE_KEY: privateKey,
    BRAINARENA_PUSH_APNS_BUNDLE_ID: "com.brainarena.app",
  };
}

function rawP256(): {
  readonly privateKey: Buffer;
  readonly publicKey: Buffer;
  readonly publicObject: KeyObject;
} {
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const privateJwk = keys.privateKey.export({ format: "jwk" });
  const publicJwk = keys.publicKey.export({ format: "jwk" });
  return {
    privateKey: pad32(Buffer.from(privateJwk.d ?? "", "base64url")),
    publicKey: Buffer.concat([
      Buffer.from([4]),
      pad32(Buffer.from(publicJwk.x ?? "", "base64url")),
      pad32(Buffer.from(publicJwk.y ?? "", "base64url")),
    ]),
    publicObject: keys.publicKey,
  };
}

function pad32(value: Buffer): Buffer {
  if (value.length >= 32) {
    return value.subarray(value.length - 32);
  }
  return Buffer.concat([Buffer.alloc(32 - value.length), value]);
}

function decryptWebPush(body: Buffer, privateKey: Buffer, publicKey: Buffer, auth: Buffer): Buffer {
  const salt = body.subarray(0, 16);
  const idLength = body[20] ?? 0;
  const senderPublic = body.subarray(21, 21 + idLength);
  const ciphertext = body.subarray(21 + idLength);
  const receiver = createECDH("prime256v1");
  receiver.setPrivateKey(privateKey);
  const shared = receiver.computeSecret(senderPublic);
  const ikm = hkdf(
    auth,
    shared,
    Buffer.concat([Buffer.from("WebPush: info\0"), publicKey, senderPublic]),
    32,
  );
  const key = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);
  const tag = ciphertext.subarray(ciphertext.length - 16);
  const data = ciphertext.subarray(0, ciphertext.length - 16);
  const decipher = createDecipheriv("aes-128-gcm", key, nonce);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(data), decipher.final()]);
  assert.equal(plain[plain.length - 1], 2);
  return plain.subarray(0, plain.length - 1);
}

function hkdf(salt: Buffer, ikm: Buffer, info: Buffer, length: number): Buffer {
  const prk = createHmac("sha256", salt).update(ikm).digest();
  return createHmac("sha256", prk)
    .update(Buffer.concat([info, Buffer.from([1])]))
    .digest()
    .subarray(0, length);
}

function captureLogs(): { text: string; restore(): void } {
  const chunks: string[] = [];
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    chunks.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  return {
    get text() {
      return chunks.join("");
    },
    restore() {
      process.stdout.write = original;
    },
  };
}
