import type {
  AccountState,
  AchievementAward,
  AuditRecord,
  GuestSession,
  IdempotencyRecord,
  PlayerDeviceSession,
  ContentSummary,
  ContentVersion,
  PlayerReport,
  PublishedChallenge,
  RankingRecord,
  RegisteredPlayer,
  StoredAppeal,
  StoredAward,
  StoredChallengeSession,
} from "@brainarena/shared-types";
import { contentStatuses, scoringRuleVersion, zoneSlugs } from "@brainarena/shared-types";
import {
  PersistenceConflictError,
  PersistenceRejectedError,
} from "../../modules/persistence-error.js";
import {
  isStoredProgression,
  type StoredProgression,
} from "../../modules/progression/progression.js";
import {
  defaultAiHelper,
  defaultNotificationPreferences,
} from "../../modules/players/account-lifecycle.js";
import {
  achievementKey,
  answerKey,
  appealKey,
  attemptKey,
  auditKey,
  awardKey,
  challengeKey,
  contentListKey,
  contentVersionKey,
  credentialKey,
  deletionKey,
  deviceKey,
  notificationIntentKey,
  guestKey,
  idempotencyKey,
  leaderboardKey,
  moderationAppealQueueKey,
  moderationReportQueueKey,
  playerAppealRefKey,
  playerKey,
  playerReportKey,
  progressionKey,
  reportKey,
  subjectKey,
} from "./keys.js";
import { deviceHousekeepingEpoch, guestHousekeepingEpoch } from "./ttl.js";

const secretNames = new Set([
  "secret",
  "password",
  "token",
  "authorization",
  "credential",
  "accesstoken",
  "refreshtoken",
  "guestcredential",
]);

export function assertNoSecrets(value: unknown): void {
  walkSecrets(value, 0);
}

function walkSecrets(value: unknown, depth: number): void {
  if (depth > 8 || value === null || typeof value !== "object") {
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      walkSecrets(entry, depth + 1);
    }
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (secretNames.has(key.toLowerCase())) {
      throw new PersistenceRejectedError("A stored record contained a secret field.");
    }
    walkSecrets(entry, depth + 1);
  }
}

export function revisionOf(item: Readonly<Record<string, unknown>> | null): number {
  if (item === null || typeof item.revision !== "number" || !Number.isInteger(item.revision)) {
    return 0;
  }
  return item.revision;
}

export function toGuestItem(session: GuestSession, revision: number): Record<string, unknown> {
  const key = guestKey(session.id);
  const ttl = guestHousekeepingEpoch(session.lastActivityAt);
  const item: Record<string, unknown> = {
    ...key,
    entity: "guest",
    revision,
    mergeTarget: session.mergedIntoPlayerId ?? "",
    status: session.status,
    doc: session,
  };
  if (ttl !== null) {
    item.ttl = ttl;
  }
  assertNoSecrets(item);
  return item;
}

export function readGuest(item: Readonly<Record<string, unknown>>): GuestSession {
  const session = item.doc;
  if (!isGuest(session) || session.id !== idFrom(item.pk, "GUEST#")) {
    throw new PersistenceRejectedError("Stored guest session is not valid.");
  }
  return session;
}

export function toCredentialItem(hash: string, guestId: string): Record<string, unknown> {
  return {
    ...credentialKey(hash),
    entity: "credential",
    guestId,
  };
}

export function toPlayerItem(player: RegisteredPlayer, revision: number): Record<string, unknown> {
  if (player.status === "deleted") {
    throw new PersistenceConflictError("deletion_finalized_blocked");
  }
  const item = {
    ...playerKey(player.playerId),
    entity: "player",
    revision,
    cognitoSubject: player.cognito.subject,
    playerId: player.playerId,
    status: player.status,
    doc: player,
  };
  assertNoSecrets(item);
  return item;
}

export function toSubjectItem(subject: string, playerId: string): Record<string, unknown> {
  return {
    ...subjectKey(subject),
    entity: "subject_lock",
    playerId,
  };
}

export function readPlayer(item: Readonly<Record<string, unknown>>): RegisteredPlayer {
  const player = item.doc;
  if (!isPlayer(player) || player.playerId !== item.playerId) {
    throw new PersistenceRejectedError("Stored player is not valid.");
  }
  return {
    ...player,
    aiHelper: storedAiHelper(player.aiHelper),
    notifications: storedNotifications(player.notifications),
    mergedGuestSessionIds: storedGuestLinks(player.mergedGuestSessionIds),
  };
}

