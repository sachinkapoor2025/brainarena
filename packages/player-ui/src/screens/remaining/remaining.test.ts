import { equal } from "node:assert/strict";
import { test } from "node:test";
import { achievementShelf } from "./achievement-preview.ts";
import {
  cancelDeletionPreview,
  requestDeletionPreview,
  viewDeletionPhase,
} from "./deletion-preview.ts";
import {
  leaderboardPath,
  leaderboardScoringReminder,
  selectLeaderboard,
} from "./leaderboard-preview.ts";
import {
  markAllNotificationsRead,
  markNotificationRead,
  promotionalOptIn,
  selectQuietHours,
  unreadCount,
  initialNotifications,
} from "./notifications-preview.ts";
import {
  attachmentError,
  sampleReportStatus,
  submitAppealPreview,
  submitReportPreview,
} from "./report-preview.ts";
import { previewDevices, previewPasswordChange, previewRevoke } from "./security-preview.ts";
import {
  nudgesVisible,
  settingsSaveResult,
  toggleAi,
  togglePrivacy,
  initialAiPreview,
  initialPrivacyPreview,
} from "./settings-preview.ts";
import { zoneAction, zoneDetail } from "./zone-detail.ts";

test("leaderboard scoring reminder states the bonus deduction", () => {
  equal(leaderboardScoringReminder.includes("−5 bonus points per extra miss"), true);
  equal(leaderboardScoringReminder.includes("+5 per extra miss"), false);
});

test("leaderboard screens do not list players or change a registered country", () => {
  const world = selectLeaderboard({ scope: "world", period: "season" });
  equal(world.kind, "unconfigured");
  equal(world.live, false);
  equal(world.updatesPlayerRank, false);
  equal(world.rows.length, 0);
  equal(world.changesRegisteredCountry, false);
  equal(leaderboardPath("country"), "/leaderboards/country");
  const country = selectLeaderboard({ scope: "country", period: "season" });
  equal(country.rows.length, 0);
  equal(country.changesRegisteredCountry, false);
  const allTime = selectLeaderboard({ scope: "world", period: "all-time" });
  equal(allTime.rows.length, 0);
  equal(allTime.reason.includes("lifetime ranking is not configured"), true);
});

test("achievement shelf is sample data and awards nothing", () => {
  equal(achievementShelf.kind, "development-preview");
  equal(achievementShelf.earned, false);
  equal(achievementShelf.items.length, 4);
  equal(
    achievementShelf.items.every(
      (item) => item.presentation === "locked" || item.presentation === "sample-open",
    ),
    true,
  );
});

test("profile settings toggles stay local", () => {
  const hidden = togglePrivacy(initialPrivacyPreview, "worldVisibility");
  equal(hidden.worldVisibility, false);
  equal(settingsSaveResult().persisted, false);
  equal(settingsSaveResult().serverChanged, false);
  const solo = toggleAi(initialAiPreview, "strictSolo");
  equal(nudgesVisible(solo), false);
  equal(nudgesVisible(initialAiPreview), true);
});

test("notification read state and quiet hours do not deliver anything", () => {
  equal(unreadCount(initialNotifications), 2);
  const one = markNotificationRead(initialNotifications, "daily");
  equal(unreadCount(one), 1);
  equal(unreadCount(markAllNotificationsRead(initialNotifications)), 0);
  const quiet = selectQuietHours("kolkata-night");
  equal(quiet.deliversNotifications, false);
  equal(quiet.persisted, false);
  equal(promotionalOptIn(true).mailSent, false);
});

test("security preview lists devices and does not revoke or change a password", () => {
  equal(previewDevices("phone")[0]?.current, true);
  equal(
    previewDevices("desktop").some((device) => device.detail.includes("preview")),
    true,
  );
  const revoke = previewRevoke("one");
  equal(revoke.revokedOnServer, false);
  equal(revoke.sessionsEnded, 0);
  equal(previewPasswordChange("", "x").ok, false);
  equal(previewPasswordChange("alpha", "beta").changed, false);
  equal(previewPasswordChange("alpha", "alpha").changed, false);
  equal(previewPasswordChange("alpha", "alpha").ok, true);
});

test("report validation blocks an empty form and never files a case", () => {
  const missing = submitReportPreview({ target: null, reason: null, explanation: "" });
  equal(missing.ok, false);
  equal(missing.sent, false);
  const filed = submitReportPreview({
    target: "idea",
    reason: "spam",
    explanation: "Repeated spam links in Idea Lab.",
  });
  equal(filed.ok, true);
  equal(filed.sent, false);
  equal(sampleReportStatus.filedByPlayer, false);
  equal(sampleReportStatus.outcomePromised, false);
});

test("appeal preview rejects a bad attachment and does not start a review", () => {
  equal(
    attachmentError([{ name: "huge.pdf", type: "application/pdf", bytes: 6 * 1024 * 1024 }]),
    "File exceeds 5 MB.",
  );
  equal(
    attachmentError([{ name: "clip.gif", type: "image/gif", bytes: 10 }]),
    "Allowed: JPEG, PNG, WebP, PDF.",
  );
  const empty = submitAppealPreview({ explanation: "  ", attachments: [] });
  equal(empty.ok, false);
  equal(empty.slaStarted, false);
  const ready = submitAppealPreview({
    explanation: "My bio only quoted a Mystery Zone clue.",
    attachments: [{ name: "note.pdf", type: "application/pdf", bytes: 1000 }],
  });
  equal(ready.ok, true);
  equal(ready.filed, false);
});

test("deletion confirmation is a preview and never removes an account", () => {
  equal(requestDeletionPreview({ phrase: "delete", password: "secret" }).ok, false);
  const pending = requestDeletionPreview({ phrase: "DELETE", password: "secret" });
  equal(pending.ok, true);
  equal(pending.deleted, false);
  equal(pending.phase, "pending");
  const cancelled = cancelDeletionPreview();
  equal(cancelled.phase, "cancelled");
  equal(cancelled.deleted, false);
  equal(viewDeletionPhase("expired").accountRemoved, false);
  equal(viewDeletionPhase("unavailable").deleted, false);
});

test("zone catalogues are empty until a challenge is published", () => {
  equal(zoneDetail("mystery").kind, "empty");
  equal(zoneDetail("mystery").rows.length, 0);
  equal(zoneDetail("funny").rows.length, 0);
  equal(zoneAction("mystery", "featured").startsChallenge, false);
  equal(zoneAction("mystery", "featured").path, null);
  equal(zoneAction("funny", "featured").startsChallenge, false);
  equal(zoneAction("idea-lab", "umbrella").path, null);
  equal(zoneAction("puzzle", "maze").startsChallenge, false);
  equal(zoneAction("what-if", "gravity").startsChallenge, false);
});
