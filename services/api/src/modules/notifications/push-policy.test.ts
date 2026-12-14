import assert from "node:assert/strict";
import test from "node:test";
import type { NotificationPreferences } from "@brainarena/shared-types";
import { decidePushDelivery } from "./push-policy.js";

test("promotional push is never delivered without a push consent field", () => {
  for (const promotionalEmail of [true, false]) {
    for (const quiet of [true, false]) {
      for (const timeZone of ["UTC", "Asia/Kolkata"]) {
        for (const minute of [12 * 60, 23 * 60 + 30, null]) {
          const decision = decidePushDelivery({
            category: "promotional",
            preferences: preferences(promotionalEmail, quiet, timeZone),
            utcMinuteOfDay: minute,
          });
          assert.equal(decision === "deliver", false);
        }
      }
    }
  }
  const insideQuiet = decidePushDelivery({
    category: "promotional",
    preferences: preferences(true, true, "UTC"),
    utcMinuteOfDay: 23 * 60 + 30,
  });
  assert.equal(insideQuiet, "suppressed");
  const emailConsent = decidePushDelivery({
    category: "promotional",
    preferences: preferences(true, false, "UTC"),
    utcMinuteOfDay: 12 * 60,
  });
  assert.equal(emailConsent, "policy_unconfigured");
});

test("security push ignores disabled preferences and quiet hours", () => {
  const decision = decidePushDelivery({
    category: "security",
    preferences: preferences(false, true, "Asia/Kolkata"),
    utcMinuteOfDay: 23 * 60 + 30,
  });
  assert.equal(decision, "deliver");
  const engagement = decidePushDelivery({
    category: "engagement",
    preferences: {
      ...preferences(false, true, "UTC"),
      engagement: true,
    },
    utcMinuteOfDay: 23 * 60 + 30,
  });
  assert.equal(engagement, "suppressed");
});

function preferences(
  promotionalEmail: boolean,
  quiet: boolean,
  timeZone: string,
): NotificationPreferences {
  return {
    dailyCase: false,
    engagement: false,
    promotionalEmail,
    quietHours: { enabled: quiet, start: "22:00", end: "07:00", timeZone },
  };
}
