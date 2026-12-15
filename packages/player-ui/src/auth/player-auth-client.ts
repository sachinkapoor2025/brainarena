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

export interface StoredGuestSession {
  readonly credential: string | null;
  readonly sessionId: string | null;
  readonly idempotencyKey: string | null;
}

export interface GuestSessionStore {
  read(): StoredGuestSession | null;
  write(session: StoredGuestSession): void;
  clear(): void;
}

export interface GuestProgressData {
  readonly profile: {
    readonly kind: "guest";
    readonly status: string;
  };
  readonly progress: {
    readonly seasonPoints: number;
    readonly achievementIds: readonly string[];
    readonly completedChallengeIds: readonly string[];
  };
}

export function createMemoryGuestSessionStore(): GuestSessionStore {
  let session: StoredGuestSession | null = null;
  return {
    read: () => session,
    write(next) {
      session = next;
    },
    clear() {
      session = null;
    },
  };
}

export function readGuestProgress(value: unknown): GuestProgressData | null {
  if (!isRecord(value) || !isRecord(value["profile"]) || !isRecord(value["progress"])) {
    return null;
  }
  const profile = value["profile"];
  const progress = value["progress"];
  const points = progress["seasonPoints"];
  if (profile["kind"] !== "guest" || typeof profile["status"] !== "string") {
    return null;
  }
  if (typeof points !== "number" || !Number.isInteger(points) || points < 0) {
    return null;
  }
  const achievementIds = stringList(progress["achievementIds"]);
  const completedChallengeIds = stringList(progress["completedChallengeIds"]);
  if (achievementIds === null || completedChallengeIds === null) {
    return null;
  }
  return {
    profile: { kind: "guest", status: profile["status"] },
    progress: { seasonPoints: points, achievementIds, completedChallengeIds },
  };
}

export function guestProgressSummary(data: GuestProgressData): {
  readonly points: string;
  readonly completed: string;
  readonly achievements: string;
} {
  return {
    points: String(data.progress.seasonPoints),
    completed:
      data.progress.completedChallengeIds.length === 0
        ? "No challenges completed."
        : data.progress.completedChallengeIds.join(", "),
    achievements:
      data.progress.achievementIds.length === 0
        ? "No achievements."
        : data.progress.achievementIds.join(", "),
  };
}

function stringList(value: unknown): readonly string[] | null {
  if (
    !Array.isArray(value) ||
    !value.every((item) => typeof item === "string" && item.length > 0)
  ) {
    return null;
  }
  return value;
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
  ensureGuest(): Promise<PlayerAuthResult<{ readonly sessionId: string }>>;
  readGuestProgress(): Promise<PlayerAuthResult<GuestProgressData>>;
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
  store: GuestSessionStore = createMemoryGuestSessionStore(),
): PlayerAuthClient {
  let token: string | null = null;
  let credential: string | null = null;
  let sessionId: string | null = null;
  let guestKey: string | null = null;
  let profileKey: string | null = null;
  let profileBody = "";
  let mergeKey: string | null = null;
  let mergeResult: PlayerAuthResult<GuestMergeData> | null = null;
  let ensuring: Promise<PlayerAuthResult<{ readonly sessionId: string }>> | null = null;
  const root = baseUrl.replace(/\/$/, "");
  hydrate();

  function hydrate(): void {
    if (credential !== null && sessionId !== null) {
      return;
    }
    const stored = store.read();
    if (stored === null) {
      return;
    }
    guestKey = stored.idempotencyKey;
    if (stored.credential !== null && stored.sessionId !== null) {
      credential = stored.credential;
      sessionId = stored.sessionId;
    }
  }

  function persist(): void {
    store.write({ credential, sessionId, idempotencyKey: guestKey });
  }

  function clearGuest(): void {
    credential = null;
    sessionId = null;
    guestKey = null;
    store.clear();
  }

  function ensureStoredGuest(): Promise<PlayerAuthResult<{ readonly sessionId: string }>> {
    ensuring ??= ensureGuestOnce().finally(() => {
      ensuring = null;
    });
    return ensuring;
  }

  async function ensureGuestOnce(): Promise<PlayerAuthResult<{ readonly sessionId: string }>> {
    hydrate();
    if (credential === null || sessionId === null) {
      return issueGuest(false);
    }
    const current = await send<{ id?: string }>(
      fetchImpl,
      root,
      "/guest-sessions/current",
      null,
      null,
      {
        method: "GET",
        guestCredential: credential,
      },
    );
    if (current.ok) {
      return { ok: true, data: { sessionId } };
    }
    if (!sessionRejected(current)) {
      return current;
    }
    clearGuest();
    return issueGuest(true);
  }

  async function issueGuest(
    replaceKey: boolean,
  ): Promise<PlayerAuthResult<{ readonly sessionId: string }>> {
    hydrate();
    if (!replaceKey && credential !== null && sessionId !== null) {
      return { ok: true, data: { sessionId } };
    }
    if (replaceKey || guestKey === null) {
      guestKey = newKey("guest");
      persist();
    }
    const created = await requestGuest(guestKey);
    if (created.ok) {
      return created;
    }
    if (created.code !== "conflict" || credential !== null) {
      return created;
    }
    guestKey = newKey("guest");
    persist();
    return requestGuest(guestKey);
  }

  async function requestGuest(
    key: string,
  ): Promise<PlayerAuthResult<{ readonly sessionId: string }>> {
    const created = await send<{ credential: string; session: { id: string } }>(
      fetchImpl,
      root,
      "/guest-sessions",
      {},
      null,
      { headers: { "idempotency-key": key } },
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
    guestKey = key;
    persist();
    return { ok: true, data: { sessionId } };
  }

  async function requestGuestProgress(): Promise<PlayerAuthResult<GuestProgressData>> {
    if (credential === null) {
      return {
        ok: false,
        status: 0,
        code: "unauthenticated",
        message: "A guest credential is required.",
      };
    }
    const progress = await send<unknown>(
      fetchImpl,
      root,
      "/guest-sessions/current/progress",
      null,
      null,
      { method: "GET", guestCredential: credential },
    );
    if (!progress.ok) {
      return progress;
    }
    const parsed = readGuestProgress(progress.data);
    if (parsed === null) {
      return {
        ok: false,
        status: 200,
        code: "unavailable",
        message: "Guest progress could not be read.",
      };
    }
    return { ok: true, data: parsed };
  }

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
    createGuest() {
      return issueGuest(false);
    },
    ensureGuest() {
      return ensureStoredGuest();
    },
    async readGuestProgress() {
      const ready = await ensureStoredGuest();
      if (!ready.ok) {
        return ready;
      }
      const progress = await requestGuestProgress();
      if (progress.ok || !sessionRejected(progress)) {
        return progress;
      }
      clearGuest();
      const replaced = await issueGuest(true);
      if (!replaced.ok) {
        return replaced;
      }
      return requestGuestProgress();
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

function sessionRejected(result: PlayerAuthFailure): boolean {
  return (
    result.code === "session_expired" || result.code === "unauthenticated" || result.status === 401
  );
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
    readonly guestCredential?: string;
  } = {},
): Promise<PlayerAuthResult<T>> {
  const method = options.method ?? "POST";
  const authorization =
    options.guestCredential !== undefined
      ? `Guest ${options.guestCredential}`
      : token === null
        ? null
        : `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetchImpl(`${root}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(authorization === null ? {} : { authorization }),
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
