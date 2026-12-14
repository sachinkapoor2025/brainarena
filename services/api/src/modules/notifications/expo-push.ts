import { callProvider, type ProviderHttp } from "./provider-http.js";
import { PushProviderError, type PushTransport } from "./push-providers.js";

export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

/**
 * Expo Push API. The access token is sent as a bearer header and is not logged.
 * https://docs.expo.dev/push-notifications/sending-notifications/
 */
export function createExpoPushTransport(input: {
  readonly accessToken: string;
  readonly http: ProviderHttp;
}): PushTransport {
  return {
    async send(message) {
      const response = await callProvider(input.http, {
        url: EXPO_PUSH_URL,
        method: "POST",
        headers: {
          accept: "application/json",
          authorization: `Bearer ${input.accessToken}`,
          "content-type": "application/json",
        },
        body: Buffer.from(
          JSON.stringify({ to: message.deliveryChannel, title: message.title, body: message.body }),
        ),
      });
      const failure = expoFailure(response.status, response.body);
      if (failure !== null) {
        throw new PushProviderError(failure);
      }
    },
  };
}

function expoFailure(
  status: number,
  body: string,
): "transient" | "permanent" | "invalid_token" | null {
  const http = httpKind(status);
  if (http === "transient" || http === "invalid_token") {
    return http;
  }
  const parsed = readJson(body);
  const data = record(parsed)?.data;
  const ticket = Array.isArray(data) ? data[0] : data;
  const ticketRecord = record(ticket);
  if (http === "permanent") {
    return expoCode(ticketRecord) ?? "permanent";
  }
  if (ticketRecord?.status === "ok") {
    return null;
  }
  if (ticketRecord?.status === "error") {
    return expoCode(ticketRecord) ?? "permanent";
  }
  return "transient";
}

function expoCode(
  ticket: Readonly<Record<string, unknown>> | null,
): "transient" | "permanent" | "invalid_token" | null {
  const details = record(ticket?.details);
  const code = typeof details?.error === "string" ? details.error : "";
  if (code === "DeviceNotRegistered") {
    return "invalid_token";
  }
  if (code === "MessageRateExceeded") {
    return "transient";
  }
  if (code.length > 0) {
    return "permanent";
  }
  return null;
}

function httpKind(status: number): "ok" | "transient" | "permanent" | "invalid_token" {
  if (status >= 200 && status < 300) {
    return "ok";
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
