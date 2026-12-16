import assert from "node:assert/strict";
import test from "node:test";
import { challengeSessionPhases as enginePhases, scoreChallenge } from "@brainarena/game-engine";
import {
  challengeSessionPhases,
  playModes,
  playerApiContracts,
  scoringRuleVersion,
} from "@brainarena/shared-types";
import {
  answerSubmissionSchema,
  appealCreateSchema,
  deletionRequestSchema,
  guestSessionCreateSchema,
  idempotencySchema,
  playerProfileSchema,
  registrationBoundarySchema,
  scoreAwardSchema,
} from "@brainarena/shared-validation";
import { recordAudit } from "./modules/audit/record.js";
import { competitiveBoardEligible } from "./modules/leaderboards/eligibility.js";
import { deliversNotification } from "./modules/notifications/quiet-hours.js";
import { statusForError } from "./http/errors.js";

const requiredContracts = [
  "guest_session_create",
  "guest_session_get",
  "guest_progress_get",
  "auth_sign_up",
  "auth_confirm",
  "auth_sign_in",
  "auth_forgot_password",
  "auth_confirm_forgot_password",
  "auth_sign_out",
  "registration_boundary",
  "guest_merge",
  "profile_get",
  "profile_update",
  "challenge_list",
  "challenge_get",
  "session_create",
  "answer_submit",
  "hint_use",
  "solution_reveal",
  "session_complete",
  "progress_get",
  "achievements_get",
  "leaderboard_world",
  "leaderboard_country",
  "privacy_get",
  "privacy_update",
  "ai_preferences_get",
  "ai_preferences_update",
  "notifications_get",
  "notifications_update",
  "sessions_list",
  "sessions_current",
  "session_revoke",
  "report_create",
  "reports_list",
  "reports_get",
  "appeal_create",
  "appeals_list",
  "appeals_get",
  "deletion_request",
  "deletion_current",
  "deletion_cancel",
] as const;

const implementedContracts = new Set([
  "guest_session_create",
  "guest_session_get",
  "guest_progress_get",
  "auth_sign_up",
  "auth_confirm",
  "auth_sign_in",
  "auth_forgot_password",
  "auth_confirm_forgot_password",
  "auth_sign_out",
  "registration_boundary",
  "guest_merge",
  "profile_get",
  "profile_update",
  "challenge_list",
  "privacy_get",
  "privacy_update",
  "ai_preferences_get",
  "ai_preferences_update",
  "notifications_get",
  "notifications_update",
  "challenge_get",
  "session_create",
  "session_get",
  "answer_submit",
  "hint_use",
  "solution_reveal",
  "session_complete",
  "progress_get",
  "achievements_get",
  "leaderboard_world",
  "leaderboard_country",
  "deletion_request",
  "deletion_current",
  "deletion_cancel",
  "sessions_list",
  "sessions_current",
  "session_revoke",
  "report_create",
  "reports_list",
  "reports_get",
  "appeal_create",
  "appeals_list",
  "appeals_get",
]);

test("player contracts match the routes that have handlers", () => {
  assert.equal(playerApiContracts.length, 43);
  assert.equal(
    playerApiContracts.every(
      (contract) => contract.implemented === implementedContracts.has(contract.id),
    ),
    true,
  );
  for (const id of requiredContracts) {
    assert.equal(
      playerApiContracts.some((contract) => contract.id === id),
      true,
      id,
    );
  }
  assert.deepEqual([...challengeSessionPhases], [...enginePhases]);
  assert.deepEqual([...playModes], ["ranked", "replay", "practice"]);
});

