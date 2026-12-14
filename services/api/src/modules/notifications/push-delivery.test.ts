import assert from "node:assert/strict";
import test from "node:test";
import type { RegisteredPlayer } from "@brainarena/shared-types";
import { createMemoryDynamoPort } from "../../adapters/dynamodb/memory-port.js";
import { createDynamoAdapters } from "../../adapters/dynamodb/repositories.js";
import { createMemoryAdapters } from "../../adapters/memory.js";
import type { Clock } from "../clock.js";
import type { VerifiedPlayerIdentity } from "../identity/player-identity-service.js";
import { createMemoryPushDeliveryLedger } from "./push-delivery-ledger.js";
import { createPushDeviceService } from "./push-device-service.js";
import { createDynamoPushDeviceRepository } from "./push-device-repository.js";
import { createPushDispatcher } from "./push-dispatcher.js";
import { PushProviderError, type PushProviders, type PushTransport } from "./push-providers.js";

const secretToken = "ExponentPushToken[player-a-secret]";
const otherToken = "plain-android-token-bbbb";

test("a player can register, replace, and deactivate only their own push device", async () => {
  const { service, adapters } = await harness();
  const first = await service.register(identity("subject-1"), registration(secretToken));
  assert.equal(first.ok, true);
  if (!first.ok) {
    return;
  }
  assert.equal(first.data.platform, "android");
  assert.equal(first.data.status, "active");
  assert.equal(JSON.stringify(first.data).includes(secretToken), false);
  const replaced = await service.register(
    identity("subject-1"),
    registration("ExponentPushToken[player-a-next]", "register-next-1", "android", secretToken),
  );
  assert.equal(replaced.ok, true);
  const active = await adapters.pushDevices.listActive("player-1");
  assert.equal(active.length, 1);
  assert.equal(active[0]?.deliveryChannel, "ExponentPushToken[player-a-next]");
  const removed = await service.deactivate(identity("subject-1"), {
    pushToken: "ExponentPushToken[player-a-next]",
    idempotencyKey: "deactivate-device-1",
  });
  assert.equal(removed.ok, true);
  if (removed.ok) {
    assert.equal(removed.data.status, "inactive");
    assert.equal(JSON.stringify(removed.data).includes("player-a-next"), false);
  }
  assert.equal((await adapters.pushDevices.listActive("player-1")).length, 0);
  const missing = await service.deactivate(identity("subject-1"), {
    pushToken: "missing-token-value",
    idempotencyKey: "deactivate-missing-1",
  });
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.code, "not_found");
  }
});

test("one player cannot claim or deactivate another player's push device", async () => {
  const { service } = await harness();
  await service.register(identity("subject-1"), registration(secretToken));
  const claimed = await service.register(
    identity("subject-2"),
    registration(secretToken, "register-other-1", "ios"),
  );
  assert.equal(claimed.ok, false);
  if (!claimed.ok) {
    assert.equal(claimed.code, "conflict");
    assert.equal(claimed.message.includes(secretToken), false);
  }
  const removed = await service.deactivate(identity("subject-2"), {
    pushToken: secretToken,
    idempotencyKey: "deactivate-other-1",
  });
  assert.equal(removed.ok, false);
  if (!removed.ok) {
    assert.equal(removed.code, "not_found");
  }
});

test("registration rejects a client player id and a missing or invalid token", async () => {
  const { service } = await harness();
  const claimed = await service.register(identity("subject-1"), {
    ...registration(secretToken),
    playerId: "player-2",
  });
  assert.equal(claimed.ok, false);
  if (!claimed.ok) {
    assert.equal(claimed.code, "client_identity_rejected");
  }
  const blank = await service.register(identity("subject-1"), {
    platform: "android",
    pushToken: "short",
    idempotencyKey: "register-short-1",
  });
  const spaced = await service.register(identity("subject-1"), {
    platform: "web",
    pushToken: "web token with space",
    idempotencyKey: "register-space-1",
  });
  assert.equal(blank.ok, false);
  assert.equal(spaced.ok, false);
  if (!blank.ok && !spaced.ok) {
    assert.equal(blank.code, "validation_error");
    assert.equal(spaced.code, "validation_error");
  }
});