export function toContentVersionItem(
  version: ContentVersion,
  revision: number,
): Record<string, unknown> {
  const item = {
    ...contentVersionKey(version.id, version.version),
    entity: "content-version",
    revision,
    status: version.status,
    doc: version,
  };
  assertNoSecrets(item);
  return item;
}

export function toContentSummaryItem(
  version: ContentVersion,
  revision: number,
): Record<string, unknown> {
  const summary: ContentSummary = {
    id: version.id,
    version: version.version,
    zone: version.zone,
    title: version.title,
    status: version.status,
    reviewDecision: version.review?.decision ?? null,
    authorId: version.authorId,
    updatedAt: version.updatedAt,
  };
  const item = {
    ...contentListKey(version.id),
    entity: "content-summary",
    revision,
    status: version.status,
    doc: summary,
  };
  assertNoSecrets(item);
  return item;
}

export function readContentVersion(item: Readonly<Record<string, unknown>>): {
  readonly version: ContentVersion;
  readonly revision: number;
} {
  const version = item.doc;
  const revision = revisionOf(item);
  if (!isContentVersion(version) || revision < 1 || item.status !== version.status) {
    throw new PersistenceRejectedError("Stored content is not valid.");
  }
  return { version, revision };
}

export function readContentSummary(item: Readonly<Record<string, unknown>>): ContentSummary {
  const summary = item.doc;
  if (!isContentSummary(summary) || item.status !== summary.status) {
    throw new PersistenceRejectedError("Stored content is not valid.");
  }
  return summary;
}

export function toChallengeItem(challenge: PublishedChallenge): Record<string, unknown> {
  return {
    ...challengeKey(challenge.id),
    entity: "challenge",
    version: challenge.version,
    doc: challenge,
  };
}

export function toAnswerItem(challengeId: string, answerId: string): Record<string, unknown> {
  return { ...answerKey(challengeId), entity: "answer", answerId };
}

export function readChallenge(item: Readonly<Record<string, unknown>>): PublishedChallenge {
  const challenge = item.doc;
  if (!isChallenge(challenge)) {
    throw new PersistenceRejectedError("Stored challenge is not valid.");
  }
  return challenge;
}

export function toAttemptItem(
  session: StoredChallengeSession,
  revision: number,
): Record<string, unknown> {
  const item = { ...attemptKey(session.id), entity: "attempt", revision, doc: session };
  assertNoSecrets(item);
  return item;
}

export function readAttempt(item: Readonly<Record<string, unknown>>): StoredChallengeSession {
  const session = item.doc;
  if (!isAttempt(session) || session.id !== idFrom(item.pk, "ATTEMPT#")) {
    throw new PersistenceRejectedError("Stored challenge session is not valid.");
  }
  return session;
}

export function sameAttemptState(
  left: StoredChallengeSession | null,
  right: StoredChallengeSession | null,
): boolean {
  if (left === null || right === null) {
    return left === right;
  }
  const sameOwner =
    left.owner.kind === right.owner.kind &&
    (left.owner.kind === "guest"
      ? right.owner.kind === "guest" && left.owner.sessionId === right.owner.sessionId
      : right.owner.kind === "player" && left.owner.playerId === right.owner.playerId);
  return (
    sameOwner &&
    left.id === right.id &&
    left.challengeId === right.challengeId &&
    left.challengeVersion === right.challengeVersion &&
    left.phase === right.phase &&
    left.mode === right.mode &&
    left.hintsUsed === right.hintsUsed &&
    left.incorrectCount === right.incorrectCount &&
    left.submissionLocked === right.submissionLocked &&
    (left.stageIndex ?? 0) === (right.stageIndex ?? 0) &&
    left.startedAt === right.startedAt
  );
}

export function assertRankedAward(award: StoredAward): void {
  const score = award.award;
  if (
    score.ruleVersion !== scoringRuleVersion ||
    score.reason !== "ranked_solve" ||
    score.eligible !== true ||
    !Number.isInteger(score.finalScore) ||
    score.finalScore <= 0
  ) {
    throw new PersistenceConflictError("award_rejected");
  }
}

export function sameAward(left: StoredAward, right: StoredAward): boolean {
  return (
    left.playerId === right.playerId &&
    left.challengeId === right.challengeId &&
    left.challengeVersion === right.challengeVersion &&
    left.award.finalScore === right.award.finalScore &&
    left.award.ruleVersion === right.award.ruleVersion &&
    left.award.reason === right.award.reason &&
    left.award.eligible === right.award.eligible
  );
}