test("request schemas reject client scores, dates of birth, and client SLA clocks", () => {
  const key = "idem-key-1";
  assert.equal(
    answerSubmissionSchema.safeParse({
      answerId: "suspect-1",
      idempotencyKey: key,
      finalScore: 100,
    }).success,
    false,
  );
  assert.equal(
    answerSubmissionSchema.safeParse({ answerId: "suspect-1", idempotencyKey: key, correct: true })
      .success,
    false,
  );
  assert.equal(idempotencySchema.safeParse({ idempotencyKey: key, points: 85 }).success, false);
  assert.equal(guestSessionCreateSchema.safeParse({ id: "client-guest" }).success, false);
  assert.equal(guestSessionCreateSchema.safeParse({}).success, true);
  assert.equal(
    registrationBoundarySchema.safeParse({
      displayName: "Ananya",
      ageCategory: "18+",
      countryCode: "IN",
      guestSessionId: null,
      idempotencyKey: key,
      dateOfBirth: "2000-01-01",
    }).success,
    false,
  );
  assert.equal(
    deletionRequestSchema.safeParse({
      confirmation: "DELETE",
      idempotencyKey: key,
      graceEndsAt: "2026-12-25T00:00:00.000Z",
    }).success,
    false,
  );
  assert.equal(
    deletionRequestSchema.safeParse({ confirmation: "delete", idempotencyKey: key }).success,
    false,
  );
  assert.equal(
    appealCreateSchema.safeParse({
      decisionId: "decision-1",
      explanation: "Please review this decision.",
      idempotencyKey: key,
      attachments: [],
      slaDueAt: "2026-01-04T00:00:00.000Z",
    }).success,
    false,
  );
});

test("the engine award matches the scoring-v1 response schema", () => {
  const scored = scoreChallenge({
    hintsUsed: 1,
    incorrectCount: 1,
    outcome: "solved",
    mode: "ranked",
    alreadyAwarded: false,
  });
  assert.equal(scored.ok, true);
  if (!scored.ok) {
    return;
  }
  assert.equal(scored.award.ruleVersion, scoringRuleVersion);
  assert.equal(scoreAwardSchema.safeParse(scored.award).success, true);
  assert.equal(scored.award.finalScore, 85);
});

test("profile responses omit private identity fields", () => {
  const profile = {
    playerId: "player-1",
    kind: "registered",
    displayName: "Ananya",
    ageCategory: "18+",
    countryCode: "IN",
    emailVerified: true,
    status: "active",
  };
  assert.equal(playerProfileSchema.safeParse(profile).success, true);
  assert.equal(
    playerProfileSchema.safeParse({ ...profile, dateOfBirth: "2000-01-01" }).success,
    false,
  );
  assert.equal(
    playerProfileSchema.safeParse({ ...profile, email: "player@example.com" }).success,
    false,
  );
});

test("competitive boards require a verified registered player", () => {
  assert.equal(competitiveBoardEligible({ kind: "guest", emailVerified: false }), false);
  assert.equal(competitiveBoardEligible({ kind: "registered", emailVerified: false }), false);
  assert.equal(competitiveBoardEligible({ kind: "registered", emailVerified: true }), true);
});

test("security mail ignores quiet hours", () => {
  const quiet = { enabled: true, start: "22:00", end: "08:00" };
  assert.equal(
    deliversNotification({ category: "promotional", quiet, minuteOfDay: 23 * 60 }),
    false,
  );
  assert.equal(deliversNotification({ category: "security", quiet, minuteOfDay: 23 * 60 }), true);
  assert.equal(deliversNotification({ category: "engagement", quiet, minuteOfDay: 12 * 60 }), true);
});

test("sensitive audit records require a server clock", () => {
  const rejected = recordAudit({
    action: "account_deletion_requested",
    actorId: "player-1",
    clock: { source: "client", at: "2026-01-01T00:00:00.000Z" },
  });
  assert.equal(rejected.ok, false);
  const recorded = recordAudit({
    action: "account_deletion_requested",
    actorId: "player-1",
    clock: { source: "server", at: "2026-01-01T00:00:00.000Z" },
  });
  assert.equal(recorded.ok, true);
  if (recorded.ok) {
    assert.equal(recorded.record.clockSource, "server");
  }
  assert.equal(statusForError("client_score_rejected"), 400);
  assert.equal(statusForError("duplicate_award"), 409);
  assert.equal(statusForError("not_found"), 404);
});
