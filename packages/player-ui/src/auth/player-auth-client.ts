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

export interface AccountSessionStore {
  read(): string | null;
  write(token: string): void;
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

export interface CatalogueChoice {
  readonly mechanic: "choice";
  readonly prompt: string;
  readonly options: readonly { readonly id: string; readonly label: string }[];
  readonly hintCount: number;
}

export interface CatalogueSequence {
  readonly mechanic: "sequence";
  readonly prompt: string;
  readonly instructions?: string;
  readonly items: readonly { readonly id: string; readonly label: string }[];
  readonly hintCount: number;
}

export interface CatalogueStaged {
  readonly mechanic: "staged";
  readonly prompt: string;
  readonly stageCount: number;
  readonly hintCount: number;
}

export interface CatalogueVisualRegion {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface CatalogueVisualOption {
  readonly id: string;
  readonly label: string;
  readonly region?: CatalogueVisualRegion;
}

export interface CatalogueVisual {
  readonly mechanic: "visual";
  readonly category: "scene-investigation" | "odd-one-out" | "hidden-object" | "visual-pattern";
  readonly prompt: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly phoneUrl: string;
  readonly desktopUrl: string;
  readonly options: readonly CatalogueVisualOption[];
  readonly hintCount: number;
}

export interface PlayableStageView {
  readonly index: number;
  readonly count: number;
  readonly id: string;
  readonly prompt: string;
  readonly options: readonly { readonly id: string; readonly label: string }[];
  readonly hintAvailable: boolean;
}

export interface CatalogueChallenge {
  readonly id: string;
  readonly zone: string;
  readonly version: number;
  readonly title: string;
  readonly choice?: CatalogueChoice;
  readonly sequence?: CatalogueSequence;
  readonly staged?: CatalogueStaged;
  readonly visual?: CatalogueVisual;
}

export type ChallengePlayMode = "ranked" | "replay" | "practice";

export interface ChallengeAttemptView {
  readonly sessionId: string;
  readonly phase: string;
  readonly mode: ChallengePlayMode | null;
  readonly incorrectCount: number;
  readonly hintsUsed: number;
  readonly points: number | null;
  readonly hintText: string | null;
  readonly explanation: string | null;
  readonly stage: PlayableStageView | null;
}

export interface OpenAttemptStore {
  read(challengeId: string): string | null;
  write(challengeId: string, sessionId: string): void;
  clear(challengeId: string): void;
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

export function createMemoryOpenAttemptStore(): OpenAttemptStore {
  const sessions = new Map<string, string>();
  return {
    read: (challengeId) => sessions.get(challengeId) ?? null,
    write(challengeId, sessionId) {
      sessions.set(challengeId, sessionId);
    },
    clear(challengeId) {
      sessions.delete(challengeId);
    },
  };
}

export function createMemoryAccountSessionStore(): AccountSessionStore {
  let token: string | null = null;
  return {
    read: () => token,
    write(next) {
      token = next;
    },
    clear() {
      token = null;
    },
  };
}

export interface AccountProgressData {
  readonly recorded: boolean;
  readonly points: number | null;
  readonly completedCount: number | null;
  readonly achievementIds: readonly string[];
  readonly completedChallengeIds: readonly string[];
}

export function accountProgressSummary(data: AccountProgressData): {
  readonly points: string;
  readonly completed: string;
  readonly achievements: string;
} {
  return {
    points:
      data.recorded && data.points !== null ? String(data.points) : "No recorded progression.",
    completed:
      data.recorded && data.completedCount !== null
        ? `${String(data.completedCount)} completed.`
        : "No challenges completed.",
    achievements:
      data.achievementIds.length === 0 ? "No achievements." : data.achievementIds.join(", "),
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
    completed: clearedLabel(data.progress.completedChallengeIds.length),
    achievements:
      data.progress.achievementIds.length === 0
        ? "No achievements."
        : data.progress.achievementIds.join(", "),
  };
}

function clearedLabel(count: number): string {
  if (count === 0) {
    return "No games cleared.";
  }
  return count === 1 ? "1 game cleared." : `${String(count)} games cleared.`;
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
  readAccountProgress(): Promise<PlayerAuthResult<AccountProgressData>>;
  listPublishedChallenges(zone: string): Promise<PlayerAuthResult<readonly CatalogueChallenge[]>>;
  readPublishedChallenge(challengeId: string): Promise<PlayerAuthResult<CatalogueChallenge>>;
  startChallenge(
    challengeId: string,
    mode?: ChallengePlayMode,
  ): Promise<PlayerAuthResult<ChallengeAttemptView>>;
  submitChallengeAnswer(
    sessionId: string,
    answerId: string,
  ): Promise<PlayerAuthResult<ChallengeAttemptView>>;
  submitChallengeOrder(
    sessionId: string,
    order: readonly string[],
  ): Promise<PlayerAuthResult<ChallengeAttemptView>>;
  useChallengeHint(sessionId: string): Promise<PlayerAuthResult<ChallengeAttemptView>>;
  revealChallenge(sessionId: string): Promise<PlayerAuthResult<ChallengeAttemptView>>;
  completeChallenge(sessionId: string): Promise<PlayerAuthResult<ChallengeAttemptView>>;
  readChallengeSession(sessionId: string): Promise<PlayerAuthResult<ChallengeAttemptView>>;
  rememberOpenAttempt(challengeId: string, sessionId: string): void;
  readOpenAttempt(challengeId: string): string | null;
  clearOpenAttempt(challengeId: string): void;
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
  accountStore: AccountSessionStore = createMemoryAccountSessionStore(),
  openAttempts: OpenAttemptStore = createMemoryOpenAttemptStore(),
): PlayerAuthClient {
  let token: string | null = accountStore.read();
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

  function dropAccount<T>(result: PlayerAuthResult<T>): PlayerAuthResult<T> {
    if (!result.ok && result.status === 401 && result.code === "unauthenticated") {
      token = null;
      accountStore.clear();
    }
    return result;
  }

  async function withGuest<T>(
    path: string,
    body: unknown,
    options: {
      readonly method?: "GET" | "POST";
      readonly headers?: Readonly<Record<string, string>>;
    },
    parse: (value: unknown) => T | null,
    invalidMessage: string,
  ): Promise<PlayerAuthResult<T>> {
    const ready = await ensureStoredGuest();
    if (!ready.ok) {
      return ready;
    }
    if (credential === null) {
      return {
        ok: false,
        status: 0,
        code: "unauthenticated",
        message: "A guest credential is required.",
      };
    }
    const result = await send<unknown>(fetchImpl, root, path, body, null, {
      ...options,
      guestCredential: credential,
    });
    if (!result.ok) {
      return result;
    }
    const parsed = parse(result.data);
    if (parsed === null) {
      return { ok: false, status: 200, code: "unavailable", message: invalidMessage };
    }
    return { ok: true, data: parsed };
  }

  async function withActor<T>(
    path: string,
    body: unknown,
    options: {
      readonly method?: "GET" | "POST";
      readonly headers?: Readonly<Record<string, string>>;
    },
    parse: (value: unknown) => T | null,
    invalidMessage: string,
  ): Promise<PlayerAuthResult<T>> {
    if (token !== null) {
      const result = await send<unknown>(fetchImpl, root, path, body, token, options);
      if (!result.ok) {
        return dropAccount(result);
      }
      const parsed = parse(result.data);
      if (parsed === null) {
        return { ok: false, status: 200, code: "unavailable", message: invalidMessage };
      }
      return { ok: true, data: parsed };
    }
    return withGuest(path, body, options, parse, invalidMessage);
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
      if (token === null) {
        accountStore.clear();
      } else {
        accountStore.write(token);
      }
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
      accountStore.clear();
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
      }).then((result) => dropAccount(result));
    },
    async readAccountProgress() {
      if (token === null) {
        return missingToken();
      }
      const progress = await send<unknown>(fetchImpl, root, "/players/me/progress", null, token, {
        method: "GET",
      });
      if (!progress.ok) {
        return dropAccount(progress);
      }
      const achievements = await send<unknown>(
        fetchImpl,
        root,
        "/players/me/achievements",
        null,
        token,
        { method: "GET" },
      );
      if (!achievements.ok) {
        return dropAccount(achievements);
      }
      const parsed = parseAccountProgress(progress.data, achievements.data);
      if (parsed === null) {
        return {
          ok: false,
          status: 200,
          code: "unavailable",
          message: "Account progress could not be read.",
        };
      }
      return { ok: true, data: parsed };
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
    listPublishedChallenges(zone) {
      const query = zone.length === 0 ? "" : `?zone=${encodeURIComponent(zone)}`;
      return withGuest(
        `/challenges${query}`,
        null,
        { method: "GET" },
        readCatalogueItems,
        "The challenge catalogue could not be read.",
      );
    },
    readPublishedChallenge(challengeId) {
      return withGuest(
        `/challenges/${encodeURIComponent(challengeId)}`,
        null,
        { method: "GET" },
        readCatalogueChallenge,
        "The published challenge could not be read.",
      );
    },
    startChallenge(challengeId, mode = "ranked") {
      const key = newKey("attempt");
      return withActor(
        "/challenge-sessions",
        { challengeId, mode },
        { headers: { "idempotency-key": key } },
        readAttemptView,
        "The challenge session could not be read.",
      );
    },
    submitChallengeAnswer(sessionId, answerId) {
      const key = newKey("answer");
      return withActor(
        `/challenge-sessions/${encodeURIComponent(sessionId)}/answers`,
        { answerId, idempotencyKey: key },
        { headers: { "idempotency-key": key } },
        readAttemptView,
        "The answer result could not be read.",
      );
    },
    submitChallengeOrder(sessionId, order) {
      const key = newKey("order");
      return withActor(
        `/challenge-sessions/${encodeURIComponent(sessionId)}/answers`,
        { order, idempotencyKey: key },
        { headers: { "idempotency-key": key } },
        readAttemptView,
        "The answer result could not be read.",
      );
    },
    useChallengeHint(sessionId) {
      const key = newKey("hint");
      return withActor(
        `/challenge-sessions/${encodeURIComponent(sessionId)}/hints`,
        { idempotencyKey: key },
        { headers: { "idempotency-key": key } },
        readAttemptView,
        "The hint result could not be read.",
      );
    },
    revealChallenge(sessionId) {
      const key = newKey("reveal");
      return withActor(
        `/challenge-sessions/${encodeURIComponent(sessionId)}/reveal`,
        { idempotencyKey: key },
        { headers: { "idempotency-key": key } },
        readAttemptView,
        "The reveal result could not be read.",
      );
    },
    completeChallenge(sessionId) {
      const key = newKey("complete");
      return withActor(
        `/challenge-sessions/${encodeURIComponent(sessionId)}/complete`,
        { idempotencyKey: key },
        { headers: { "idempotency-key": key } },
        readAttemptView,
        "The completion result could not be read.",
      );
    },
    readChallengeSession(sessionId) {
      return withActor(
        `/challenge-sessions/${encodeURIComponent(sessionId)}`,
        null,
        { method: "GET" },
        readAttemptView,
        "The challenge session could not be read.",
      );
    },
    rememberOpenAttempt(challengeId, sessionId) {
      openAttempts.write(challengeId, sessionId);
    },
    readOpenAttempt(challengeId) {
      return openAttempts.read(challengeId);
    },
    clearOpenAttempt(challengeId) {
      openAttempts.clear(challengeId);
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

function parseAccountProgress(
  progress: unknown,
  achievements: unknown,
): AccountProgressData | null {
  if (
    !isRecord(progress) ||
    typeof progress["recorded"] !== "boolean" ||
    !isRecord(progress["overall"])
  ) {
    return null;
  }
  const overall = progress["overall"];
  const points = overall["points"];
  const completedCount = overall["completedCount"];
  if (!validCount(points) || !validCount(completedCount)) {
    return null;
  }
  if (!progress["recorded"] && (points !== null || completedCount !== null)) {
    return null;
  }
  const merged = stringList(progress["achievementIds"] ?? []);
  const completedChallengeIds = stringList(progress["completedChallengeIds"] ?? []);
  const awarded = awardedIds(achievements);
  if (merged === null || awarded === null || completedChallengeIds === null) {
    return null;
  }
  const achievementIds = [...merged];
  for (const id of awarded) {
    if (!achievementIds.includes(id)) {
      achievementIds.push(id);
    }
  }
  return {
    recorded: progress["recorded"],
    points,
    completedCount,
    achievementIds,
    completedChallengeIds,
  };
}

function validCount(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isInteger(value) && value >= 0);
}

function awardedIds(value: unknown): readonly string[] | null {
  if (!isRecord(value) || !Array.isArray(value["items"])) {
    return null;
  }
  const ids: string[] = [];
  for (const item of value["items"]) {
    if (
      !isRecord(item) ||
      item["source"] !== "server" ||
      typeof item["definitionId"] !== "string"
    ) {
      return null;
    }
    if (item["definitionId"].length === 0) {
      return null;
    }
    ids.push(item["definitionId"]);
  }
  return ids;
}

function readCatalogueItems(value: unknown): readonly CatalogueChallenge[] | null {
  if (!isRecord(value) || !Array.isArray(value["items"])) {
    return null;
  }
  const items: CatalogueChallenge[] = [];
  for (const item of value["items"]) {
    const challenge = readCatalogueChallenge(item);
    if (challenge === null) {
      return null;
    }
    items.push(challenge);
  }
  return items;
}

function readCatalogueChallenge(value: unknown): CatalogueChallenge | null {
  if (!isRecord(value) || value["publication"] !== "published") {
    return null;
  }
  const id = value["id"];
  const zone = value["zone"];
  const version = value["version"];
  const title = value["title"];
  if (
    typeof id !== "string" ||
    id.length === 0 ||
    typeof zone !== "string" ||
    zone.length === 0 ||
    typeof title !== "string" ||
    title.length === 0 ||
    typeof version !== "number" ||
    !Number.isInteger(version) ||
    version < 1
  ) {
    return null;
  }
  const mechanics = ["choice", "sequence", "staged", "visual"].filter((key) => key in value);
  if (mechanics.length > 1) {
    return null;
  }
  if ("sequence" in value) {
    const sequence = readCatalogueSequence(value["sequence"]);
    if (sequence === null) {
      return null;
    }
    return { id, zone, version, title, sequence };
  }
  if ("visual" in value) {
    const visual = readCatalogueVisual(value["visual"]);
    if (visual === null) {
      return null;
    }
    return { id, zone, version, title, visual };
  }
  if ("staged" in value) {
    const staged = readCatalogueStaged(value["staged"]);
    if (staged === null) {
      return null;
    }
    return { id, zone, version, title, staged };
  }
  if (!("choice" in value)) {
    return { id, zone, version, title };
  }
  const choice = readCatalogueChoice(value["choice"]);
  if (choice === null) {
    return null;
  }
  return { id, zone, version, title, choice };
}

function readCatalogueVisual(value: unknown): CatalogueVisual | null {
  if (!isRecord(value) || value["mechanic"] !== "visual") {
    return null;
  }
  if (
    "answerId" in value ||
    "hints" in value ||
    "explanation" in value ||
    "uploadKey" in value ||
    "phoneKey" in value ||
    "desktopKey" in value ||
    "sourceContentType" in value
  ) {
    return null;
  }
  const category = value["category"];
  const prompt = value["prompt"];
  const alt = value["alt"];
  const width = value["width"];
  const height = value["height"];
  const phoneUrl = value["phoneUrl"];
  const desktopUrl = value["desktopUrl"];
  const hintCount = value["hintCount"];
  const options = value["options"];
  const categories = ["scene-investigation", "odd-one-out", "hidden-object", "visual-pattern"];
  if (
    typeof category !== "string" ||
    !categories.includes(category) ||
    typeof prompt !== "string" ||
    prompt.length === 0 ||
    typeof alt !== "string" ||
    alt.length === 0 ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    width <= height ||
    typeof phoneUrl !== "string" ||
    typeof desktopUrl !== "string" ||
    !phoneUrl.startsWith("https://") ||
    !desktopUrl.startsWith("https://") ||
    !phoneUrl.includes("/published/") ||
    !desktopUrl.includes("/published/") ||
    typeof hintCount !== "number" ||
    !Number.isInteger(hintCount) ||
    hintCount < 0 ||
    hintCount > 2 ||
    !Array.isArray(options) ||
    options.length < 2 ||
    options.length > 8
  ) {
    return null;
  }
  const parsed: CatalogueVisualOption[] = [];
  const ids = new Set<string>();
  for (const option of options) {
    if (!isRecord(option) || "answerId" in option) {
      return null;
    }
    const id = option["id"];
    const label = option["label"];
    if (typeof id !== "string" || typeof label !== "string" || ids.has(id)) {
      return null;
    }
    ids.add(id);
    const region = readVisualRegion(option["region"]);
    if ("region" in option && region === null) {
      return null;
    }
    parsed.push(region === null || region === undefined ? { id, label } : { id, label, region });
  }
  return {
    mechanic: "visual",
    category: category as CatalogueVisual["category"],
    prompt,
    alt,
    width,
    height,
    phoneUrl,
    desktopUrl,
    options: parsed,
    hintCount,
  };
}

function readVisualRegion(value: unknown): CatalogueVisualRegion | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!isRecord(value)) {
    return null;
  }
  const x = value["x"];
  const y = value["y"];
  const width = value["width"];
  const height = value["height"];
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    x < 0 ||
    y < 0 ||
    width <= 0 ||
    height <= 0 ||
    x + width > 100 ||
    y + height > 100
  ) {
    return null;
  }
  return { x, y, width, height };
}

