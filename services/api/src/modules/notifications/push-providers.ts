import type { PushPlatform } from "@brainarena/shared-types";

export type PushProviderId = "expo" | "fcm" | "apns" | "web_push";

export interface PushDeliveryMessage {
  readonly deliveryChannel: string;
  readonly title: string;
  readonly body: string;
}

export interface PushTransport {
  send(message: PushDeliveryMessage): Promise<void>;
}

export interface PushProviders {
  readonly expo: PushTransport | null;
  readonly fcm: PushTransport | null;
  readonly apns: PushTransport | null;
  readonly webPush: PushTransport | null;
}

export class PushProviderError extends Error {
  readonly kind: "transient" | "permanent" | "invalid_token";

  constructor(kind: "transient" | "permanent" | "invalid_token") {
    super(kind);
    this.name = "PushProviderError";
    this.kind = kind;
  }
}

export function selectPushProvider(
  platform: PushPlatform,
  deliveryChannel: string,
): PushProviderId | null {
  if (platform === "web") {
    return "web_push";
  }
  if (
    deliveryChannel.startsWith("ExponentPushToken[") ||
    deliveryChannel.startsWith("ExpoPushToken[")
  ) {
    return "expo";
  }
  if (platform === "android") {
    return "fcm";
  }
  if (platform === "ios") {
    return "apns";
  }
  return null;
}

export function providerTransport(
  providers: PushProviders,
  id: PushProviderId,
): PushTransport | null {
  if (id === "expo") {
    return providers.expo;
  }
  if (id === "fcm") {
    return providers.fcm;
  }
  if (id === "apns") {
    return providers.apns;
  }
  return providers.webPush;
}
