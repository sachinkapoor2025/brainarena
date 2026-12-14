import { cognitoJwksUrl, type CognitoAuthConfig } from "./cognito-config.js";

export interface RsaJwk {
  readonly kid: string;
  readonly kty: "RSA";
  readonly n: string;
  readonly e: string;
  readonly alg?: "RS256";
  readonly use?: "sig";
}

export interface JwksSource {
  keys(): Promise<readonly RsaJwk[]>;
  refresh?(): Promise<readonly RsaJwk[]>;
}

export type JwksFetcher = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Loads signing keys from the Cognito user-pool JWKS URL.
 * The URL is built from server configuration, never from a token claim.
 */
export function createCognitoJwksSource(
  config: CognitoAuthConfig,
  fetchImpl: JwksFetcher = defaultFetch,
): JwksSource {
  let cached: readonly RsaJwk[] | null = null;
  const load = async (): Promise<readonly RsaJwk[]> => {
    const response = await fetchImpl(cognitoJwksUrl(config), {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) {
      throw new Error("jwks_unavailable");
    }
    const keys = parseJwks(await response.json());
    cached = keys;
    return keys;
  };
  return {
    async keys() {
      if (cached !== null) {
        return cached;
      }
      return load();
    },
    async refresh() {
      cached = null;
      return load();
    },
  };
}

function defaultFetch(url: string, init: RequestInit): Promise<Response> {
  return fetch(url, init);
}

function parseJwks(value: unknown): readonly RsaJwk[] {
  if (typeof value !== "object" || value === null || !("keys" in value)) {
    throw new Error("jwks_unavailable");
  }
  const keys = value.keys;
  if (!Array.isArray(keys)) {
    throw new Error("jwks_unavailable");
  }
  const parsed: RsaJwk[] = [];
  for (const key of keys) {
    const rsa = readRsaKey(key);
    if (rsa !== null) {
      parsed.push(rsa);
    }
  }
  return parsed;
}

function readRsaKey(value: unknown): RsaJwk | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  if (!("kid" in value) || !("kty" in value) || !("n" in value) || !("e" in value)) {
    return null;
  }
  const { kid, kty, n, e } = value;
  if (kty !== "RSA" || typeof kid !== "string" || typeof n !== "string" || typeof e !== "string") {
    return null;
  }
  if (kid.length === 0 || kid.length > 128) {
    return null;
  }
  return { kid, kty: "RSA", n, e, alg: "RS256", use: "sig" };
}