function readCatalogueStaged(value: unknown): CatalogueStaged | null {
  if (!isRecord(value) || value["mechanic"] !== "staged") {
    return null;
  }
  if (
    "stages" in value ||
    "options" in value ||
    "answerId" in value ||
    "explanation" in value ||
    "hints" in value ||
    "order" in value
  ) {
    return null;
  }
  const prompt = value["prompt"];
  const stageCount = value["stageCount"];
  const hintCount = value["hintCount"];
  if (typeof prompt !== "string" || prompt.length === 0 || prompt.length > 500) {
    return null;
  }
  if (
    typeof stageCount !== "number" ||
    !Number.isInteger(stageCount) ||
    stageCount < 3 ||
    stageCount > 8 ||
    typeof hintCount !== "number" ||
    !Number.isInteger(hintCount) ||
    hintCount < 0 ||
    hintCount > 2
  ) {
    return null;
  }
  return { mechanic: "staged", prompt, stageCount, hintCount };
}

function readCatalogueSequence(value: unknown): CatalogueSequence | null {
  if (!isRecord(value) || value["mechanic"] !== "sequence") {
    return null;
  }
  if ("order" in value || "answerId" in value || "explanation" in value || "hints" in value) {
    return null;
  }
  const prompt = value["prompt"];
  const hintCount = value["hintCount"];
  const items = value["items"];
  const instructions = value["instructions"];
  if (typeof prompt !== "string" || prompt.length === 0 || prompt.length > 500) {
    return null;
  }
  if (
    instructions !== undefined &&
    (typeof instructions !== "string" || instructions.length === 0 || instructions.length > 500)
  ) {
    return null;
  }
  if (
    typeof hintCount !== "number" ||
    !Number.isInteger(hintCount) ||
    hintCount < 0 ||
    hintCount > 2 ||
    !Array.isArray(items) ||
    items.length < 2 ||
    items.length > 8
  ) {
    return null;
  }
  const parsed = readLabeledItems(items);
  if (parsed === null) {
    return null;
  }
  return {
    mechanic: "sequence",
    prompt,
    ...(typeof instructions === "string" ? { instructions } : {}),
    items: parsed,
    hintCount,
  };
}

