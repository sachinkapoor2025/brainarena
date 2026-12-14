import type { LeaderboardQuery } from "@brainarena/shared-types";
import { PersistenceRejectedError } from "../../modules/persistence-error.js";

const keyPart = /^[A-Za-z0-9_.:@+-]{1,128}$/;

export function assertKeyPart(value: string, label: string): void {
  if (!keyPart.test(value)) {
    throw new PersistenceRejectedError(`The ${label} cannot be stored.`);
  }
}

export function guestKey(sessionId: string): { readonly pk: string; readonly sk: string } {
  assertKeyPart(sessionId, "guest id");
  return { pk: `GUEST#${sessionId}`, sk: "SESSION" };
}

export function credentialKey(hash: string): { readonly pk: string; readonly sk: string } {
  assertKeyPart(hash, "credential hash");
  return { pk: `CRED#${hash}`, sk: "HASH" };
}

export function playerKey(playerId: string): { readonly pk: string; readonly sk: string } {
  assertKeyPart(playerId, "player id");
  return { pk: `PLAYER#${playerId}`, sk: "PROFILE" };
}

export function progressionKey(ownerId: string): { readonly pk: string; readonly sk: string } {
  assertKeyPart(ownerId, "progression owner");
  if (ownerId.startsWith("guest:")) {
    const sessionId = ownerId.slice("guest:".length);
    assertKeyPart(sessionId, "guest id");
    return { pk: `GUEST#${sessionId}`, sk: "PROGRESS" };
  }
  return { pk: `PLAYER#${ownerId}`, sk: "PROGRESS" };
}

export function subjectKey(subject: string): { readonly pk: string; readonly sk: string } {
  assertKeyPart(subject, "Cognito subject");
  return { pk: `SUBJECT#${subject}`, sk: "LOCK" };
}

export function challengeKey(challengeId: string): { readonly pk: string; readonly sk: string } {
  assertKeyPart(challengeId, "challenge id");
  return { pk: `CHALLENGE#${challengeId}`, sk: "PUBLISHED" };
}

export function contentVersionKey(
  contentId: string,
  version: number,
): { readonly pk: string; readonly sk: string } {
  assertKeyPart(contentId, "content id");
  if (!Number.isSafeInteger(version) || version < 1 || version > 999999) {
    throw new PersistenceRejectedError("The content version cannot be stored.");
  }
  return { pk: `CONTENT#${contentId}`, sk: `VERSION#${String(version).padStart(6, "0")}` };
}

export function contentListKey(contentId: string): { readonly pk: string; readonly sk: string } {
  assertKeyPart(contentId, "content id");
  return { pk: "CONTENT#LIST", sk: `ITEM#${contentId}` };
}

export function answerKey(challengeId: string): { readonly pk: string; readonly sk: string } {
  assertKeyPart(challengeId, "challenge id");
  return { pk: `CHALLENGE#${challengeId}`, sk: "ANSWER" };
}

export function attemptKey(sessionId: string): { readonly pk: string; readonly sk: string } {
  assertKeyPart(sessionId, "attempt id");
  return { pk: `ATTEMPT#${sessionId}`, sk: "SESSION" };
}

export function awardKey(
  playerId: string,
  challengeId: string,
  version: number,
): { readonly pk: string; readonly sk: string } {
  assertKeyPart(playerId, "award owner");
  assertKeyPart(challengeId, "challenge id");
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new PersistenceRejectedError("The challenge version cannot be stored.");
  }
  return { pk: `AWARD#${playerId}#${challengeId}#${String(version)}`, sk: "AWARD" };
}

export function achievementKey(
  playerId: string,
  definitionId: string,
): { readonly pk: string; readonly sk: string } {
  assertKeyPart(playerId, "player id");
  assertKeyPart(definitionId, "achievement id");
  return { pk: `PLAYER#${playerId}`, sk: `ACH#${definitionId}` };
}

export function deviceKey(
  playerId: string,
  sessionId: string,
): { readonly pk: string; readonly sk: string } {
  assertKeyPart(playerId, "player id");
  assertKeyPart(sessionId, "device session id");
  return { pk: `PLAYER#${playerId}`, sk: `DEVICE#${sessionId}` };
}

export function notificationIntentKey(
  playerId: string,
  publicationKey: string,
): { readonly pk: string; readonly sk: string } {
  assertKeyPart(playerId, "player id");
  assertKeyPart(publicationKey, "notification intent");
  return { pk: `PLAYER#${playerId}`, sk: `NOTICE#${publicationKey}` };
}

export function reportKey(id: string): { readonly pk: string; readonly sk: string } {
  assertKeyPart(id, "report id");
  return { pk: `REPORT#${id}`, sk: "REPORT" };
}

