import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createBrowserPushPermissionSource,
  createExpoPushPermissionSource,
  type BrowserPushHost,
  type ExpoNotificationClient,
  type ExpoPermissionResult,
} from "./push-permission-source.ts";
import { settlePushRegistration } from "./push-registration.ts";

const androidToken = "device-token-android-1111";
const iosToken = "ExponentPushToken[ios-device]";
const webKey = "AQIDBAUGBwgJCgsMDQ4PEA";

test("android and ios register only after a grant and do not prompt again after denial", async () => {
  const android = expoHarness({ status: "undetermined" }, { status: "granted" }, androidToken);
  const granted = await settlePushRegistration({
    authenticated: true,
    source: createExpoPushPermissionSource({
      platform: "android",
      notifications: android.client,
      projectId: null,
    }),
    register: async (body) => {
      android.registered.push(body.platform + ":" + body.pushToken);
      return { ok: true };
    },
  });
  assert.equal(granted.status, "registered");
  assert.deepEqual(android.registered, [`android:${androidToken}`]);
  assert.equal(android.calls.expo, 0);
  assert.equal(android.calls.device, 1);
  assert.equal(android.calls.request, 1);

  const deniedAndroid = expoHarness(
    { status: "undetermined" },
    { status: "denied", canAskAgain: false },
  );
  const source = createExpoPushPermissionSource({
    platform: "android",
    notifications: deniedAndroid.client,
    projectId: null,
  });
  const firstDenial = await settlePushRegistration({
    authenticated: false,
    source,
    register: async () => {
      deniedAndroid.registered.push("early");
      return { ok: true };
    },
  });
  assert.equal(firstDenial.status, "unauthenticated");
  assert.equal(deniedAndroid.calls.read, 0);
  assert.equal(deniedAndroid.calls.request, 0);
  const denied = await settlePushRegistration({
    authenticated: true,
    source,
    register: async () => {
      deniedAndroid.registered.push("late");
      return { ok: true };
    },
  });
  assert.equal(denied.status, "denied");
  const repeated = await source.permission();
  assert.equal(repeated, "denied");
  assert.equal(deniedAndroid.calls.request, 1);
  assert.equal(deniedAndroid.calls.device, 0);
  assert.deepEqual(deniedAndroid.registered, []);

  const ios = expoHarness({ status: "granted" }, { status: "granted" }, null, iosToken);
  const iosSource = createExpoPushPermissionSource({
    platform: "ios",
    notifications: ios.client,
    projectId: "project-id",
  });
  const iosDenied = await settlePushRegistration({
    authenticated: true,
    source: createExpoPushPermissionSource({
      platform: "ios",
      notifications: expoHarness(
        { status: "denied", canAskAgain: false },
        { status: "denied", canAskAgain: false },
      ).client,
      projectId: "project-id",
    }),
    register: async () => ({ ok: true }),
  });
  assert.equal(iosDenied.status, "denied");
  const iosGranted = await settlePushRegistration({
    authenticated: true,
    source: iosSource,
    register: async (body) => {
      ios.registered.push(body.platform + ":" + body.pushToken);
      return { ok: true };
    },
  });
  assert.equal(iosGranted.status, "registered");
  assert.deepEqual(ios.registered, [`ios:${iosToken}`]);
  assert.equal(ios.calls.device, 0);
  assert.equal(ios.calls.expo, 1);
  assert.equal(ios.calls.request, 0);
});

test("a missing native token or a rejected registration is not success and can be retried", async () => {
  const missing = expoHarness({ status: "granted" }, { status: "granted" }, null);
  const missingResult = await settlePushRegistration({
    authenticated: true,
    source: createExpoPushPermissionSource({
      platform: "android",
      notifications: missing.client,
      projectId: null,
    }),
    register: async () => {
      missing.registered.push("sent");
      return { ok: true };
    },
  });
  assert.equal(missingResult.status, "failed");
  assert.deepEqual(missing.registered, []);

  const thrown = expoHarness({ status: "granted" }, { status: "granted" }, null, iosToken, true);
  const thrownResult = await settlePushRegistration({
    authenticated: true,
    source: createExpoPushPermissionSource({
      platform: "ios",
      notifications: thrown.client,
      projectId: "project-id",
    }),
    register: async () => {
      thrown.registered.push("sent");
      return { ok: true };
    },
  });
  assert.equal(thrownResult.status, "failed");
  if (thrownResult.status === "failed") {
    assert.equal(thrownResult.message, "The device token was not issued.");
    assert.equal(thrownResult.message.includes(iosToken), false);
  }
  assert.deepEqual(thrown.registered, []);

  const failing = expoHarness({ status: "undetermined" }, { status: "granted" }, null, iosToken);
  const source = createExpoPushPermissionSource({
    platform: "ios",
    notifications: failing.client,
    projectId: "project-id",
  });
  let attempts = 0;
  const failed = await settlePushRegistration({
    authenticated: true,
    source,
    register: async () => {
      attempts += 1;
      return { ok: false, message: "The device was not stored." };
    },
  });
  assert.equal(failed.status, "failed");
  if (failed.status === "failed") {
    assert.equal(failed.message, "The device was not stored.");
  }
  const retried = await settlePushRegistration({
    authenticated: true,
    source,
    register: async (body) => {
      attempts += 1;
      failing.registered.push(body.pushToken);
      return { ok: true };
    },
  });
  assert.equal(retried.status, "registered");
  assert.equal(attempts, 2);
  assert.equal(failing.calls.request, 1);
  assert.deepEqual(failing.registered, [iosToken]);
});

