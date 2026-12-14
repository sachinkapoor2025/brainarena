import {
  createCipheriv,
  createECDH,
  createHmac,
  createPrivateKey,
  createSign,
  randomBytes,
  type CipherGCM,
  type KeyObject,
} from "node:crypto";
import type { WebPushConfig } from "./push-provider-config.js";
import { callProvider, type ProviderHttp } from "./provider-http.js";
import { PushProviderError, type PushTransport } from "./push-providers.js";

const recordSize = 4096;

/**
 * Web Push, RFC 8030, with RFC 8292 VAPID and RFC 8291 aes128gcm encryption.
 * The subscription JSON stored as the delivery channel supplies the endpoint
 * and the receiver keys. The private key never leaves this process.
 */
export function createWebPushTransport(input: {
  readonly config: WebPushConfig;
  readonly http: ProviderHttp;
  readonly nowSeconds?: () => number;
}): PushTransport {
  const privateKey = importPrivateKey(input.config.privateKey);
  return {
    async send(message) {
      const subscription = readSubscription(message.deliveryChannel);
      if (subscription === null) {
        throw new PushProviderError("invalid_token");
      }
      const payload = Buffer.from(JSON.stringify({ title: message.title, body: message.body }));
      const encrypted = encryptPayload(payload, subscription.publicKey, subscription.auth);
      const token = signVapid(input, subscription.origin, privateKey);
      const response = await callProvider(input.http, {
        url: subscription.endpoint,
        method: "POST",
        headers: {
          authorization: `vapid t=${token}, k=${input.config.publicKey}`,
          "content-encoding": "aes128gcm",
          "content-type": "application/octet-stream",
          ttl: "86400",
        },
        body: encrypted,
      });
      const failure = webPushFailure(response.status);
      if (failure !== null) {
        throw new PushProviderError(failure);
      }
    },
  };
}

function signVapid(
  input: { readonly config: WebPushConfig; readonly nowSeconds?: () => number },
  origin: string,
  privateKey: KeyObject,
): string {
  const issued = (input.nowSeconds ?? unixSeconds)();
  const header = base64Url(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claims = base64Url(
    JSON.stringify({ aud: origin, exp: issued + 12 * 60 * 60, sub: input.config.subject }),
  );
  const signature = createSign("SHA256")
    .update(`${header}.${claims}`)
    .sign({ key: privateKey, dsaEncoding: "ieee-p1363" })
    .toString("base64url");
  return `${header}.${claims}.${signature}`;
}

function encryptPayload(payload: Buffer, receiverPublic: Buffer, auth: Buffer): Buffer {
  const sender = createECDH("prime256v1");
  sender.generateKeys();
  const senderPublic = sender.getPublicKey();
  const shared = sender.computeSecret(receiverPublic);
  const ikm = hkdf(
    auth,
    shared,
    Buffer.concat([Buffer.from("WebPush: info\0"), receiverPublic, senderPublic]),
    32,
  );
  const salt = randomBytes(16);
  const key = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);
  const cipher: CipherGCM = createCipheriv("aes-128-gcm", key, nonce);
  const plaintext = Buffer.concat([payload, Buffer.from([2])]);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  return Buffer.concat([
    salt,
    uint32(recordSize),
    Buffer.from([senderPublic.length]),
    senderPublic,
    ciphertext,
  ]);
}

function hkdf(salt: Buffer, ikm: Buffer, info: Buffer, length: number): Buffer {
  const prk = createHmac("sha256", salt).update(ikm).digest();
  return createHmac("sha256", prk)
    .update(Buffer.concat([info, Buffer.from([1])]))
    .digest()
    .subarray(0, length);
}

function readSubscription(value: string): {
  readonly endpoint: string;
  readonly origin: string;
  readonly publicKey: Buffer;
  readonly auth: Buffer;
} | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    return null;
  }
  const recordValue = asRecord(parsed);
  const endpoint = recordValue?.endpoint;
  const keys = asRecord(recordValue?.keys);
  if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) {
    return null;
  }
  let origin: string;
  try {
    origin = new URL(endpoint).origin;
  } catch {
    return null;
  }
  const publicKey = decode(typeof keys?.p256dh === "string" ? keys.p256dh : "");
  const auth = decode(typeof keys?.auth === "string" ? keys.auth : "");
  if (
    publicKey === null ||
    publicKey.length !== 65 ||
    publicKey[0] !== 4 ||
    auth === null ||
    auth.length !== 16
  ) {
    return null;
  }
  return { endpoint, origin, publicKey, auth };
}

function importPrivateKey(raw: Uint8Array): KeyObject {
  const curve = createECDH("prime256v1");
  curve.setPrivateKey(Buffer.from(raw));
  const publicKey = curve.getPublicKey();
  return createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d: Buffer.from(raw).toString("base64url"),
      x: publicKey.subarray(1, 33).toString("base64url"),
      y: publicKey.subarray(33).toString("base64url"),
    },
    format: "jwk",
  });
}

function webPushFailure(status: number): "transient" | "permanent" | "invalid_token" | null {
  if (status === 200 || status === 201 || status === 202 || status === 204) {
    return null;
  }
  if (status === 404 || status === 410) {
    return "invalid_token";
  }
  if (status === 429 || status >= 500 || status === 0) {
    return "transient";
  }
  if (status >= 400) {
    return "permanent";
  }
  return "transient";
}

function decode(value: string): Buffer | null {
  if (value.length === 0) {
    return null;
  }
  try {
    const bytes = Buffer.from(value, "base64url");
    return bytes.length === 0 ? null : bytes;
  } catch {
    return null;
  }
}

function uint32(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
}

function base64Url(value: string): string {
  return Buffer.from(value).toString("base64url");
}

function unixSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Readonly<Record<string, unknown>>;
}