export function playerReportKey(
  playerId: string,
  reportId: string,
): { readonly pk: string; readonly sk: string } {
  assertKeyPart(playerId, "player id");
  assertKeyPart(reportId, "report id");
  return { pk: `PLAYER#${playerId}`, sk: `REPORT#${reportId}` };
}

export function appealKey(
  playerId: string,
  decisionId: string,
): { readonly pk: string; readonly sk: string } {
  assertKeyPart(playerId, "player id");
  assertKeyPart(decisionId, "decision id");
  return { pk: `PLAYER#${playerId}`, sk: `APPEAL#${decisionId}` };
}

export function moderationReportQueueKey(reportId: string): {
  readonly pk: string;
  readonly sk: string;
} {
  assertKeyPart(reportId, "report id");
  return { pk: "MOD#REPORT", sk: `REPORT#${reportId}` };
}

export function moderationAppealQueueKey(appealId: string): {
  readonly pk: string;
  readonly sk: string;
} {
  assertKeyPart(appealId, "appeal id");
  return { pk: "MOD#APPEAL", sk: `APPEAL#${appealId}` };
}

export function playerAppealRefKey(
  playerId: string,
  appealId: string,
): { readonly pk: string; readonly sk: string } {
  assertKeyPart(playerId, "player id");
  assertKeyPart(appealId, "appeal id");
  return { pk: `PLAYER#${playerId}`, sk: `AREF#${appealId}` };
}

export function deletionKey(playerId: string): { readonly pk: string; readonly sk: string } {
  assertKeyPart(playerId, "player id");
  return { pk: `PLAYER#${playerId}`, sk: "DELETION" };
}

export function idempotencyKey(key: string): { readonly pk: string; readonly sk: string } {
  assertKeyPart(key, "idempotency key");
  return { pk: `IDEM#${key}`, sk: "KEY" };
}

export function pushDeviceKey(
  playerId: string,
  tokenHash: string,
): { readonly pk: string; readonly sk: string } {
  assertKeyPart(playerId, "player id");
  assertKeyPart(tokenHash, "push token hash");
  return { pk: `PLAYER#${playerId}`, sk: `PUSH#${tokenHash}` };
}

export function pushLockKey(tokenHash: string): { readonly pk: string; readonly sk: string } {
  assertKeyPart(tokenHash, "push token hash");
  return { pk: `PUSH#${tokenHash}`, sk: "LOCK" };
}

export function pushDeliveryKey(key: string): { readonly pk: string; readonly sk: string } {
  assertKeyPart(key, "push idempotency key");
  return { pk: `JOB#${key}`, sk: "PUSH" };
}

export function emailDeliveryKey(key: string): { readonly pk: string; readonly sk: string } {
  assertKeyPart(key, "email idempotency key");
  return { pk: `JOB#${key}`, sk: "STATE" };
}

export function auditKey(
  actorId: string,
  at: string,
  action: string,
  suffix: string,
): { readonly pk: string; readonly sk: string } {
  assertKeyPart(actorId, "actor id");
  assertKeyPart(suffix, "audit suffix");
  const stamp = at.replace(/[^0-9TZ]/g, "");
  const safeAction = action.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  return { pk: `AUDIT#${actorId}`, sk: `AT#${stamp}#${safeAction}#${suffix}` };
}

const scoreSpan = 1_000_000_000_000;

export function leaderboardKey(record: {
  readonly scope: LeaderboardQuery["scope"];
  readonly period: LeaderboardQuery["period"];
  readonly seasonId: string | null;
  readonly countryCode: string | null;
  readonly playerId: string;
  readonly points: number;
}): { readonly pk: string; readonly sk: string } {
  assertKeyPart(record.playerId, "player id");
  if (record.seasonId !== null) {
    assertKeyPart(record.seasonId, "season id");
  }
  if (record.countryCode !== null) {
    assertKeyPart(record.countryCode, "country code");
  }
  if (!Number.isSafeInteger(record.points) || record.points < 0 || record.points >= scoreSpan) {
    throw new PersistenceRejectedError("Ranking points are outside the stored range.");
  }
  const inverted = (scoreSpan - 1 - record.points).toString().padStart(12, "0");
  return {
    pk: leaderboardPartition(record),
    sk: `SCORE#${inverted}#${record.playerId}`,
  };
}

export function leaderboardPartition(query: LeaderboardQuery): string {
  const season = query.seasonId ?? "_";
  const country = query.countryCode ?? "_";
  if (query.seasonId !== null) {
    assertKeyPart(query.seasonId, "season id");
  }
  if (query.countryCode !== null) {
    assertKeyPart(query.countryCode, "country code");
  }
  return `BOARD#${query.scope}#${query.period}#${season}#${country}`;
}