test("conditional writes keep a push device with its owner", async () => {
  const port = createMemoryDynamoPort();
  const devices = createDynamoPushDeviceRepository({ port, tableName: "brainarena-test-app" });
  const [first, second] = await Promise.all([
    devices.register(stored("player-1", secretToken)),
    devices.register(stored("player-2", secretToken)),
  ]);
  assert.deepEqual([first, second].sort(), ["owned_by_other", "registered"]);
  const storedItems = port.inspect();
  assert.equal(
    storedItems.some((item) => JSON.stringify({ pk: item.pk, sk: item.sk }).includes(secretToken)),
    false,
  );
  const device = storedItems.find((item) => item.entity === "push_device");
  assert.equal(device?.deliveryChannel, secretToken);
  assert.equal(Object.hasOwn(device ?? {}, "token"), false);
  const lock = storedItems.find((item) => item.entity === "push_lock");
  assert.equal(lock?.deliveryChannel, undefined);
  const wired = createDynamoAdapters({ port, tableName: "brainarena-test-app" });
  const updated = await wired.pushDevices.register(stored("player-1", secretToken));
  assert.equal(updated, "registered");
});

test("push routing, preferences, quiet hours, and provider failures stay explicit", async () => {
  const seen: string[] = [];
  const providers = recordingProviders(seen);
  const night = fixedClock("2026-06-01T23:30:00.000Z");
  const noon = fixedClock("2026-06-01T12:00:00.000Z");
  const quiet = await dispatchCase({
    clock: night,
    providers,
    preferences: { engagement: true, dailyCase: true, promotionalEmail: true, quiet: true },
    platform: "android",
    token: "ExponentPushToken[route-expo]",
    category: "engagement",
    templateId: "engagement_notice",
    idempotencyKey: "quiet-engagement-1",
  });
  assert.equal(failureCode(quiet), "suppressed");
  assert.equal(seen.length, 0);
  const essential = await dispatchCase({
    clock: night,
    providers,
    preferences: { engagement: false, dailyCase: false, promotionalEmail: false, quiet: true },
    platform: "android",
    token: "ExponentPushToken[route-expo]",
    category: "security",
    templateId: "security_alert",
    idempotencyKey: "quiet-security-1",
  });
  assert.equal(essential.ok, true);
  assert.deepEqual(seen, ["expo"]);
  seen.length = 0;
  const disabled = await dispatchCase({
    clock: noon,
    providers,
    preferences: { engagement: false, dailyCase: false, promotionalEmail: true, quiet: false },
    platform: "ios",
    token: "apns-device-token-1111",
    category: "daily_case",
    templateId: "daily_case",
    idempotencyKey: "daily-disabled-1",
  });
  assert.equal(failureCode(disabled), "suppressed");
  const ios = await dispatchCase({
    clock: noon,
    providers,
    preferences: { engagement: true, dailyCase: true, promotionalEmail: false, quiet: false },
    platform: "ios",
    token: "apns-device-token-1111",
    category: "engagement",
    templateId: "engagement_notice",
    idempotencyKey: "route-ios-1",
  });
  assert.equal(ios.ok, true);
  assert.deepEqual(seen, ["apns"]);
  seen.length = 0;
  const android = await dispatchCase({
    clock: noon,
    providers,
    preferences: { engagement: true, dailyCase: false, promotionalEmail: false, quiet: false },
    platform: "android",
    token: otherToken,
    category: "engagement",
    templateId: "engagement_notice",
    idempotencyKey: "route-fcm-1",
  });
  assert.equal(android.ok, true);
  assert.deepEqual(seen, ["fcm"]);
  seen.length = 0;
  const web = await dispatchCase({
    clock: noon,
    providers,
    preferences: { engagement: true, dailyCase: false, promotionalEmail: false, quiet: false },
    platform: "web",
    token: "web-push-endpoint-2222",
    category: "engagement",
    templateId: "engagement_notice",
    idempotencyKey: "route-web-1",
  });
  assert.equal(web.ok, true);
  assert.deepEqual(seen, ["web"]);
});