test("web permission, unsupported browsers, missing tokens, and retries stay explicit", async () => {
  const deniedHost = webHost("denied");
  const signedOut = await settlePushRegistration({
    authenticated: false,
    source: createBrowserPushPermissionSource(deniedHost.host, webKey),
    register: async () => {
      deniedHost.registered.push("early");
      return { ok: true };
    },
  });
  assert.equal(signedOut.status, "unauthenticated");
  assert.equal(deniedHost.calls.request, 0);
  const denied = await settlePushRegistration({
    authenticated: true,
    source: createBrowserPushPermissionSource(deniedHost.host, webKey),
    register: async () => {
      deniedHost.registered.push("late");
      return { ok: true };
    },
  });
  assert.equal(denied.status, "denied");
  const deniedSource = createBrowserPushPermissionSource(deniedHost.host, webKey);
  assert.equal(await deniedSource.permission(), "denied");
  assert.equal(await deniedSource.permission(), "denied");
  assert.equal(deniedHost.calls.request, 0);
  assert.deepEqual(deniedHost.registered, []);
  const asked = webHost("default", { next: "denied" });
  const askedSource = createBrowserPushPermissionSource(asked.host, webKey);
  assert.equal(await askedSource.permission(), "denied");
  assert.equal(await askedSource.permission(), "denied");
  assert.equal(asked.calls.request, 1);

  const unsupported = webHost("default", { pushSupported: false });
  const unsupportedResult = await settlePushRegistration({
    authenticated: true,
    source: createBrowserPushPermissionSource(unsupported.host, webKey),
    register: async () => ({ ok: true }),
  });
  assert.equal(unsupportedResult.status, "unsupported");
  assert.equal(unsupported.calls.request, 0);
  assert.equal(unsupported.calls.subscribe, 0);

  const unconfigured = webHost("default");
  const unconfiguredResult = await settlePushRegistration({
    authenticated: true,
    source: createBrowserPushPermissionSource(unconfigured.host, null),
    register: async () => ({ ok: true }),
  });
  assert.equal(unconfiguredResult.status, "unsupported");
  assert.equal(unconfigured.calls.request, 0);
  assert.equal(unconfigured.calls.subscribe, 0);

  const missing = webHost("granted", { subscription: null });
  const missingResult = await settlePushRegistration({
    authenticated: true,
    source: createBrowserPushPermissionSource(missing.host, webKey),
    register: async () => {
      missing.registered.push("sent");
      return { ok: true };
    },
  });
  assert.equal(missingResult.status, "failed");
  assert.equal(missing.calls.subscribe, 1);
  assert.deepEqual(missing.registered, []);

  const granted = webHost("default", { next: "granted" });
  let attempts = 0;
  const source = createBrowserPushPermissionSource(granted.host, webKey);
  const failed = await settlePushRegistration({
    authenticated: true,
    source,
    register: async () => {
      attempts += 1;
      return { ok: false, message: "The device was not stored." };
    },
  });
  assert.equal(failed.status, "failed");
  const retried = await settlePushRegistration({
    authenticated: true,
    source,
    register: async (body) => {
      attempts += 1;
      granted.registered.push(body.pushToken);
      return { ok: true };
    },
  });
  assert.equal(retried.status, "registered");
  assert.equal(attempts, 2);
  assert.equal(granted.calls.request, 1);
  assert.equal(granted.registered[0]?.includes("https://push.example/device"), true);
  assert.equal(JSON.stringify(granted.registered).includes(webKey), false);
});

function expoHarness(
  current: ExpoPermissionResult,
  requested: ExpoPermissionResult,
  deviceToken: string | null = null,
  expoToken: string | null = null,
  throwExpo = false,
) {
  const calls = { read: 0, request: 0, expo: 0, device: 0 };
  const registered: string[] = [];
  const state = { current };
  const client: ExpoNotificationClient = {
    async getPermissionsAsync() {
      calls.read += 1;
      return state.current;
    },
    async requestPermissionsAsync() {
      calls.request += 1;
      state.current = requested;
      return requested;
    },
    async getExpoPushTokenAsync() {
      calls.expo += 1;
      if (throwExpo) {
        throw new Error(`secret ${iosToken}`);
      }
      return { data: expoToken };
    },
    async getDevicePushTokenAsync() {
      calls.device += 1;
      return { data: deviceToken };
    },
  };
  return { client, calls, registered };
}

function webHost(
  permission: "default" | "granted" | "denied",
  options: {
    readonly pushSupported?: boolean;
    readonly next?: "default" | "granted" | "denied";
    readonly subscription?: { readonly endpoint: string } | null;
  } = {},
) {
  const calls = { request: 0, subscribe: 0 };
  const registered: string[] = [];
  let current = permission;
  const host: BrowserPushHost = {
    pushSupported: options.pushSupported ?? true,
    notification: {
      get permission() {
        return current;
      },
      requestPermission() {
        calls.request += 1;
        current = options.next ?? current;
        return Promise.resolve(current);
      },
    },
    serviceWorker: {
      async getRegistration() {
        return {
          pushManager: {
            async subscribe() {
              calls.subscribe += 1;
              const subscription =
                options.subscription === undefined
                  ? { endpoint: "https://push.example/device" }
                  : options.subscription;
              if (subscription === null) {
                throw new Error(`secret ${webKey}`);
              }
              return { toJSON: () => subscription };
            },
          },
        };
      },
    },
  };
  return { host, calls, registered };
}
