export interface PlayerAuthFailure {
  readonly ok: false;
  readonly status: number;
  readonly code: string;
  readonly message: string;
}

export type PlayerAuthResult<T> = { readonly ok: true; readonly data: T } | PlayerAuthFailure;

export interface PlayerProfileInput {
  readonly displayName: string;
  readonly ageCategory: "15-17" | "18+";
  readonly countryCode: string;
  readonly guestSessionId: string | null;
}

export interface PlayerProfileData {
  readonly playerId: string;
  readonly displayName: string;
  readonly ageCategory: string;
  readonly countryCode: string;
  readonly emailVerified: boolean;
  readonly status: string;
}

export interface GuestMergeData {
  readonly pointsApplied: number;
  readonly points: number;
  readonly achievementIds: readonly string[];
}

export interface PlayerAuthClient {
  accessToken(): string | null;
  guestCredential(): string | null;
  guestSessionId(): string | null;
  lastMerge(): PlayerAuthResult<GuestMergeData> | null;
  signUp(input: {
    readonly email: string;
    readonly password: string;
  }): Promise<PlayerAuthResult<{ readonly verificationRequired: true }>>;
  confirm(input: {
    readonly email: string;
    readonly code: string;
  }): Promise<PlayerAuthResult<{ readonly confirmed: true }>>;
  signIn(input: { readonly email: string; readonly password: string }): Promise<
    PlayerAuthResult<{
      readonly accessToken: string;
      readonly expiresIn: number;
      readonly tokenType: "Bearer";
    }>
  >;
  forgotPassword(input: {
    readonly email: string;
  }): Promise<PlayerAuthResult<{ readonly accepted: true }>>;
  confirmForgotPassword(input: {
    readonly email: string;
    readonly code: string;
    readonly password: string;
  }): Promise<PlayerAuthResult<{ readonly confirmed: true }>>;
  signOut(): Promise<PlayerAuthResult<{ readonly signedOut: true }>>;
  readProfile(): Promise<PlayerAuthResult<PlayerProfileData>>;
  createProfile(input: PlayerProfileInput): Promise<PlayerAuthResult<PlayerProfileData>>;
  createGuest(): Promise<PlayerAuthResult<{ readonly sessionId: string }>>;
  mergeGuest(): Promise<PlayerAuthResult<GuestMergeData>>;
  registerPushDevice(input: {
    readonly platform: "android" | "ios" | "web";
    readonly pushToken: string;
  }): Promise<
    PlayerAuthResult<{
      readonly platform: string;
      readonly status: string;
      readonly updatedAt: string;
    }>
  >;
}