function readLabeledItems(
  items: readonly unknown[],
): readonly { id: string; label: string }[] | null {
  const parsed: { id: string; label: string }[] = [];
  const ids = new Set<string>();
  for (const item of items) {
    if (
      !isRecord(item) ||
      typeof item["id"] !== "string" ||
      typeof item["label"] !== "string" ||
      item["id"].length === 0 ||
      item["label"].length === 0 ||
      ids.has(item["id"])
    ) {
      return null;
    }
    ids.add(item["id"]);
    parsed.push({ id: item["id"], label: item["label"] });
  }
  return parsed;
}

function readCatalogueChoice(value: unknown): CatalogueChoice | null {
  if (!isRecord(value) || value["mechanic"] !== "choice") {
    return null;
  }
  const prompt = value["prompt"];
  const hintCount = value["hintCount"];
  const options = value["options"];
  if (typeof prompt !== "string" || prompt.length === 0 || prompt.length > 500) {
    return null;
  }
  if (
    typeof hintCount !== "number" ||
    !Number.isInteger(hintCount) ||
    hintCount < 0 ||
    hintCount > 2 ||
    !Array.isArray(options) ||
    options.length < 2 ||
    options.length > 8
  ) {
    return null;
  }
  const parsed: { id: string; label: string }[] = [];
  const ids = new Set<string>();
  for (const option of options) {
    if (
      !isRecord(option) ||
      typeof option["id"] !== "string" ||
      typeof option["label"] !== "string" ||
      option["id"].length === 0 ||
      option["label"].length === 0 ||
      ids.has(option["id"])
    ) {
      return null;
    }
    ids.add(option["id"]);
    parsed.push({ id: option["id"], label: option["label"] });
  }
  return { mechanic: "choice", prompt, options: parsed, hintCount };
}

