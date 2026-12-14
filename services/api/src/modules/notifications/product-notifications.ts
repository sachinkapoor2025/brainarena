import type { EmailJob, PushNotificationJob } from "@brainarena/shared-types";
import { hashSecret } from "../clock.js";

/**
 * Product events that already exist. Unconfigured candidates stay here so a
 * caller cannot turn them into a job by passing a category string.
 */
export type ProductEvent =
  | {
      readonly kind: "profile_created";
      readonly created: boolean;
      readonly recover: boolean;
      readonly recipient: string | null;
      readonly displayName: string;
      readonly idempotencyKey: string;
      readonly jobId: string;
      readonly createdAt: string;
    }
  | {
      readonly kind: "device_session_created";
      readonly playerId: string;
      readonly publicationKey: string;
      readonly createdAt: string;
      readonly jobId: string;
    }
  | { readonly kind: "achievement_award" }
  | { readonly kind: "daily_assignment" }
  | { readonly kind: "password_change" }
  | { readonly kind: "promotional" }
  | { readonly kind: "guest" }
  | { readonly kind: "unpublished_challenge" }
  | { readonly kind: "engagement" };

export type MappedNotification =
  | { readonly channel: "email"; readonly job: EmailJob }
  | { readonly channel: "push"; readonly job: PushNotificationJob }
  | { readonly channel: "none"; readonly code: string };

export const newDeviceSummary = "A new sign-in session started for your account.";

/**
 * Stable queue key for one new device session. The session id is hashed and
 * is not part of the returned key.
 */
export function securityPublicationKey(playerId: string, sessionId: string): string {
  return `sec_${hashSecret(`${playerId}\n${sessionId}`).slice(0, 40)}`;
}

export function securityJobId(publicationKey: string): string {
  return `job_${hashSecret(`job\n${publicationKey}`).slice(0, 40)}`;
}

export function mapProductEvent(event: ProductEvent): MappedNotification {
  switch (event.kind) {
    case "profile_created":
      return mapProfile(event);
    case "device_session_created":
      return {
        channel: "push",
        job: {
          jobId: event.jobId,
          playerId: event.playerId,
          category: "security",
          templateId: "security_alert",
          templateData: { summary: newDeviceSummary },
          createdAt: event.createdAt,
          idempotencyKey: event.publicationKey,
        },
      };
    case "achievement_award":
      return { channel: "none", code: "achievement_unconfigured" };
    case "daily_assignment":
      return { channel: "none", code: "daily_unassigned" };
    case "password_change":
      return { channel: "none", code: "preview_only" };
    case "promotional":
      return { channel: "none", code: "promotional_unconfigured" };
    case "guest":
      return { channel: "none", code: "guest_not_permitted" };
    case "unpublished_challenge":
      return { channel: "none", code: "unpublished" };
    case "engagement":
      return { channel: "none", code: "engagement_unconfigured" };
    default:
      return { channel: "none", code: "unsupported" };
  }
}

function mapProfile(event: Extract<ProductEvent, { kind: "profile_created" }>): MappedNotification {
  if (!event.created && !event.recover) {
    return { channel: "none", code: "profile_not_created" };
  }
  if (event.recipient === null) {
    return { channel: "none", code: "recipient_unavailable" };
  }
  return {
    channel: "email",
    job: {
      jobId: event.jobId,
      recipient: event.recipient,
      templateId: "welcome",
      templateData: { displayName: event.displayName },
      createdAt: event.createdAt,
      idempotencyKey: event.idempotencyKey,
    },
  };
}