export function toAwardItem(award: StoredAward): Record<string, unknown> {
  assertRankedAward(award);
  const item = {
    ...awardKey(award.playerId, award.challengeId, award.challengeVersion),
    entity: "award",
    finalScore: award.award.finalScore,
    ruleVersion: award.award.ruleVersion,
    reason: award.award.reason,
    doc: award,
  };
  assertNoSecrets(item);
  return item;
}

export function readAward(item: Readonly<Record<string, unknown>>): StoredAward {
  const award = item.doc;
  if (!isAward(award)) {
    throw new PersistenceRejectedError("Stored award is not valid.");
  }
  return award;
}

export function toProgressionItem(
  stored: StoredProgression,
  revision: number,
): Record<string, unknown> {
  if (!isStoredProgression(stored)) {
    throw new PersistenceRejectedError("Stored progression is not valid.");
  }
  const item = {
    ...progressionKey(stored.ownerId),
    entity: "progression",
    revision,
    ownerId: stored.ownerId,
    doc: stored,
  };
  assertNoSecrets(item);
  return item;
}

export function readProgression(item: Readonly<Record<string, unknown>>): StoredProgression {
  const stored = item.doc;
  if (!isStoredProgression(stored) || stored.ownerId !== item.ownerId) {
    throw new PersistenceRejectedError("Stored progression is not valid.");
  }
  return stored;
}

export function toAchievementItem(
  award: AchievementAward,
  revision: number,
): Record<string, unknown> {
  return {
    ...achievementKey(award.playerId, award.definitionId),
    entity: "achievement",
    revision,
    doc: award,
  };
}

export function readAchievement(item: Readonly<Record<string, unknown>>): AchievementAward {
  const award = item.doc;
  if (!isAchievement(award)) {
    throw new PersistenceRejectedError("Stored achievement is not valid.");
  }
  return award;
}

export function toNotificationIntentItem(input: {
  readonly playerId: string;
  readonly publicationKey: string;
  readonly createdAt: string;
  readonly status: "pending" | "queued";
}): Record<string, unknown> {
  const item = {
    ...notificationIntentKey(input.playerId, input.publicationKey),
    entity: "notification_intent",
    playerId: input.playerId,
    publicationKey: input.publicationKey,
    channel: "push",
    templateId: "security_alert",
    status: input.status,
    createdAt: input.createdAt,
  };
  assertNoSecrets(item);
  return item;
}

export function toDeviceItem(
  session: PlayerDeviceSession,
  revision: number,
): Record<string, unknown> {
  const ttl = deviceHousekeepingEpoch(session.absoluteExpiresAt);
  const item: Record<string, unknown> = {
    ...deviceKey(session.playerId, session.id),
    entity: "device",
    revision,
    playerId: session.playerId,
    doc: session,
  };
  if (session.revokedAt !== null) {
    item.revokedAt = session.revokedAt;
  }
  if (ttl !== null) {
    item.ttl = ttl;
  }
  assertNoSecrets(item);
  return item;
}

export function readDevice(item: Readonly<Record<string, unknown>>): PlayerDeviceSession {
  const session = item.doc;
  if (!isDevice(session)) {
    throw new PersistenceRejectedError("Stored device session is not valid.");
  }
  return session;
}

export function toReportItem(report: PlayerReport, revision: number): Record<string, unknown> {
  const item = {
    ...reportKey(report.id),
    entity: "report",
    revision,
    playerId: report.playerId,
    status: report.status,
    doc: report,
  };
  assertNoSecrets(item);
  return item;
}

export function toPlayerReportItem(
  report: PlayerReport,
  revision: number,
): Record<string, unknown> {
  const item = {
    ...playerReportKey(report.playerId, report.id),
    entity: "report",
    revision,
    playerId: report.playerId,
    status: report.status,
    doc: report,
  };
  assertNoSecrets(item);
  return item;
}

export function toModerationReportItem(
  report: PlayerReport,
  revision: number,
): Record<string, unknown> {
  const item = {
    ...moderationReportQueueKey(report.id),
    entity: "report",
    revision,
    playerId: report.playerId,
    status: report.status,
    doc: report,
  };
  assertNoSecrets(item);
  return item;
}

export function readReport(item: Readonly<Record<string, unknown>>): PlayerReport {
  const report = item.doc;
  if (!isReport(report)) {
    throw new PersistenceRejectedError("Stored report is not valid.");
  }
  return report;
}

export function toAppealItem(appeal: StoredAppeal, revision: number): Record<string, unknown> {
  const item = {
    ...appealKey(appeal.playerId, appeal.decisionId),
    entity: "appeal",
    revision,
    playerId: appeal.playerId,
    status: appeal.status,
    doc: appeal,
  };
  assertNoSecrets(item);
  return item;
}