function readAttemptView(value: unknown): ChallengeAttemptView | null {
  if (!isRecord(value) || !isRecord(value["session"])) {
    return null;
  }
  const session = value["session"];
  const sessionId = session["id"];
  const phase = session["phase"];
  const incorrectCount = session["incorrectCount"];
  if (
    typeof sessionId !== "string" ||
    sessionId.length === 0 ||
    typeof phase !== "string" ||
    phase.length === 0 ||
    typeof incorrectCount !== "number" ||
    !Number.isInteger(incorrectCount) ||
    incorrectCount < 0
  ) {
    return null;
  }
  const hintsUsed = readHintsUsed(session["hintsUsed"]);
  const hintText = readOptionalText(value["hintText"]);
  const explanation = readOptionalText(value["explanation"]);
  const stage = readPlayableStage(value["stage"]);
  const mode = readPlayMode(session["mode"]);
  if (
    hintsUsed === null ||
    hintText === undefined ||
    explanation === undefined ||
    stage === undefined ||
    mode === undefined
  ) {
    return null;
  }
  const award = value["award"];
  if (award === null) {
    return {
      sessionId,
      phase,
      mode,
      incorrectCount,
      hintsUsed,
      points: null,
      hintText,
      explanation,
      stage,
    };
  }
  if (!isRecord(award)) {
    return null;
  }
  const points = award["finalScore"];
  if (typeof points !== "number" || !Number.isInteger(points) || points < 0) {
    return null;
  }
  return {
    sessionId,
    phase,
    mode,
    incorrectCount,
    hintsUsed,
    points,
    hintText,
    explanation,
    stage,
  };
}

