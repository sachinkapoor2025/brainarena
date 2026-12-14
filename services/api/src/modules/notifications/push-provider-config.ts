const expoTokenPattern = /^\S{16,512}$/;
const fcmProjectPattern = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const apnsIdPattern = /^[A-Za-z0-9]{10}$/;
const bundlePattern = /^[A-Za-z][A-Za-z0-9.-]{2,199}$/;

export interface ExpoPushConfig {
  readonly accessToken: string;
}

export interface FcmPushConfig {
  readonly projectId: string;
  readonly clientEmail: string;
  readonly privateKey: string;
}

export interface ApnsPushConfig {
  readonly keyId: string;
  readonly teamId: string;
  readonly privateKey: string;
  readonly bundleId: string;
  readonly host: "https://api.push.apple.com" | "https://api.sandbox.push.apple.com";
}

export interface WebPushConfig {
  readonly publicKey: string;
  readonly privateKey: Uint8Array;
  readonly subject: string;
}

export interface PushProviderPresence {
  readonly expo: boolean;
  readonly fcm: boolean;
  readonly apns: boolean;
  readonly webPush: boolean;
}

/**
 * A provider is present only when every field it needs is valid. A partial
 * value does not count, and the raw values are not returned to logs.
 */
export function readPushProviderConfig(env: NodeJS.ProcessEnv): PushProviderPresence {
  return {
    expo: readExpoPushConfig(env) !== null,
    fcm: readFcmPushConfig(env) !== null,
    apns: readApnsPushConfig(env) !== null,
    webPush: readWebPushConfig(env) !== null,
  };
}

export function readExpoPushConfig(env: NodeJS.ProcessEnv): ExpoPushConfig | null {
  const accessToken = text(env.BRAINARENA_PUSH_EXPO_ACCESS_TOKEN);
  if (!expoTokenPattern.test(accessToken)) {
    return null;
  }
  return { accessToken };
}

export function readFcmPushConfig(env: NodeJS.ProcessEnv): FcmPushConfig | null {
  const projectId = text(env.BRAINARENA_PUSH_FCM_PROJECT_ID);
  const clientEmail = text(env.BRAINARENA_PUSH_FCM_CLIENT_EMAIL);
  const privateKey = pem(env.BRAINARENA_PUSH_FCM_PRIVATE_KEY);
  if (
    !fcmProjectPattern.test(projectId) ||
    !emailPattern.test(clientEmail) ||
    !privateKey.includes("PRIVATE KEY")
  ) {
    return null;
  }
  return { projectId, clientEmail, privateKey };
}

export function readApnsPushConfig(env: NodeJS.ProcessEnv): ApnsPushConfig | null {
  const keyId = text(env.BRAINARENA_PUSH_APNS_KEY_ID);
  const teamId = text(env.BRAINARENA_PUSH_APNS_TEAM_ID);
  const privateKey = pem(env.BRAINARENA_PUSH_APNS_PRIVATE_KEY);
  const bundleId = text(env.BRAINARENA_PUSH_APNS_BUNDLE_ID);
  const environment = text(env.BRAINARENA_PUSH_APNS_ENVIRONMENT);
  if (
    !apnsIdPattern.test(keyId) ||
    !apnsIdPattern.test(teamId) ||
    !privateKey.includes("PRIVATE KEY") ||
    !bundlePattern.test(bundleId)
  ) {
    return null;
  }
  if (environment === "") {
    return { keyId, teamId, privateKey, bundleId, host: "https://api.push.apple.com" };
  }
  if (environment === "production") {
    return { keyId, teamId, privateKey, bundleId, host: "https://api.push.apple.com" };
  }
  if (environment === "sandbox") {
    return { keyId, teamId, privateKey, bundleId, host: "https://api.sandbox.push.apple.com" };
  }
  return null;
}

export function readWebPushConfig(env: NodeJS.ProcessEnv): WebPushConfig | null {
  const publicKey = text(env.BRAINARENA_PUSH_WEB_PUBLIC_KEY);
  const privateKey = decode(text(env.BRAINARENA_PUSH_WEB_PRIVATE_KEY));
  const subject = text(env.BRAINARENA_PUSH_WEB_SUBJECT);
  const publicBytes = decode(publicKey);
  if (
    publicBytes === null ||
    publicBytes.length !== 65 ||
    publicBytes[0] !== 4 ||
    privateKey === null ||
    privateKey.length !== 32 ||
    !subjectAllowed(subject)
  ) {
    return null;
  }
  return { publicKey, privateKey, subject };
}

function subjectAllowed(subject: string): boolean {
  return /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(subject) || /^https:\/\/\S+$/u.test(subject);
}

function text(value: string | undefined): string {
  return value?.trim() ?? "";
}

function pem(value: string | undefined): string {
  const trimmed = text(value);
  return trimmed.includes("\\n") ? trimmed.replace(/\\n/g, "\n") : trimmed;
}

function decode(value: string): Uint8Array | null {
  if (value.length === 0 || /\s/u.test(value)) {
    return null;
  }
  try {
    const bytes = Buffer.from(value, "base64url");
    if (bytes.length === 0) {
      return null;
    }
    return bytes;
  } catch {
    return null;
  }
}