export function toAppealRefItem(appeal: StoredAppeal, revision: number): Record<string, unknown> {
  const item = {
    ...playerAppealRefKey(appeal.playerId, appeal.id),
    entity: "appeal",
    revision,
    playerId: appeal.playerId,
    status: appeal.status,
    doc: appeal,
  };
  assertNoSecrets(item);
  return item;
}

export function toModerationAppealItem(
  appeal: StoredAppeal,
  revision: number,
): Record<string, unknown> {
  const item = {
    ...moderationAppealQueueKey(appeal.id),
    entity: "appeal",
    revision,
    playerId: appeal.playerId,
    status: appeal.status,
    doc: appeal,
  };
  assertNoSecrets(item);
  return item;
}

export function readAppeal(item: Readonly<Record<string, unknown>>): StoredAppeal {
  const appeal = item.doc;
  if (!isAppeal(appeal)) {
    throw new PersistenceRejectedError("Stored appeal is not valid.");
  }
  return appeal;
}

export function toDeletionItem(
  playerId: string,
  state: AccountState,
  revision: number,
): Record<string, unknown> {
  if (state.status === "deleted") {
    throw new PersistenceConflictError("deletion_finalized_blocked");
  }
  return {
    ...deletionKey(playerId),
    entity: "deletion",
    revision,
    status: state.status,
    graceEndsAt: state.graceEndsAt ?? "",
    doc: state,
  };
}

export function readDeletion(item: Readonly<Record<string, unknown>>): AccountState {
  const state = item.doc;
  if (!isAccount(state)) {
    throw new PersistenceRejectedError("Stored deletion state is not valid.");
  }
  return state;
}

export function sameDeletion(left: AccountState, right: AccountState): boolean {
  return (
    left.status === right.status &&
    left.graceEndsAt === right.graceEndsAt &&
    left.publicProfileVisible === right.publicProfileVisible &&
    left.sessionsRevoked === right.sessionsRevoked
  );
}

export function toIdempotencyItem(record: IdempotencyRecord): Record<string, unknown> {
  return {
    ...idempotencyKey(record.key),
    entity: "idempotency",
    operation: record.operation,
    requestHash: record.requestHash,
    doc: record,
  };
}

export function readIdempotency(item: Readonly<Record<string, unknown>>): IdempotencyRecord {
  const record = item.doc;
  if (!isIdempotency(record)) {
    throw new PersistenceRejectedError("Stored idempotency record is not valid.");
  }
  return record;
}

export function toAuditItem(record: AuditRecord, suffix: string): Record<string, unknown> {
  const item = {
    ...auditKey(record.actorId, record.at, record.action, suffix),
    entity: "audit",
    doc: record,
  };
  assertNoSecrets(item);
  return item;
}

export function toRankingItem(record: RankingRecord): Record<string, unknown> {
  return { ...leaderboardKey(record), entity: "ranking", doc: record };
}

export function readRanking(item: Readonly<Record<string, unknown>>): RankingRecord {
  const record = item.doc;
  if (!isRanking(record)) {
    throw new PersistenceRejectedError("Stored ranking is not valid.");
  }
  return record;
}

function idFrom(pk: unknown, prefix: string): string {
  return typeof pk === "string" && pk.startsWith(prefix) ? pk.slice(prefix.length) : "";
}

function isGuest(value: unknown): value is GuestSession {
  if (!isRecord(value)) {
    return false;
  }
  return (
    value.kind === "server-issued" &&
    typeof value.id === "string" &&
    (value.status === "active" || value.status === "expired" || value.status === "merged") &&
    (value.mergedIntoPlayerId === null || typeof value.mergedIntoPlayerId === "string") &&
    isRecord(value.progress) &&
    isRecord(value.merge)
  );
}

function isPlayer(value: unknown): value is RegisteredPlayer {
  if (!isRecord(value)) {
    return false;
  }
  return (
    value.kind === "registered" &&
    typeof value.playerId === "string" &&
    typeof value.displayName === "string" &&
    isRecord(value.cognito) &&
    value.cognito.provider === "cognito_user_pool" &&
    typeof value.cognito.subject === "string" &&
    isRecord(value.privacy)
  );
}

