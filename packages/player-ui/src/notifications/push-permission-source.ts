export interface ExpoPermissionResult {
  readonly status: string;
  readonly canAskAgain?: boolean;
}

export interface ExpoNotificationClient {
  getPermissionsAsync(): Promise<ExpoPermissionResult>;
  requestPermissionsAsync(): Promise<ExpoPermissionResult>;
  getExpoPushTokenAsync(options: {
    readonly projectId: string;
  }): Promise<{ readonly data: unknown }>;
  getDevicePushTokenAsync(): Promise<{ readonly data: unknown }>;
}

export interface BrowserNotification {
  readonly permission: "default" | "granted" | "denied";
  requestPermission(): Promise<"default" | "granted" | "denied">;
}

export interface BrowserPushSubscription {
  toJSON(): unknown;
}

export interface BrowserPushHost {
  readonly notification?: BrowserNotification;
  readonly serviceWorker?: {
    getRegistration(): Promise<
      | {
          readonly pushManager?: {
            subscribe(options: {
              readonly userVisibleOnly: boolean;
              readonly applicationServerKey: ArrayBuffer;
            }): Promise<BrowserPushSubscription>;
          };
        }
      | undefined
    >;
  };
  readonly pushSupported: boolean;
}

type PushPlatform = "android" | "ios" | "web";
type PushPermission = "granted" | "denied" | "unsupported";
type PlatformPermission = PushPermission | "undetermined";

interface DeviceRegistrationSource {
  permission(): Promise<PushPermission>;
  token(): Promise<string | null>;
  readonly platform: PushPlatform;
}

/**
 * Asks the platform at most once. A later read that is already denied does
 * not ask again. A dismissal that stays undetermined can be retried. The
 * token reader runs only when the caller asks, which is after a grant.
 */
export function createPushPermissionSource(input: {
  readonly platform: PushPlatform;
  readPermission(): Promise<PlatformPermission>;
  requestPermission(): Promise<PlatformPermission>;
  readToken(): Promise<string | null>;
}): DeviceRegistrationSource {
  let denied = false;
  return {
    platform: input.platform,
    async permission(): Promise<PushPermission> {
      if (denied) {
        return "denied";
      }
      const current = await input.readPermission();
      if (current === "denied") {
        denied = true;
        return "denied";
      }
      if (current === "granted" || current === "unsupported") {
        return current;
      }
      const next = await input.requestPermission();
      if (next === "granted" || next === "unsupported") {
        return next;
      }
      if (next === "denied") {
        denied = true;
        return "denied";
      }
      return "denied";
    },
    async token(): Promise<string | null> {
      const value = await input.readToken();
      if (value === null || value.trim().length === 0) {
        return null;
      }
      return value.trim();
    },
  };
}

export function createUnsupportedPushPermissionSource(
  platform: PushPlatform,
): DeviceRegistrationSource {
  return createPushPermissionSource({
    platform,
    readPermission: async () => "unsupported",
    requestPermission: async () => "unsupported",
    readToken: async () => null,
  });
}

/**
 * Android and iOS permission and token acquisition through Expo Notifications.
 * An empty project id skips the Expo push service. A device-token failure
 * becomes a missing token and is not logged.
 */
export function createExpoPushPermissionSource(input: {
  readonly platform: "android" | "ios";
  readonly notifications: ExpoNotificationClient;
  readonly projectId: string | null;
}): DeviceRegistrationSource {
  const projectId = input.projectId?.trim() ?? "";
  return createPushPermissionSource({
    platform: input.platform,
    readPermission: async () => mapPermission(await input.notifications.getPermissionsAsync()),
    requestPermission: async () =>
      mapPermission(await input.notifications.requestPermissionsAsync()),
    readToken: async () => {
      try {
        const result =
          projectId.length > 0
            ? await input.notifications.getExpoPushTokenAsync({ projectId })
            : await input.notifications.getDevicePushTokenAsync();
        return typeof result.data === "string" ? result.data : null;
      } catch {
        return null;
      }
    },
  });
}

/**
 * Web Push registration through the browser. Without Notification, service
 * workers, PushManager, or a public application key, the source is
 * unsupported and does not prompt or subscribe.
 */
export function createBrowserPushPermissionSource(
  host: BrowserPushHost,
  publicKey: string | null,
): DeviceRegistrationSource {
  const applicationServerKey = publicKey?.trim() ?? "";
  const configured = applicationServerKey.length > 0;
  return createPushPermissionSource({
    platform: "web",
    readPermission: async () => readWebPermission(host, configured),
    requestPermission: async () => requestWebPermission(host),
    readToken: async () => subscribeWebPush(host, applicationServerKey),
  });
}

function mapPermission(result: ExpoPermissionResult): PlatformPermission {
  if (result.status === "granted") {
    return "granted";
  }
  if (result.status === "denied" || result.canAskAgain === false) {
    return "denied";
  }
  return "undetermined";
}

function readWebPermission(host: BrowserPushHost, configured: boolean): PlatformPermission {
  if (
    !configured ||
    !host.pushSupported ||
    host.notification === undefined ||
    host.serviceWorker === undefined
  ) {
    return "unsupported";
  }
  if (host.notification.permission === "granted") {
    return "granted";
  }
  if (host.notification.permission === "denied") {
    return "denied";
  }
  return "undetermined";
}

async function requestWebPermission(host: BrowserPushHost): Promise<PlatformPermission> {
  if (host.notification === undefined) {
    return "unsupported";
  }
  try {
    const result = await host.notification.requestPermission();
    if (result === "granted" || result === "denied") {
      return result;
    }
    return "undetermined";
  } catch {
    return "undetermined";
  }
}

async function subscribeWebPush(host: BrowserPushHost, publicKey: string): Promise<string | null> {
  if (publicKey.length === 0 || host.serviceWorker === undefined) {
    return null;
  }
  const applicationServerKey = decodeApplicationServerKey(publicKey);
  if (applicationServerKey === null) {
    return null;
  }
  try {
    const registration = await host.serviceWorker.getRegistration();
    if (registration?.pushManager === undefined) {
      return null;
    }
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: copyBytes(applicationServerKey),
    });
    const encoded = JSON.stringify(subscription.toJSON());
    if (encoded.length < 8 || /\s/u.test(encoded)) {
      return null;
    }
    return encoded;
  } catch {
    return null;
  }
}

function copyBytes(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

function decodeApplicationServerKey(value: string): Uint8Array | null {
  try {
    const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
    const decode = (globalThis as { atob?: (value: string) => string }).atob;
    if (decode === undefined) {
      return null;
    }
    const binary = decode(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes.length > 0 ? bytes : null;
  } catch {
    return null;
  }
}