test("promotional push is not inferred from email consent or an unverified quiet-hours label", async () => {
  const providers = recordingProviders([]);
  const emailConsent = await dispatchCase({
    clock: fixedClock("2026-06-01T12:00:00.000Z"),
    providers,
    preferences: { engagement: true, dailyCase: true, promotionalEmail: true, quiet: false },
    platform: "android",
    token: otherToken,
    category: "promotional",
    templateId: "promotional_notice",
    idempotencyKey: "promo-email-1",
  });
  assert.equal(failureCode(emailConsent), "policy_unconfigured");
  const insideQuiet = await dispatchCase({
    clock: fixedClock("2026-06-01T23:30:00.000Z"),
    providers,
    preferences: { engagement: true, dailyCase: true, promotionalEmail: false, quiet: true },
    platform: "android",
    token: otherToken,
    category: "promotional",
    templateId: "promotional_notice",
    idempotencyKey: "promo-quiet-1",
  });
  assert.equal(failureCode(insideQuiet), "suppressed");
  const labelled = await dispatchCase({
    clock: fixedClock("2026-06-01T12:00:00.000Z"),
    providers,
    preferences: {
      engagement: true,
      dailyCase: true,
      promotionalEmail: false,
      quiet: true,
      timeZone: "Asia/Kolkata",
    },
    platform: "android",
    token: otherToken,
    category: "engagement",
    templateId: "engagement_notice",
    idempotencyKey: "quiet-label-1",
  });
  assert.equal(failureCode(labelled), "policy_unconfigured");
});

test("transient failures stay retryable and permanent or duplicate jobs do not send again", async () => {
  const calls: string[] = [];
  const clock = fixedClock("2026-06-01T12:00:00.000Z");
  const adapters = createMemoryAdapters();
  await adapters.players.save(
    player({ engagement: true, dailyCase: false, promotionalEmail: false, quiet: false }),
  );
  const service = createPushDeviceService({
    players: adapters.players,
    devices: adapters.pushDevices,
    clock,
  });
  await service.register(
    identity("subject-1"),
    registration("ExponentPushToken[retry-safe]", "register-retry-1"),
  );
  const ledger = createMemoryPushDeliveryLedger({ clock });
  const dispatcher = createPushDispatcher({
    players: adapters.players,
    devices: adapters.pushDevices,
    ledger,
    providers: namedProviders(scriptedTransport(["transient", "ok"], calls)),
    clock,
  });
  const retryJob = {
    jobId: "job_retry_transient",
    playerId: "player-1",
    category: "engagement" as const,
    templateId: "engagement_notice",
    templateData: { summary: "A saved case is ready." },
    createdAt: "2026-06-01T12:00:00.000Z",
    idempotencyKey: "retry-transient-1",
  };
  const first = await dispatcher.dispatch(retryJob);
  assert.equal(failureCode(first), "transient");
  const second = await dispatcher.dispatch(retryJob);
  assert.equal(second.ok, true);
  const duplicate = await dispatcher.dispatch(retryJob);
  assert.equal(duplicate.ok, true);
  if (duplicate.ok) {
    assert.equal(duplicate.duplicate, true);
  }
  assert.deepEqual(calls, ["transient", "ok"]);
  const permanentCalls: string[] = [];
  const permanentDispatcher = createPushDispatcher({
    players: adapters.players,
    devices: adapters.pushDevices,
    ledger,
    providers: namedProviders(scriptedTransport(["permanent", "ok"], permanentCalls)),
    clock,
  });
  const permanentJob = { ...retryJob, jobId: "job_permanent", idempotencyKey: "permanent-job-1" };
  const permanent = await permanentDispatcher.dispatch(permanentJob);
  assert.equal(failureCode(permanent), "permanent");
  const again = await permanentDispatcher.dispatch(permanentJob);
  assert.equal(failureCode(again), "permanent");
  assert.deepEqual(permanentCalls, ["permanent"]);
});