function storedGuestLinks(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

function storedAiHelper(value: unknown): RegisteredPlayer["aiHelper"] {
  const base = defaultAiHelper();
  if (value === undefined) {
    return base;
  }
  if (!isRecord(value)) {
    throw new PersistenceRejectedError("Stored player is not valid.");
  }
  return {
    nudges: storedBoolean(value, "nudges", base.nudges),
    postCaseExplanation: storedBoolean(value, "postCaseExplanation", base.postCaseExplanation),
    strictSolo: storedBoolean(value, "strictSolo", base.strictSolo),
  };
}

function storedNotifications(value: unknown): RegisteredPlayer["notifications"] {
  const base = defaultNotificationPreferences();
  if (value === undefined) {
    return base;
  }
  if (!isRecord(value)) {
    throw new PersistenceRejectedError("Stored player is not valid.");
  }
  const quiet = value.quietHours;
  return {
    dailyCase: storedBoolean(value, "dailyCase", base.dailyCase),
    engagement: storedBoolean(value, "engagement", base.engagement),
    promotionalEmail: storedBoolean(value, "promotionalEmail", base.promotionalEmail),
    quietHours:
      quiet === undefined
        ? base.quietHours
        : {
            enabled: storedQuietBoolean(quiet, "enabled", base.quietHours.enabled),
            start: storedQuietString(quiet, "start", base.quietHours.start),
            end: storedQuietString(quiet, "end", base.quietHours.end),
            timeZone: storedQuietString(quiet, "timeZone", base.quietHours.timeZone),
          },
  };
}

function storedBoolean(
  source: Readonly<Record<string, unknown>>,
  key: string,
  fallback: boolean,
): boolean {
  if (!Object.hasOwn(source, key)) {
    return fallback;
  }
  const value = source[key];
  if (typeof value !== "boolean") {
    throw new PersistenceRejectedError("Stored player is not valid.");
  }
  return value;
}

function storedQuietBoolean(value: unknown, key: string, fallback: boolean): boolean {
  if (!isRecord(value)) {
    throw new PersistenceRejectedError("Stored player is not valid.");
  }
  return storedBoolean(value, key, fallback);
}

function storedQuietString(value: unknown, key: string, fallback: string): string {
  if (!isRecord(value)) {
    throw new PersistenceRejectedError("Stored player is not valid.");
  }
  if (!Object.hasOwn(value, key)) {
    return fallback;
  }
  const stored = value[key];
  if (typeof stored !== "string") {
    throw new PersistenceRejectedError("Stored player is not valid.");
  }
  return stored;
}

function isContentVersion(value: unknown): value is ContentVersion {
  if (!isRecord(value)) {
    return false;
  }
  const status = value.status;
  const zone = value.zone;
  return (
    typeof value.id === "string" &&
    typeof value.version === "number" &&
    typeof value.title === "string" &&
    typeof value.answerId === "string" &&
    typeof value.authorId === "string" &&
    typeof status === "string" &&
    contentStatuses.includes(status as (typeof contentStatuses)[number]) &&
    typeof zone === "string" &&
    zoneSlugs.includes(zone as (typeof zoneSlugs)[number]) &&
    (value.review === null || isContentReview(value.review)) &&
    validPlayableContent(value)
  );
}

function isContentSummary(value: unknown): value is ContentSummary {
  if (!isRecord(value) || "answerId" in value) {
    return false;
  }
  const status = value.status;
  const zone = value.zone;
  return (
    typeof value.id === "string" &&
    typeof value.version === "number" &&
    typeof value.title === "string" &&
    typeof value.authorId === "string" &&
    typeof status === "string" &&
    contentStatuses.includes(status as (typeof contentStatuses)[number]) &&
    typeof zone === "string" &&
    zoneSlugs.includes(zone as (typeof zoneSlugs)[number]) &&
    (value.reviewDecision === null ||
      value.reviewDecision === "approved" ||
      value.reviewDecision === "rejected")
  );
}

function isContentReview(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }
  return (
    (value.decision === "approved" || value.decision === "rejected") &&
    typeof value.reviewerId === "string" &&
    typeof value.reason === "string" &&
    typeof value.at === "string"
  );
}

function isChallenge(value: unknown): value is PublishedChallenge {
  if (!isRecord(value)) {
    return false;
  }
  if ("answerId" in value || "explanation" in value || "hints" in value || "order" in value) {
    return false;
  }
  const mechanics = ["choice", "sequence", "staged", "visual"].filter((key) => key in value);
  if (mechanics.length > 1) {
    return false;
  }
  return (
    value.publication === "published" &&
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    (!("choice" in value) || isPublicChoice(value.choice)) &&
    (!("sequence" in value) || isPublicSequence(value.sequence)) &&
    (!("staged" in value) || isPublicStaged(value.staged)) &&
    (!("visual" in value) || isPublicVisual(value.visual))
  );
}

