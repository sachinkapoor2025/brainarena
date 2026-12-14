import { createPrivateKey, createSign } from "node:crypto";
import type { ApnsPushConfig } from "./push-provider-config.js";
import { callProvider, type ProviderHttp } from "./provider-http.js";
import { PushProviderError, type PushTransport } from "./push-providers.js";

const deviceTokenPattern = /^[A-Fa-f0-9]{32,200}$/;

/**
 * APNs HTTP/2 provider API. The JWT is signed with the p8 key. The caller
 * supplies HTTP, which production implements with `node:http2`.
 * https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns
 */
export function createApnsPushTransport(input: {
  readonly config: ApnsPushConfig;
  readonly http: ProviderHttp;
  readonly nowSeconds?: () => number;
}): PushTransport {
  createPrivateKey(input.config.privateKey);
  return {
    async send(message) {
      if (!deviceTokenPattern.test(message.deliveryChannel)) {
        throw new PushProviderError("invalid_token");
      }
      const token = signProviderJwt(input.config, input.nowSeconds ?? unixSeconds);
      const response = await callProvider(input.http, {
        url: `${input.config.host}/3/device/${message.deliveryChannel}`,
        method: "POST",
        headers: {
          authorization: `bearer ${token}`,
          "apns-topic": input.config.bundleId,
          "apns-push-type": "alert",
          "content-type": "application/json",
        },
        body: Buffer.from(
          JSON.stringify({
            aps: { alert: { title: message.title, body: message.body } },
          }),
        ),
      });
      const failure = apnsFailure(response.status, response.body);
      if (failure !== null) {
        throw new PushProviderError(failure);
      }
    },
  };
}

function signProviderJwt(config: ApnsPushConfig, nowSeconds: () => number): string {
  const header = base64Url(JSON.stringify({ alg: "ES256", kid: config.keyId }));
  const claims = base64Url(JSON.stringify({ iss: config.teamId, iat: nowSeconds() }));
  const signature = createSign("SHA256")
    .update(`${header}.${claims}`)
    .sign({ key: config.privateKey, dsaEncoding: "ieee-p1363" })
    .toString("base64url");
  return `${header}.${claims}.${signature}`;
}

function apnsFailure(
  status: number,
  body: string,
): "transient" | "permanent" | "invalid_token" | null {
  if (status >= 200 && status < 300) {
    return null;
  }
  const reason = apnsReason(body);
  if (reason === "Unregistered" || reason === "BadDeviceToken" || status === 410) {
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

function apnsReason(body: string): string {
  const reason = record(readJson(body))?.reason;
  return typeof reason === "string" ? reason : "";
}

function unixSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function base64Url(value: string): string {
  return Buffer.from(value).toString("base64url");
}

function readJson(body: string): unknown {
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return null;
  }
}

function record(value: unknown): Readonly<Record<string, unknown>> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Readonly<Record<string, unknown>>;
}
