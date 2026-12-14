import { createApnsPushTransport } from "./apns-push.js";
import { createExpoPushTransport } from "./expo-push.js";
import { createFcmPushTransport } from "./fcm-push.js";
import {
  createFetchProviderHttp,
  createHttp2ProviderHttp,
  type ProviderHttp,
} from "./provider-http.js";
import {
  readApnsPushConfig,
  readExpoPushConfig,
  readFcmPushConfig,
  readWebPushConfig,
} from "./push-provider-config.js";
import type { PushProviders, PushTransport } from "./push-providers.js";
import { createWebPushTransport } from "./web-push.js";

/**
 * Builds the provider clients whose settings are complete. An incomplete or
 * unreadable key becomes a null slot. No network connection is opened here.
 * Passing `http` replaces both fetch and HTTP/2, which is how tests stay offline.
 */
export function configuredPushProviders(
  env: NodeJS.ProcessEnv,
  http: ProviderHttp | null = null,
): PushProviders {
  const expo = readExpoPushConfig(env);
  const fcm = readFcmPushConfig(env);
  const apns = readApnsPushConfig(env);
  const webPush = readWebPushConfig(env);
  const fetchHttp = http ?? createFetchProviderHttp();
  const apnsHttp = http ?? createHttp2ProviderHttp();
  return {
    expo:
      expo === null
        ? null
        : build(() => createExpoPushTransport({ accessToken: expo.accessToken, http: fetchHttp })),
    fcm:
      fcm === null ? null : build(() => createFcmPushTransport({ config: fcm, http: fetchHttp })),
    apns:
      apns === null ? null : build(() => createApnsPushTransport({ config: apns, http: apnsHttp })),
    webPush:
      webPush === null
        ? null
        : build(() => createWebPushTransport({ config: webPush, http: fetchHttp })),
  };
}

function build(factory: () => PushTransport): PushTransport | null {
  try {
    return factory();
  } catch {
    return null;
  }
}