function validPlayableContent(value: Record<string, unknown>): boolean {
  if (value.mechanic === undefined) {
    return (
      value.prompt === undefined &&
      value.instructions === undefined &&
      value.options === undefined &&
      value.items === undefined &&
      value.order === undefined &&
      value.stages === undefined &&
      value.category === undefined &&
      value.asset === undefined &&
      value.explanation === undefined &&
      value.hints === undefined
    );
  }
  if (value.mechanic === "sequence") {
    return validSequenceContent(value) && value.category === undefined && value.asset === undefined;
  }
  if (value.mechanic === "staged") {
    return validStagedContent(value) && value.category === undefined && value.asset === undefined;
  }
  if (value.mechanic === "visual") {
    return validVisualContent(value);
  }
  if (
    value.mechanic !== "choice" ||
    value.items !== undefined ||
    value.order !== undefined ||
    value.stages !== undefined ||
    value.category !== undefined ||
    value.asset !== undefined ||
    value.instructions !== undefined ||
    typeof value.prompt !== "string" ||
    value.prompt.length === 0
  ) {
    return false;
  }
  if (typeof value.explanation !== "string" || value.explanation.length === 0) {
    return false;
  }
  if (!Array.isArray(value.options) || value.options.length < 2) {
    return false;
  }
  const ids: string[] = [];
  for (const option of value.options) {
    if (!isLabeledItem(option)) {
      return false;
    }
    ids.push(option.id);
  }
  if (new Set(ids).size !== ids.length || !ids.includes(String(value.answerId))) {
    return false;
  }
  return validHints(value.hints);
}

function validSequenceContent(value: Record<string, unknown>): boolean {
  if (
    value.options !== undefined ||
    typeof value.prompt !== "string" ||
    value.prompt.length === 0 ||
    typeof value.explanation !== "string" ||
    value.explanation.length === 0
  ) {
    return false;
  }
  if (
    value.instructions !== undefined &&
    (typeof value.instructions !== "string" || value.instructions.length === 0)
  ) {
    return false;
  }
  if (value.stages !== undefined) {
    return false;
  }
  if (!Array.isArray(value.items) || value.items.length < 2 || !Array.isArray(value.order)) {
    return false;
  }
  const ids: string[] = [];
  for (const item of value.items) {
    if (!isLabeledItem(item)) {
      return false;
    }
    ids.push(item.id);
  }
  if (new Set(ids).size !== ids.length || !sameMembers(ids, value.order)) {
    return false;
  }
  return validHints(value.hints);
}

function isLabeledItem(value: unknown): value is { id: string; label: string } {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    typeof value.label === "string" &&
    value.label.length > 0
  );
}

function sameMembers(ids: readonly string[], order: readonly unknown[]): boolean {
  if (ids.length !== order.length) {
    return false;
  }
  const seen = new Set<string>();
  for (const id of order) {
    if (typeof id !== "string" || !ids.includes(id) || seen.has(id)) {
      return false;
    }
    seen.add(id);
  }
  return seen.size === ids.length;
}

function validHints(value: unknown): boolean {
  if (value === undefined) {
    return true;
  }
  return (
    Array.isArray(value) &&
    value.length <= 2 &&
    value.every((hint) => typeof hint === "string" && hint.length > 0)
  );
}

function validStagedContent(value: Record<string, unknown>): boolean {
  if (
    value.options !== undefined ||
    value.items !== undefined ||
    value.order !== undefined ||
    value.instructions !== undefined ||
    value.hints !== undefined ||
    typeof value.prompt !== "string" ||
    value.prompt.length === 0 ||
    typeof value.explanation !== "string" ||
    value.explanation.length === 0 ||
    !Array.isArray(value.stages) ||
    value.stages.length < 3 ||
    value.stages.length > 8
  ) {
    return false;
  }
  const stageIds = new Set<string>();
  const optionIds = new Set<string>();
  for (const stage of value.stages) {
    if (!isRecord(stage) || typeof stage.id !== "string" || stage.id.length === 0) {
      return false;
    }
    if (stageIds.has(stage.id) || typeof stage.prompt !== "string" || stage.prompt.length === 0) {
      return false;
    }
    stageIds.add(stage.id);
    if (!Array.isArray(stage.options) || stage.options.length < 2 || stage.options.length > 6) {
      return false;
    }
    const ids: string[] = [];
    for (const option of stage.options) {
      if (
        !isLabeledItem(option) ||
        optionIds.has(option.id) ||
        ("region" in option && option.region !== undefined)
      ) {
        return false;
      }
      ids.push(option.id);
      optionIds.add(option.id);
    }
    if (new Set(ids).size !== ids.length || !ids.includes(String(stage.answerId))) {
      return false;
    }
    if (
      stage.hint !== undefined &&
      (typeof stage.hint !== "string" || stage.hint.length === 0 || stage.hint.length > 200)
    ) {
      return false;
    }
  }
  return true;
}