test("an invalid token is deactivated and a missing provider is not treated as sent", async () => {
  const calls: string[] = [];
  const invalid = await dispatchCase({
    clock: fixedClock("2026-06-01T12:00:00.000Z"),
    providers: namedProviders(scriptedTransport(["invalid_token"], calls)),
    preferences: { engagement: true, dailyCase: false, promotionalEmail: false, quiet: false },
    platform: "ios",
    token: "ExpoPushToken[stale-device]",
    category: "engagement",
    templateId: "engagement_notice",
    idempotencyKey: "invalid-token-1",
  });
  assert.equal(failureCode(invalid), "permanent");
  const missing = await dispatchCase({
    clock: fixedClock("2026-06-01T12:00:00.000Z"),
    providers: { expo: null, fcm: null, apns: null, webPush: null },
    preferences: { engagement: true, dailyCase: false, promotionalEmail: false, quiet: false },
    platform: "android",
    token: otherToken,
    category: "security",
    templateId: "security_alert",
    idempotencyKey: "missing-provider-1",
  });
  assert.equal(failureCode(missing), "not_configured");
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.equal(missing.retryable, true);
  }
});

test("push logs omit tokens, passwords, and message text", async () => {
  const lines = captureLogs();
  try {
    await dispatchCase({
      clock: fixedClock("2026-06-01T12:00:00.000Z"),
      providers: recordingProviders([]),
      preferences: { engagement: true, dailyCase: false, promotionalEmail: false, quiet: false },
      platform: "android",
      token: secretToken,
      category: "security",
      templateId: "security_alert",
      idempotencyKey: "log-safe-1",
      summary: "Signed in from a new browser.",
    });
    const leaked = await dispatchCase({
      clock: fixedClock("2026-06-01T12:00:00.000Z"),
      providers: recordingProviders([]),
      preferences: { engagement: true, dailyCase: false, promotionalEmail: false, quiet: false },
      platform: "android",
      token: secretToken,
      category: "security",
      templateId: "security_alert",
      idempotencyKey: "log-secret-1",
      templateData: { accessToken: secretToken, password: "horse-battery" },
    });
    assert.equal(failureCode(leaked), "invalid_job");
  } finally {
    lines.restore();
  }
  const written = lines.values.join("\n");
  assert.equal(written.includes(secretToken), false);
  assert.equal(written.includes("horse-battery"), false);
  assert.equal(written.includes("Signed in from a new browser."), false);
  assert.equal(written.includes("deliveryChannel"), false);
});

function failureCode(
  result: { readonly ok: true } | { readonly ok: false; readonly code: string },
): string {
  return result.ok ? "sent" : result.code;
}

async function dispatchCase(input: {
  readonly clock: Clock;
  readonly providers: PushProviders;
  readonly preferences: {
    readonly engagement: boolean;
    readonly dailyCase: boolean;
    readonly promotionalEmail: boolean;
    readonly quiet: boolean;
    readonly timeZone?: string;
  };
  readonly platform: "android" | "ios" | "web";
  readonly token: string;
  readonly category: "security" | "engagement" | "daily_case" | "promotional";
  readonly templateId: string;
  readonly idempotencyKey: string;
  readonly summary?: string;
  readonly templateData?: Readonly<Record<string, string>>;
}) {
  const adapters = createMemoryAdapters();
  await adapters.players.save(player(input.preferences));
  const service = createPushDeviceService({
    players: adapters.players,
    devices: adapters.pushDevices,
    clock: input.clock,
  });
  const registered = await service.register(
    identity("subject-1"),
    registration(input.token, input.idempotencyKey, input.platform),
  );
  assert.equal(registered.ok, true);
  const ledger = createMemoryPushDeliveryLedger({ clock: input.clock });
  const job = {
    jobId: `job_${input.idempotencyKey}`,
    playerId: "player-1",
    category: input.category,
    templateId: input.templateId,
    templateData: input.templateData ?? { summary: input.summary ?? "A saved case is ready." },
    createdAt: "2026-06-01T12:00:00.000Z",
    idempotencyKey: input.idempotencyKey,
  };
  const dispatcher = createPushDispatcher({
    players: adapters.players,
    devices: adapters.pushDevices,
    ledger,
    providers: input.providers,
    clock: input.clock,
  });
  const result = await dispatcher.dispatch(job);
  if (input.token.startsWith("ExpoPushToken[") && !result.ok && result.code === "permanent") {
    assert.equal((await adapters.pushDevices.listActive("player-1")).length, 0);
  }
  if (
    !result.ok &&
    (result.code === "not_configured" ||
      result.code === "policy_unconfigured" ||
      result.code === "suppressed")
  ) {
    assert.equal(await ledger.read(input.idempotencyKey), null);
  }
  return result;
}

