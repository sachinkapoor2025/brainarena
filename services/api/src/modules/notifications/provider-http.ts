import http2 from "node:http2";
import { PushProviderError } from "./push-providers.js";

export interface ProviderHttpRequest {
  readonly url: string;
  readonly method: "POST";
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Uint8Array;
}

export interface ProviderHttpResponse {
  readonly status: number;
  readonly body: string;
}

/**
 * One POST. Implementations must not log the body or the headers: both can
 * carry a device token or a bearer credential.
 */
export interface ProviderHttp {
  request(input: ProviderHttpRequest): Promise<ProviderHttpResponse>;
}

export async function callProvider(
  http: ProviderHttp,
  input: ProviderHttpRequest,
): Promise<ProviderHttpResponse> {
  try {
    return await http.request(input);
  } catch (error) {
    if (error instanceof PushProviderError) {
      throw error;
    }
    throw new PushProviderError("transient");
  }
}

/**
 * HTTPS POST through the platform fetch. Redirects are refused so a bearer
 * token is not forwarded to another host. This function does not open a
 * connection until `request` is called.
 */
export function createFetchProviderHttp(fetchImpl: typeof fetch = globalThis.fetch): ProviderHttp {
  return {
    async request(input) {
      const response = await fetchImpl(input.url, {
        method: "POST",
        headers: input.headers,
        body: bytes(input.body),
        redirect: "error",
      });
      return { status: response.status, body: await response.text() };
    },
  };
}

/**
 * APNs requires HTTP/2. This client is created only for a valid APNs
 * configuration and connects only when a message is sent.
 */
export function createHttp2ProviderHttp(): ProviderHttp {
  return {
    request(input) {
      const url = new URL(input.url);
      const client = http2.connect(url.origin);
      return new Promise((resolve, reject) => {
        let settled = false;
        const finish = (error?: unknown, response?: ProviderHttpResponse) => {
          if (settled) {
            return;
          }
          settled = true;
          client.close();
          if (error !== undefined) {
            reject(error instanceof Error ? error : new Error("transient"));
            return;
          }
          resolve(response ?? { status: 0, body: "" });
        };
        client.on("error", (error) => {
          finish(error);
        });
        const req = client.request({
          ":method": "POST",
          ":path": `${url.pathname}${url.search}`,
          ...lowerHeaders(input.headers),
        });
        const chunks: Buffer[] = [];
        req.on("response", (headers) => {
          const status = Number(headers[":status"] ?? 0);
          req.on("data", (chunk: Buffer | string) => {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          });
          req.on("end", () => {
            finish(undefined, { status, body: Buffer.concat(chunks).toString("utf8") });
          });
        });
        req.on("error", (error) => {
          finish(error);
        });
        req.end(bytes(input.body));
      });
    },
  };
}

function bytes(body: Uint8Array): Buffer {
  return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
}

function lowerHeaders(headers: Readonly<Record<string, string>>): Record<string, string> {
  const lowered: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    lowered[name.toLowerCase()] = value;
  }
  return lowered;
}