function isPublicStaged(value: unknown): boolean {
  if (!isRecord(value) || value.mechanic !== "staged" || typeof value.prompt !== "string") {
    return false;
  }
  if (
    "stages" in value ||
    "options" in value ||
    "answerId" in value ||
    "explanation" in value ||
    "hints" in value ||
    "order" in value
  ) {
    return false;
  }
  return (
    typeof value.stageCount === "number" &&
    Number.isInteger(value.stageCount) &&
    value.stageCount >= 3 &&
    value.stageCount <= 8 &&
    typeof value.hintCount === "number" &&
    Number.isInteger(value.hintCount) &&
    value.hintCount >= 0 &&
    value.hintCount <= 2 &&
    value.prompt.length > 0
  );
}

function isPublicSequence(value: unknown): boolean {
  if (!isRecord(value) || value.mechanic !== "sequence" || typeof value.prompt !== "string") {
    return false;
  }
  if ("order" in value || "answerId" in value || "explanation" in value || "hints" in value) {
    return false;
  }
  if (
    value.instructions !== undefined &&
    (typeof value.instructions !== "string" || value.instructions.length === 0)
  ) {
    return false;
  }
  if (
    typeof value.hintCount !== "number" ||
    !Number.isInteger(value.hintCount) ||
    value.hintCount < 0 ||
    value.hintCount > 2 ||
    !Array.isArray(value.items) ||
    value.items.length < 2
  ) {
    return false;
  }
  const ids = new Set<string>();
  for (const item of value.items) {
    if (!isLabeledItem(item) || ids.has(item.id)) {
      return false;
    }
    ids.add(item.id);
  }
  return true;
}

function validVisualContent(value: Record<string, unknown>): boolean {
  const categories = ["scene-investigation", "odd-one-out", "hidden-object", "visual-pattern"];
  if (
    value.items !== undefined ||
    value.order !== undefined ||
    value.instructions !== undefined ||
    value.stages !== undefined ||
    !categories.includes(String(value.category)) ||
    typeof value.prompt !== "string" ||
    value.prompt.length === 0 ||
    typeof value.explanation !== "string" ||
    value.explanation.length === 0 ||
    !Array.isArray(value.options) ||
    value.options.length < 2 ||
    value.options.length > 8
  ) {
    return false;
  }
  const ids: string[] = [];
  for (const option of value.options) {
    if (!isVisualOption(option)) {
      return false;
    }
    ids.push(option.id);
  }
  if (new Set(ids).size !== ids.length || !ids.includes(String(value.answerId))) {
    return false;
  }
  if (!isVisualAsset(value.asset) && value.asset !== undefined) {
    return false;
  }
  return validHints(value.hints);
}

function isVisualOption(value: unknown): value is { id: string } {
  if (!isLabeledItem(value)) {
    return false;
  }
  if (!("region" in value) || value.region === undefined) {
    return true;
  }
  return isRegion(value.region);
}

function isRegion(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }
  return (
    percent(value.x) &&
    percent(value.y) &&
    percent(value.width) &&
    percent(value.height) &&
    Number(value.width) > 0 &&
    Number(value.height) > 0 &&
    Number(value.x) + Number(value.width) <= 100 &&
    Number(value.y) + Number(value.height) <= 100
  );
}

function percent(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

function isVisualAsset(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }
  const types = ["image/jpeg", "image/png", "image/webp"];
  return (
    typeof value.id === "string" &&
    typeof value.alt === "string" &&
    value.alt.length > 0 &&
    types.includes(String(value.sourceContentType)) &&
    typeof value.width === "number" &&
    typeof value.height === "number" &&
    value.width > value.height &&
    typeof value.uploadKey === "string" &&
    value.uploadKey.startsWith("uploads/")
  );
}