async function harness() {
  const adapters = createMemoryAdapters();
  const clock = fixedClock("2026-06-01T12:00:00.000Z");
  const blank = { engagement: false, dailyCase: false, promotionalEmail: false, quiet: false };
  await adapters.players.save(player(blank));
  await adapters.players.save({
    ...player(blank),
    playerId: "player-2",
    cognito: { provider: "cognito_user_pool", subject: "subject-2" },
  });
  return {
    adapters,
    service: createPushDeviceService({
      players: adapters.players,
      devices: adapters.pushDevices,
      clock,
    }),
  };
}

function player(preferences: {
  readonly engagement: boolean;
  readonly dailyCase: boolean;
  readonly promotionalEmail: boolean;
  readonly quiet: boolean;
  readonly timeZone?: string;
}): RegisteredPlayer {
  return {
    playerId: "player-1",
    kind: "registered",
    cognito: { provider: "cognito_user_pool", subject: "subject-1" },
    displayName: "Ananya",
    ageCategory: "18+",
    countryCode: "IN",
    emailVerified: true,
    status: "active",
    privacy: {
      worldLeaderboardVisibility: true,
      showRegisteredCountry: true,
      spoilerFreeShareCards: true,
    },
    aiHelper: { nudges: false, postCaseExplanation: false, strictSolo: false },
    notifications: {
      dailyCase: preferences.dailyCase,
      engagement: preferences.engagement,
      promotionalEmail: preferences.promotionalEmail,
      quietHours: {
        enabled: preferences.quiet,
        start: "22:00",
        end: "07:00",
        timeZone: preferences.timeZone ?? "UTC",
      },
    },
    mergedGuestSessionIds: [],
  };
}

function identity(subject: string): VerifiedPlayerIdentity {
  return { subject, emailVerified: true, email: null, originJti: "origin-a" };
}

function registration(
  pushToken: string,
  idempotencyKey = "register-device-1",
  platform: "android" | "ios" | "web" = "android",
  previousPushToken?: string,
) {
  return {
    platform,
    pushToken,
    idempotencyKey,
    ...(previousPushToken === undefined ? {} : { previousPushToken }),
  };
}

function stored(playerId: string, deliveryChannel: string) {
  return {
    playerId,
    tokenHash: "hash-shared-device",
    platform: "android" as const,
    deliveryChannel,
    updatedAt: "2026-06-01T12:00:00.000Z",
    previousTokenHash: null,
  };
}

function fixedClock(now: string): Clock {
  return { nowIso: () => now };
}

function recordingProviders(seen: string[]): PushProviders {
  return {
    expo: named(seen, "expo"),
    fcm: named(seen, "fcm"),
    apns: named(seen, "apns"),
    webPush: named(seen, "web"),
  };
}

function named(seen: string[], name: string): PushTransport {
  return {
    async send() {
      seen.push(name);
    },
  };
}

function namedProviders(transport: PushTransport): PushProviders {
  return { expo: transport, fcm: transport, apns: transport, webPush: transport };
}

function scriptedTransport(
  steps: Array<"transient" | "ok" | "permanent" | "invalid_token">,
  calls: string[],
): PushTransport {
  return {
    async send() {
      const step = steps.shift() ?? "ok";
      calls.push(step);
      if (step !== "ok") {
        throw new PushProviderError(step);
      }
    },
  };
}

function captureLogs(): { readonly values: string[]; restore(): void } {
  const values: string[] = [];
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    values.push(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  return {
    values,
    restore() {
      process.stdout.write = original;
    },
  };
}
