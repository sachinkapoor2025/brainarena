import type { NotificationPreferences, PushCategory } from "@brainarena/shared-types";
import { deliversNotification } from "./quiet-hours.js";

export type PushDeliveryDecision = "deliver" | "suppressed" | "policy_unconfigured";

/**
 * Quiet hours are evaluated only when the stored label is `UTC`, because that
 * label is not a verified IANA zone and `deliversNotification` needs a minute
 * of day. Any other label is left unconfigured instead of guessing an offset.
 * `promotionalEmail` stays an email preference and does not opt a device in.
 * No push-consent field exists, so promotional push is never delivered. It is
 * `policy_unconfigured`, or `suppressed` when an enabled UTC quiet window
 * contains the current minute.
 * The daily case uses the engagement quiet-hours rule because that is the
 * existing lane for the daily case. Security ignores the window.
 */
export function decidePushDelivery(input: {
  readonly category: PushCategory;
  readonly preferences: NotificationPreferences;
  readonly utcMinuteOfDay: number | null;
}): PushDeliveryDecision {
  if (input.category === "security") {
    return "deliver";
  }
  if (input.category === "engagement" && !input.preferences.engagement) {
    return "suppressed";
  }
  if (input.category === "daily_case" && !input.preferences.dailyCase) {
    return "suppressed";
  }
  if (input.category === "promotional") {
    return promotionalDecision(input.preferences, input.utcMinuteOfDay);
  }
  return quietDecision(input.preferences, input.utcMinuteOfDay);
}

function promotionalDecision(
  preferences: NotificationPreferences,
  utcMinuteOfDay: number | null,
): PushDeliveryDecision {
  if (!preferences.quietHours.enabled) {
    return "policy_unconfigured";
  }
  if (preferences.quietHours.timeZone !== "UTC" || utcMinuteOfDay === null) {
    return "policy_unconfigured";
  }
  const allowed = deliversNotification({
    category: "promotional",
    quiet: preferences.quietHours,
    minuteOfDay: utcMinuteOfDay,
  });
  return allowed ? "policy_unconfigured" : "suppressed";
}

function quietDecision(
  preferences: NotificationPreferences,
  utcMinuteOfDay: number | null,
): PushDeliveryDecision {
  if (!preferences.quietHours.enabled) {
    return "deliver";
  }
  if (preferences.quietHours.timeZone !== "UTC" || utcMinuteOfDay === null) {
    return "policy_unconfigured";
  }
  return deliversNotification({
    category: "engagement",
    quiet: preferences.quietHours,
    minuteOfDay: utcMinuteOfDay,
  })
    ? "deliver"
    : "suppressed";
}

export function utcMinuteOfDay(iso: string): number | null {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  const date = new Date(parsed);
  return date.getUTCHours() * 60 + date.getUTCMinutes();
}