function isPublicVisual(value: unknown): boolean {
  if (!isRecord(value) || value.mechanic !== "visual") {
    return false;
  }
  if (
    "answerId" in value ||
    "hints" in value ||
    "explanation" in value ||
    "uploadKey" in value ||
    "phoneKey" in value ||
    "desktopKey" in value ||
    "sourceContentType" in value
  ) {
    return false;
  }
  const categories = ["scene-investigation", "odd-one-out", "hidden-object", "visual-pattern"];
  if (
    !categories.includes(String(value.category)) ||
    typeof value.prompt !== "string" ||
    typeof value.alt !== "string" ||
    value.alt.length === 0 ||
    typeof value.phoneUrl !== "string" ||
    typeof value.desktopUrl !== "string" ||
    !value.phoneUrl.startsWith("https://") ||
    !value.desktopUrl.startsWith("https://") ||
    !value.phoneUrl.includes("/published/") ||
    !value.desktopUrl.includes("/published/") ||
    typeof value.width !== "number" ||
    typeof value.height !== "number" ||
    typeof value.hintCount !== "number" ||
    value.hintCount < 0 ||
    value.hintCount > 2 ||
    !Array.isArray(value.options) ||
    value.options.length < 2
  ) {
    return false;
  }
  return value.options.every(
    (option) => isVisualOption(option) && !("answerId" in (option as object)),
  );
}

function isPublicChoice(value: unknown): boolean {
  if (!isRecord(value) || value.mechanic !== "choice" || typeof value.prompt !== "string") {
    return false;
  }
  if (
    typeof value.hintCount !== "number" ||
    !Number.isInteger(value.hintCount) ||
    value.hintCount < 0 ||
    value.hintCount > 2
  ) {
    return false;
  }
  if (!Array.isArray(value.options) || value.options.length < 2) {
    return false;
  }
  return value.options.every(
    (option) =>
      isRecord(option) &&
      typeof option.id === "string" &&
      option.id.length > 0 &&
      typeof option.label === "string" &&
      option.label.length > 0 &&
      !("answerId" in option),
  );
}

function isAttempt(value: unknown): value is StoredChallengeSession {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === "string" &&
    isRecord(value.owner) &&
    typeof value.challengeId === "string" &&
    (value.stageIndex === undefined ||
      (typeof value.stageIndex === "number" &&
        Number.isInteger(value.stageIndex) &&
        value.stageIndex >= 0 &&
        value.stageIndex <= 8))
  );
}

function isAward(value: unknown): value is StoredAward {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.playerId === "string" &&
    isRecord(value.award) &&
    value.award.ruleVersion === scoringRuleVersion
  );
}

function isAchievement(value: unknown): value is AchievementAward {
  if (!isRecord(value)) {
    return false;
  }
  return (
    value.source === "server" &&
    typeof value.playerId === "string" &&
    typeof value.definitionId === "string"
  );
}

function isDevice(value: unknown): value is PlayerDeviceSession {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === "string" &&
    typeof value.playerId === "string" &&
    typeof value.createdAt === "string" &&
    typeof value.lastActiveAt === "string" &&
    typeof value.absoluteExpiresAt === "string" &&
    (value.revokedAt === null || typeof value.revokedAt === "string")
  );
}

function isReport(value: unknown): value is PlayerReport {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === "string" &&
    typeof value.playerId === "string" &&
    typeof value.target === "string" &&
    typeof value.reason === "string" &&
    typeof value.explanation === "string" &&
    Array.isArray(value.attachments) &&
    typeof value.status === "string" &&
    typeof value.submittedAt === "string" &&
    (value.moderatedBy === null || typeof value.moderatedBy === "string")
  );
}

function isAppeal(value: unknown): value is StoredAppeal {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === "string" &&
    typeof value.playerId === "string" &&
    typeof value.decisionId === "string" &&
    typeof value.explanation === "string" &&
    value.explanation.length >= 1 &&
    value.explanation.length <= 2000 &&
    typeof value.status === "string" &&
    (value.submittedAt === null || typeof value.submittedAt === "string") &&
    (value.slaDueAt === null || typeof value.slaDueAt === "string") &&
    (value.resolvedAt === null || typeof value.resolvedAt === "string") &&
    (value.withinSla === null || typeof value.withinSla === "boolean") &&
    value.outcome === null
  );
}

function isAccount(value: unknown): value is AccountState {
  if (!isRecord(value)) {
    return false;
  }
  return typeof value.status === "string" && typeof value.publicProfileVisible === "boolean";
}

function isIdempotency(value: unknown): value is IdempotencyRecord {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.key === "string" &&
    typeof value.operation === "string" &&
    typeof value.requestHash === "string"
  );
}

function isRanking(value: unknown): value is RankingRecord {
  if (!isRecord(value)) {
    return false;
  }
  return typeof value.playerId === "string" && typeof value.points === "number";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