export function createPlayerAuthClient(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
): PlayerAuthClient {
  let token: string | null = null;
  let credential: string | null = null;
  let sessionId: string | null = null;
  let guestKey: string | null = null;
  let profileKey: string | null = null;
  let profileBody = "";
  let mergeKey: string | null = null;
  let mergeResult: PlayerAuthResult<GuestMergeData> | null = null;
  const root = baseUrl.replace(/\/$/, "");
  return {
    accessToken() {
      return token;
    },
    guestCredential() {
      return credential;
    },
    guestSessionId() {
      return sessionId;
    },
    lastMerge() {
      return mergeResult;
    },
    signUp(input) {
      return send(fetchImpl, root, "/auth/sign-up", input, null);
    },
    confirm(input) {
      return send(fetchImpl, root, "/auth/confirm", input, null);
    },
    async signIn(input) {
      const result = await send<{
        accessToken: string;
        expiresIn: number;
        tokenType: "Bearer";
      }>(fetchImpl, root, "/auth/sign-in", input, null);
      token = result.ok ? result.data.accessToken : null;
      return result;
    },
    forgotPassword(input) {
      return send(fetchImpl, root, "/auth/forgot-password", input, null);
    },
    confirmForgotPassword(input) {
      return send(fetchImpl, root, "/auth/confirm-forgot-password", input, null);
    },
    async signOut() {
      const current = token;
      token = null;
      if (current === null) {
        return { ok: true, data: { signedOut: true } };
      }
      return send(fetchImpl, root, "/auth/sign-out", {}, current);
    },
    readProfile() {
      if (token === null) {
        return Promise.resolve(missingToken());
      }
      return send<PlayerProfileData>(fetchImpl, root, "/players/me", null, token, {
        method: "GET",
      });
    },
    async createProfile(input) {
      if (token === null) {
        return missingToken();
      }
      const body = {
        displayName: input.displayName.trim(),
        ageCategory: input.ageCategory,
        countryCode: input.countryCode.trim().toUpperCase(),
        guestSessionId: input.guestSessionId,
      };
      const encoded = JSON.stringify(body);
      if (profileKey === null || profileBody !== encoded) {
        profileKey = newKey("profile");
        profileBody = encoded;
      }
      const created = await send<PlayerProfileData>(
        fetchImpl,
        root,
        "/players",
        { ...body, idempotencyKey: profileKey },
        token,
        { headers: { "idempotency-key": profileKey } },
      );
      if (created.ok || created.code !== "conflict") {
        return created;
      }
      const existing = await send<PlayerProfileData>(fetchImpl, root, "/players/me", null, token, {
        method: "GET",
      });
      return existing.ok ? existing : created;
    },
    async createGuest() {
      if (credential !== null && sessionId !== null) {
        return { ok: true, data: { sessionId } };
      }
      guestKey = guestKey ?? newKey("guest");
      const created = await send<{ credential: string; session: { id: string } }>(
        fetchImpl,
        root,
        "/guest-sessions",
        {},
        null,
        { headers: { "idempotency-key": guestKey } },
      );
      if (!created.ok) {
        return created;
      }
      if (created.data.credential.length === 0 || created.data.session.id.length === 0) {
        return {
          ok: false,
          status: 200,
          code: "unavailable",
          message: "The guest session could not be stored.",
        };
      }
      credential = created.data.credential;
      sessionId = created.data.session.id;
      return { ok: true, data: { sessionId } };
    },
    async mergeGuest() {
      if (token === null) {
        mergeResult = missingToken();
        return mergeResult;
      }
      if (credential === null) {
        mergeResult = {
          ok: false,
          status: 0,
          code: "validation_error",
          message: "A guest credential is required.",
        };
        return mergeResult;
      }
      mergeKey = mergeKey ?? newKey("merge");
      const merged = await send<GuestMergeData>(
        fetchImpl,
        root,
        "/guest-sessions/current/merge",
        { idempotencyKey: mergeKey },
        token,
        {
          headers: {
            "idempotency-key": mergeKey,
            "guest-credential": credential,
          },
        },
      );
      mergeResult = merged;
      return merged;
    },
    registerPushDevice(input) {
      if (token === null) {
        return Promise.resolve(missingToken());
      }
      const key = newKey("push");
      return send<{ platform: string; status: string; updatedAt: string }>(
        fetchImpl,
        root,
        "/players/me/push-devices",
        { platform: input.platform, pushToken: input.pushToken, idempotencyKey: key },
        token,
        { headers: { "idempotency-key": key } },
      );
    },
  };
}

function missingToken(): PlayerAuthFailure {
  return {
    ok: false,
    status: 0,
    code: "unauthenticated",
    message: "A Cognito access token is required.",
  };
}

function newKey(prefix: string): string {
  const bytes = new Uint8Array(12);
  const cryptoApi = (globalThis as { crypto?: { getRandomValues(bytes: Uint8Array): Uint8Array } })
    .crypto;
  if (cryptoApi !== undefined) {
    cryptoApi.getRandomValues(bytes);
  }
  return `${prefix}${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

async function send<T>(
  fetchImpl: typeof fetch,
  root: string,
  path: string,
  body: unknown,
  token: string | null,
  options: {
    readonly method?: "GET" | "POST";
    readonly headers?: Readonly<Record<string, string>>;
  } = {},
): Promise<PlayerAuthResult<T>> {
  const method = options.method ?? "POST";
  let response: Response;
  try {
    response = await fetchImpl(`${root}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        ...options.headers,
      },
      ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    return {
      ok: false,
      status: 0,
      code: "unavailable",
      message: "Authentication is unavailable.",
    };
  }
  const payload: unknown = await response.json().catch(() => null);
  if (isSuccess<T>(payload)) {
    return { ok: true, data: payload.data };
  }
  if (isFailure(payload)) {
    return {
      ok: false,
      status: response.status,
      code: payload.error.code,
      message: payload.error.message,
    };
  }
  return {
    ok: false,
    status: response.status,
    code: "unavailable",
    message: "Authentication is unavailable.",
  };
}

function isSuccess<T>(value: unknown): value is { ok: true; data: T } {
  return isRecord(value) && value["ok"] === true && "data" in value;
}

function isFailure(
  value: unknown,
): value is { ok: false; error: { code: string; message: string } } {
  if (!isRecord(value) || value["ok"] !== false || !isRecord(value["error"])) {
    return false;
  }
  const error = value["error"];
  return typeof error["code"] === "string" && typeof error["message"] === "string";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
