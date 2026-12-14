import { createPrivateKey, createSign } from "node:crypto";
import type { FcmPushConfig } from "./push-provider-config.js";
import { callProvider, type ProviderHttp } from "./provider-http.js";
import { PushProviderError, type PushTransport } from "./push-providers.js";

const tokenUrl = "https://oauth2.googleapis.com/token";
const scope = "https://www.googleapis.com/auth/firebase.messaging";

/**
 * FCM HTTP v1. A service-account JWT is exchanged for a bearer token on the
 * injected HTTP client, then the message is posted. The private key and the
 * access token are not logged.
 * https://firebase.google.com/docs/cloud-messaging/send/v1-api
 */
export function createFcmPushTransport(input: {
  readonly config: FcmPushConfig;
  readonly http: ProviderHttp;
  readonly nowSeconds?: () => number;
}): PushTransport {
  createPrivateKey(input.config.privateKey);
  return {
    async send(message) {
      const accessToken = await authorize(input);
      const response = await callProvider(input.http, {
        url: `https://fcm.googleapis.com/v1/projects/${input.config.projectId}/messages:send`,
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        },
        body: Buffer.from(
          JSON.stringify({
            message: {
              token: message.deliveryChannel,
              notification: { title: message.title, body: message.body },
            },
          }),
        ),
      });
      const failure = fcmFailure(response.status, response.body);
      if (failure !== null) {
        throw new PushProviderError(failure);
      }
    },
  };
}

async function authorize(input: {
  readonly config: FcmPushConfig;
  readonly http: ProviderHttp;
  readonly nowSeconds?: () => number;
}): Promise<string> {
  const assertion = signServiceJwt(input.config, input.nowSeconds ?? unixSeconds);
  const response = await callProvider(input.http, {
    url: tokenUrl,
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: Buffer.from(
      `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${encodeURIComponent(assertion)}`,
    ),
  });
  if (response.status === 429 || response.status >= 500 || response.status === 0) {
    throw new PushProviderError("transient");
  }
  if (response.status < 200 || response.status >= 300) {
    throw new PushProviderError("permanent");
  }
  const parsed = readJson(response.body);
  const token = record(parsed)?.access_token;
  if (typeof token !== "string" || token.length === 0) {
    throw new PushProviderError("transient");
  }
  return token;
}

function signServiceJwt(config: FcmPushConfig, nowSeconds: () => number): string {
  const issued = nowSeconds();
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(
    JSON.stringify({
      iss: config.clientEmail,
      scope,
      aud: tokenUrl,
      iat: issued,
      exp: issued + 3600,
    }),
  );
  const signature = createSign("RSA-SHA256")
    .update(`${header}.${claims}`)
    .sign(config.privateKey)
    .toString("base64url");
  return `${header}.${claims}.${signature}`;
}

function fcmFailure(
  status: number,
  body: string,
): "transient" | "permanent" | "invalid_token" | null {
  if (status === 429 || status >= 500 || status === 0) {
    return "transient";
  }
  const code = fcmErrorCode(body);
  if (code === "UNREGISTERED" || code === "NOT_FOUND") {
    return "invalid_token";
  }
  if (code === "UNAVAILABLE" || code === "INTERNAL" || code === "QUOTA_EXCEEDED") {
    return "transient";
  }
  if (status >= 200 && status < 300) {
    const name = record(readJson(body))?.name;
    return typeof name === "string" && name.length > 0 ? null : "transient";
  }
  if (status === 404 || status === 410) {
    return "invalid_token";
  }
  if (status >= 400) {
    return "permanent";
  }
  return "transient";
}

function fcmErrorCode(body: string): string {
  const details = record(record(readJson(body))?.error)?.details;
  if (!Array.isArray(details)) {
    return "";
  }
  for (const detail of details) {
    const code = record(detail)?.errorCode;
    if (typeof code === "string") {
      return code;
    }
  }
  return "";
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