function readPlayMode(value: unknown): ChallengePlayMode | null | undefined {
  if (value === undefined || value === null) {
    return null;
  }
  if (value === "ranked" || value === "replay" || value === "practice") {
    return value;
  }
  return undefined;
}

function readPlayableStage(value: unknown): PlayableStageView | null | undefined {
  if (value === undefined || value === null) {
    return null;
  }
  if (!isRecord(value)) {
    return undefined;
  }
  if ("answerId" in value || "hint" in value || "explanation" in value) {
    return undefined;
  }
  const index = value["index"];
  const count = value["count"];
  const id = value["id"];
  const prompt = value["prompt"];
  const hintAvailable = value["hintAvailable"];
  const options = value["options"];
  if (
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0 ||
    typeof count !== "number" ||
    !Number.isInteger(count) ||
    count < 3 ||
    index >= count ||
    typeof id !== "string" ||
    id.length === 0 ||
    typeof prompt !== "string" ||
    prompt.length === 0 ||
    typeof hintAvailable !== "boolean" ||
    !Array.isArray(options)
  ) {
    return undefined;
  }
  const parsed = readLabeledItems(options);
  if (parsed === null || parsed.length < 2) {
    return undefined;
  }
  return { index, count, id, prompt, options: parsed, hintAvailable };
}

function readOptionalText(value: unknown): string | null | undefined {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== "string") {
    return undefined;
  }
  return value;
}

function readHintsUsed(value: unknown): number | null {
  if (value === undefined) {
    return 0;
  }
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    return null;
  }
  return value;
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
