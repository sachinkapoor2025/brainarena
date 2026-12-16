import { randomBytes } from "node:crypto";
import type {
  AccountState,
  ContentSummary,
  AuditRecord,
  GuestSession,
  IdempotencyRecord,
  LeaderboardQuery,
  PlayerDeviceSession,
  RegisteredPlayer,
  StoredAward,
  ZoneSlug,
} from "@brainarena/shared-types";
import { createDynamoPushDeviceRepository } from "../../modules/notifications/push-device-repository.js";
import { PersistenceConflictError } from "../../modules/persistence-error.js";
import type {
  AchievementRepository,
  AppRepositories,
  AttemptCommit,
  SessionProgressCommit,
  AuditRepository,
  ChallengeCatalogueRepository,
  ChallengeSessionRepository,
  DeletionRepository,
  DeviceSessionRepository,
  GuestCredential,
  GuestSessionRepository,
  IdempotencyRepository,
  LeaderboardRepository,
  LedgerRepository,
  PageRequest,
  PageResult,
  PlayerRepository,
  RegistrationCommit,
  ReportRepository,
  AppealCommit,
  AppealRepository,
  AppealTransitionCommit,
  ContentCreateCommit,
  ContentNextCommit,
  ContentPublishCommit,
  ContentRepository,
  ContentUpdateCommit,
  ReportCommit,
  ReportTransitionCommit,
} from "../../modules/repositories.js";
import { pageContent } from "../../modules/content/summary.js";
import {
  applyAward,
  transferProgression,
  type StoredProgression,
} from "../../modules/progression/progression.js";
import { and, eq, notExists, or, type WriteCondition } from "./conditions.js";
import {
  assertRankedAward,
  readAchievement,
  readAppeal,
  readAttempt,
  sameAttemptState,
  readAward,
  readChallenge,
  readContentSummary,
  readContentVersion,
  readDeletion,
  readDevice,
  readGuest,
  readIdempotency,
  readPlayer,
  readProgression,
  readReport,
  readRanking,
  revisionOf,
  sameAward,
  sameDeletion,
  toAchievementItem,
  toAppealItem,
  toAnswerItem,
  toAttemptItem,
  toChallengeItem,
  toAuditItem,
  toAwardItem,
  toContentSummaryItem,
  toContentVersionItem,
  toCredentialItem,
  toDeletionItem,
  toDeviceItem,
  toNotificationIntentItem,
  toGuestItem,
  toIdempotencyItem,
  toAppealRefItem,
  toModerationAppealItem,
  toModerationReportItem,
  toPlayerItem,
  toPlayerReportItem,
  toProgressionItem,
  toReportItem,
  toSubjectItem,
} from "./items.js";
import {
  achievementKey,
  answerKey,
  appealKey,
  attemptKey,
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
  leaderboardPartition,
  moderationAppealQueueKey,
  moderationReportQueueKey,
  playerAppealRefKey,
  playerKey,
  playerReportKey,
  progressionKey,
  reportKey,
  subjectKey,
} from "./keys.js";
import { decodeCursor, encodeCursor, pageLimit } from "./pagination.js";
import { isConditionalFailure, type DynamoKey, type DynamoPort, type DynamoPut } from "./port.js";

export interface DynamoAdapters extends AppRepositories {
  readonly achievements: AchievementRepository;
  readonly devices: DeviceSessionRepository;
  readonly reports: ReportRepository;
  readonly appeals: AppealRepository;
  readonly leaderboard: LeaderboardRepository;
}

export interface DynamoAdapterOptions {
  readonly port: DynamoPort;
  readonly tableName: string;
  readonly suffix?: () => string;
}

/**
 * DynamoDB adapters for the repository interfaces.
 * This module does not choose a region, create a table, or store guest secrets.
 * Item expiry attributes are housekeeping only.
 */
export function createDynamoAdapters(options: DynamoAdapterOptions): DynamoAdapters {
  const tableName = options.tableName;
  const port = options.port;
  const suffix = options.suffix ?? (() => randomBytes(4).toString("hex"));

  const guests: GuestSessionRepository = {
    async findById(id) {
      const item = await port.get({ tableName, key: guestKey(id) });
      return item === null ? null : readGuest(item);
    },
    async findByCredentialHash(hash) {
      const pointer = await port.get({ tableName, key: credentialKey(hash) });
      if (pointer === null || typeof pointer.guestId !== "string") {
        return null;
      }
      const guest = await port.get({ tableName, key: guestKey(pointer.guestId) });
      return guest === null ? null : readGuest(guest);
    },
    async save(session) {
      await putGuest(session);
    },
    async commitMerged(commit) {
      const puts = [await guestPut(commit.session), idempotencyPut(commit.idempotency)];
      if (commit.audit !== null) {
        puts.push(auditPut(commit.audit, suffix()));
      }
      if (commit.player != null) {
        puts.push(await playerProfilePut(commit.player));
      }
      if (commit.transferProgression === true && commit.session.mergedIntoPlayerId !== null) {
        const guestOwner = `guest:${commit.session.id}`;
        const guestItem = await port.get({ tableName, key: progressionKey(guestOwner) });
        if (guestItem !== null) {
          const playerItem = await port.get({
            tableName,
            key: progressionKey(commit.session.mergedIntoPlayerId),
          });
          const moved = transferProgression(
            playerItem === null ? null : readProgression(playerItem),
            readProgression(guestItem),
            commit.session.mergedIntoPlayerId,
          );
          if (moved !== null) {
            puts.push(progressWrite(moved.player, playerItem));
            puts.push(progressWrite(moved.guest, guestItem));
          }
        }
      }
      try {
        await write(puts);
      } catch (error) {
        if (!isConditionalFailure(error)) {
          throw error;
        }
        await rejectGuest(commit.session);
      }
    },
    async bindCredential(sessionId, credential: GuestCredential) {
      const item = toCredentialItem(credential.hash, sessionId);
      try {
        await write([request(item, or(notExists("pk"), eq("guestId", sessionId)))]);
      } catch (error) {
        if (!isConditionalFailure(error)) {
          throw error;
        }
        throw new PersistenceConflictError("credential_conflict");
      }
    },
    async secretFor() {
      return null;
    },
  };

  const players: PlayerRepository = {
    async findById(playerId) {
      const item = await port.get({ tableName, key: playerKey(playerId) });
      return item === null ? null : readPlayer(item);
    },
    async findByCognitoSubject(subject) {
      const lock = await port.get({ tableName, key: subjectKey(subject) });
      if (lock === null || typeof lock.playerId !== "string") {
        return null;
      }
      return players.findById(lock.playerId);
    },
    async save(player) {
      await writePlayer(player, []);
    },
    async commitNew(commit: RegistrationCommit) {
      await writePlayer(commit.player, [
        idempotencyPut(commit.idempotency),
        auditPut(commit.audit, suffix()),
      ]);
    },
  };

  const catalogue: ChallengeCatalogueRepository = {
    async findPublished(challengeId) {
      const item = await port.get({ tableName, key: challengeKey(challengeId) });
      return item === null ? null : readChallenge(item);
    },
    async correctAnswerId(challengeId) {
      const item = await port.get({ tableName, key: answerKey(challengeId) });
      return item === null || typeof item.answerId !== "string" ? null : item.answerId;
    },
  };

  const sessions: ChallengeSessionRepository = {
    async findById(sessionId) {
      const item = await port.get({ tableName, key: attemptKey(sessionId) });
      return item === null ? null : readAttempt(item);
    },
    async save(session) {
      const current = await port.get({ tableName, key: attemptKey(session.id) });
      const expected = revisionOf(current);
      try {
        await write([
          request(
            toAttemptItem(session, expected + 1),
            or(notExists("pk"), eq("revision", expected)),
          ),
        ]);
      } catch (error) {
        if (!isConditionalFailure(error)) {
          throw error;
        }
        throw new PersistenceConflictError("revision_conflict");
      }
    },
    async commitProgress(commit) {
      await commitSessionProgress(commit);
    },
    async commitOutcome(commit: AttemptCommit) {
      if (commit.award !== null) {
        assertRankedAward(commit.award);
      }
      const current = await port.get({ tableName, key: attemptKey(commit.session.id) });
      const expected = revisionOf(current);
      const puts = [
        request(
          toAttemptItem(commit.session, expected + 1),
          current === null ? notExists("pk") : eq("revision", expected),
        ),
        idempotencyPut(commit.idempotency),
      ];
      if (commit.award !== null) {
        puts.push(awardPut(commit.award));
      }
      if (commit.audit !== null) {
        puts.push(auditPut(commit.audit, suffix()));
      }
      if (commit.award !== null && commit.progressionZone != null) {
        const awardItem = await port.get({
          tableName,
          key: awardKey(
            commit.award.playerId,
            commit.award.challengeId,
            commit.award.challengeVersion,
          ),
        });
        if (awardItem === null) {
          puts.push(
            await progressAwardPut(
              commit.award.playerId,
              commit.progressionZone,
              commit.award.award.finalScore,
              commit.award.challengeId,
            ),
          );
        }
      }
      try {
        await write(puts);
      } catch (error) {
        if (!isConditionalFailure(error)) {
          throw error;
        }
        if (commit.award !== null) {
          const latest = await port.get({
            tableName,
            key: awardKey(
              commit.award.playerId,
              commit.award.challengeId,
              commit.award.challengeVersion,
            ),
          });
          if (latest !== null && !sameAward(readAward(latest), commit.award)) {
            throw new PersistenceConflictError("duplicate_award");
          }
        }
        throw new PersistenceConflictError("revision_conflict");
      }
    },
  };

  const ledger: LedgerRepository = {
    async findAward(playerId, challengeId, version) {
      const item = await port.get({ tableName, key: awardKey(playerId, challengeId, version) });
      return item === null ? null : readAward(item);
    },
    async saveAward(award) {
      try {
        await write([awardPut(award)]);
      } catch (error) {
        if (!isConditionalFailure(error)) {
          throw error;
        }
        const latest = await port.get({
          tableName,
          key: awardKey(award.playerId, award.challengeId, award.challengeVersion),
        });
        if (latest !== null && sameAward(readAward(latest), award)) {
          return;
        }
        throw new PersistenceConflictError("duplicate_award");
      }
    },
  };

  const leaderboard: LeaderboardRepository = {
    async findProjection(query: LeaderboardQuery, page?: PageRequest) {
      const pk = leaderboardPartition(query);
      const result = await port.query({
        tableName,
        pk,
        skPrefix: "SCORE#",
        limit: pageLimit(page),
        cursor: decodeCursor(page?.cursor, pk),
      });
      return {
        items: result.items.map((item) => readRanking(item)),
        nextCursor: result.nextCursor === null ? null : encodeCursor(result.nextCursor),
      };
    },
  };

  const achievements: AchievementRepository = {
    async findAwards(playerId, page) {
      return queryPlayerChildren(playerId, "ACH#", page, readAchievement);
    },
    async saveAward(award) {
      const key = achievementKey(award.playerId, award.definitionId);
      const current = await port.get({ tableName, key });
      if (current !== null) {
        const stored = readAchievement(current);
        if (stored.definitionId === award.definitionId && stored.playerId === award.playerId) {
          return;
        }
      }
      try {
        await write([request(toAchievementItem(award, revisionOf(current) + 1), notExists("pk"))]);
      } catch (error) {
        if (!isConditionalFailure(error)) {
          throw error;
        }
        const latest = await port.get({ tableName, key });
        if (latest !== null && readAchievement(latest).definitionId === award.definitionId) {
          return;
        }
        throw new PersistenceConflictError("conditional_failed");
      }
    },
  };

  const devices: DeviceSessionRepository = {
    async findForPlayer(playerId, sessionId) {
      const item = await port.get({ tableName, key: deviceKey(playerId, sessionId) });
      if (item === null) {
        return null;
      }
      const session = readDevice(item);
      if (session.playerId !== playerId || item.playerId !== playerId) {
        throw new PersistenceConflictError("conditional_failed");
      }
      return session;
    },
    async listForPlayer(playerId, page) {
      return queryPlayerChildren(playerId, "DEVICE#", page, readDevice);
    },
    async save(session) {
      await saveDevice(session);
    },
    async commitCreated(session, publicationKey) {
      try {
        await write([
          request(toDeviceItem(session, 1), notExists("pk")),
          request(
            toNotificationIntentItem({
              playerId: session.playerId,
              publicationKey,
              createdAt: session.createdAt,
              status: "pending",
            }),
            notExists("pk"),
          ),
        ]);
      } catch (error) {
        if (!isConditionalFailure(error)) {
          throw error;
        }
        return "present";
      }
      return "created";
    },
    async publication(playerId, publicationKey) {
      const item = await port.get({
        tableName,
        key: notificationIntentKey(playerId, publicationKey),
      });
      if (item === null || item.playerId !== playerId) {
        return null;
      }
      return item.status === "pending" || item.status === "queued" ? item.status : null;
    },
    async markPublicationQueued(playerId, publicationKey) {
      const key = notificationIntentKey(playerId, publicationKey);
      const current = await port.get({ tableName, key });
      if (
        current === null ||
        current.playerId !== playerId ||
        current.status !== "pending" ||
        typeof current.createdAt !== "string"
      ) {
        return;
      }
      try {
        await write([
          request(
            toNotificationIntentItem({
              playerId,
              publicationKey,
              createdAt: current.createdAt,
              status: "queued",
            }),
            and(eq("status", "pending"), eq("playerId", playerId)),
          ),
        ]);
      } catch (error) {
        if (!isConditionalFailure(error)) {
          throw error;
        }
      }
    },
    async revoke(playerId, sessionId, revokedAt) {
      return revokeDevice(playerId, sessionId, revokedAt);
    },
  };

  const reports: ReportRepository = {
    async findById(id) {
      const item = await port.get({ tableName, key: reportKey(id) });
      return item === null ? null : readReport(item);
    },
    async listForPlayer(playerId, page) {
      return queryPlayerChildren(playerId, "REPORT#", page, readReport);
    },
    async listQueue(page) {
      return queryPartition("MOD#REPORT", "REPORT#", page, readReport);
    },
    async save(report) {
      await saveRevision(reportKey(report.id), (revision) => toReportItem(report, revision));
    },
    async commitNew(commit) {
      await commitReport(commit);
    },
    async commitTransition(commit) {
      await commitReportTransition(commit);
    },
  };

  const appeals: AppealRepository = {
    async findByPlayerDecision(playerId, decisionId) {
      const item = await port.get({ tableName, key: appealKey(playerId, decisionId) });
      return item === null ? null : readAppeal(item);
    },
    async findForPlayer(playerId, appealId) {
      const item = await port.get({ tableName, key: playerAppealRefKey(playerId, appealId) });
      if (item === null) {
        return null;
      }
      const appeal = readAppeal(item);
      return appeal.playerId === playerId ? appeal : null;
    },
    async listForPlayer(playerId, page) {
      return queryPlayerChildren(playerId, "APPEAL#", page, readAppeal);
    },
    async listQueue(page) {
      return queryPartition("MOD#APPEAL", "APPEAL#", page, readAppeal);
    },
    async findQueued(appealId) {
      const item = await port.get({ tableName, key: moderationAppealQueueKey(appealId) });
      return item === null ? null : readAppeal(item);
    },
    async save(appeal) {
      await saveRevision(appealKey(appeal.playerId, appeal.decisionId), (revision) =>
        toAppealItem(appeal, revision),
      );
    },
    async commitNew(commit) {
      await commitAppeal(commit);
    },
    async commitTransition(commit) {
      await commitAppealTransition(commit);
    },
  };

  const deletion: DeletionRepository = {
    async findByPlayer(playerId) {
      const item = await port.get({ tableName, key: deletionKey(playerId) });
      return item === null ? null : readDeletion(item);
    },
    async save(playerId, state) {
      await writeDeletion(playerId, state, []);
    },
    async commit(commit) {
      const current = await deletion.findByPlayer(commit.player.playerId);
      const playerItem = await port.get({ tableName, key: playerKey(commit.player.playerId) });
      if (
        current !== null &&
        sameDeletion(current, commit.state) &&
        playerItem !== null &&
        readPlayer(playerItem).status === commit.player.status &&
        commit.idempotency === null
      ) {
        return;
      }
      const extra = [];
      if (commit.idempotency !== null) {
        extra.push(idempotencyPut(commit.idempotency));
      }
      if (commit.audit !== null) {
        extra.push(auditPut(commit.audit, suffix()));
      }
      try {
        await writeDeletion(commit.player.playerId, commit.state, [
          ...(await playerPuts(commit.player)),
          ...extra,
        ]);
      } catch (error) {
        if (!isConditionalFailure(error)) {
          throw error;
        }
        if (commit.idempotency !== null) {
          const stored = await port.get({ tableName, key: idempotencyKey(commit.idempotency.key) });
          if (stored !== null && sameIdempotency(readIdempotency(stored), commit.idempotency)) {
            return;
          }
        }
        const latest = await deletion.findByPlayer(commit.player.playerId);
        if (latest !== null && sameDeletion(latest, commit.state) && commit.idempotency === null) {
          return;
        }
        if (latest?.status === "deletion_grace" && commit.state.status === "deletion_grace") {
          throw new PersistenceConflictError("deletion_conflict");
        }
        throw new PersistenceConflictError("revision_conflict");
      }
    },
  };

  const idempotency: IdempotencyRepository = {
    async find(key) {
      const item = await port.get({ tableName, key: idempotencyKey(key) });
      return item === null ? null : readIdempotency(item);
    },
    async save(record) {
      try {
        await write([idempotencyPut(record)]);
      } catch (error) {
        if (!isConditionalFailure(error)) {
          throw error;
        }
        const latest = await port.get({ tableName, key: idempotencyKey(record.key) });
        if (latest !== null && sameIdempotency(readIdempotency(latest), record)) {
          return;
        }
        throw new PersistenceConflictError("idempotency_conflict");
      }
    },
  };

  const audit: AuditRepository = {
    async append(record) {
      await write([auditPut(record, suffix())]);
    },
  };

  const content: ContentRepository = {
    async find(id, version) {
      const item = await port.get({ tableName, key: contentVersionKey(id, version) });
      return item === null ? null : readContentVersion(item);
    },
    async findLatest(id) {
      const items = await contentVersionItems(id);
      const last = items[items.length - 1];
      return last === undefined ? null : readContentVersion(last);
    },
    async listVersions(id) {
      const items = await contentVersionItems(id);
      return items.map((item) => readContentVersion(item));
    },
    async list(filter, page) {
      const summaries: ContentSummary[] = [];
      let cursor: string | null = null;
      for (let index = 0; index < 20; index += 1) {
        const listed: PageResult<ContentSummary> = await queryPartition(
          "CONTENT#LIST",
          "ITEM#",
          { limit: 100, cursor },
          readContentSummary,
        );
        summaries.push(...listed.items);
        cursor = listed.nextCursor;
        if (cursor === null) {
          break;
        }
      }
      return pageContent(summaries, filter, page);
    },
    async listPage(page) {
      return queryPartition("CONTENT#LIST", "ITEM#", page, readContentSummary);
    },
    async commitCreate(commit) {
      await commitContentCreate(commit);
    },
    async commitUpdate(commit) {
      await commitContentUpdate(commit);
    },
    async commitNext(commit) {
      await commitContentNext(commit);
    },
    async commitPublish(commit) {
      await commitContentPublish(commit);
    },
  };

  return {
    guests,
    players,
    catalogue,
    sessions,
    ledger,
    progression: {
      async find(ownerId) {
        return readStoredProgression(ownerId);
      },
    },
    idempotency,
    audit,
    deletion,
    achievements,
    devices,
    pushDevices: createDynamoPushDeviceRepository({ port, tableName }),
    reports,
    appeals,
    leaderboard,
    content,
  };

  async function contentVersionItems(id: string): Promise<readonly Record<string, unknown>[]> {
    const items: Record<string, unknown>[] = [];
    let cursor: DynamoKey | null = null;
    for (let index = 0; index < 20; index += 1) {
      const listed = await port.query({
        tableName,
        pk: `CONTENT#${id}`,
        skPrefix: "VERSION#",
        limit: 100,
        cursor,
      });
      items.push(...listed.items);
      cursor = listed.nextCursor;
      if (cursor === null) {
        break;
      }
    }
    return items;
  }

  async function commitContentCreate(commit: ContentCreateCommit): Promise<void> {
    const version = commit.record.version;
    await commitFresh([
      request(toContentVersionItem(version, 1), notExists("pk")),
      request(toContentSummaryItem(version, 1), notExists("pk")),
      idempotencyPut(commit.idempotency),
      auditPut(commit.audit, suffix()),
    ]);
  }

  async function commitContentUpdate(commit: ContentUpdateCommit): Promise<void> {
    const version = commit.record.version;
    const expected = commit.record.revision - 1;
    const condition = and(eq("revision", expected), eq("status", commit.previousStatus));
    if (commit.previousStatus === "published") {
      throw new PersistenceConflictError("conditional_failed");
    }
    await commitFresh([
      request(toContentVersionItem(version, commit.record.revision), condition),
      request(toContentSummaryItem(version, commit.record.revision), condition),
      auditPut(commit.audit, suffix()),
    ]);
  }

  async function commitContentNext(commit: ContentNextCommit): Promise<void> {
    const version = commit.record.version;
    const summaryKey = contentListKey(version.id);
    const current = await port.get({ tableName, key: summaryKey });
    if (
      current === null ||
      current.status !== "published" ||
      current.revision !== commit.previousRevision
    ) {
      throw new PersistenceConflictError("conditional_failed");
    }
    await commitFresh([
      request(toContentVersionItem(version, 1), notExists("pk")),
      request(
        toContentSummaryItem(version, 1),
        and(eq("revision", commit.previousRevision), eq("status", "published")),
      ),
      idempotencyPut(commit.idempotency),
      auditPut(commit.audit, suffix()),
    ]);
  }

  async function commitContentPublish(commit: ContentPublishCommit): Promise<void> {
    const version = commit.record.version;
    const expected = commit.record.revision - 1;
    const challengeItem = await port.get({ tableName, key: challengeKey(commit.challenge.id) });
    const answerItem = await port.get({ tableName, key: answerKey(commit.challenge.id) });
    const publishedVersion = challengeItem === null ? 0 : challengeItem.version;
    if (typeof publishedVersion === "number" && publishedVersion > commit.challenge.version) {
      throw new PersistenceConflictError("conditional_failed");
    }
    const challengeCondition =
      challengeItem === null ? notExists("pk") : eq("version", publishedVersion as number);
    const answerCondition =
      answerItem === null || typeof answerItem.answerId !== "string"
        ? notExists("pk")
        : eq("answerId", answerItem.answerId);
    await commitFresh([
      request(
        toContentVersionItem(version, commit.record.revision),
        and(eq("revision", expected), eq("status", "approved")),
      ),
      request(
        toContentSummaryItem(version, commit.record.revision),
        and(eq("revision", expected), eq("status", "approved")),
      ),
      request(
        { ...toChallengeItem(commit.challenge), version: commit.challenge.version },
        challengeCondition,
      ),
      request(toAnswerItem(commit.challenge.id, commit.answerId), answerCondition),
      idempotencyPut(commit.idempotency),
      auditPut(commit.audit, suffix()),
    ]);
  }

  async function putGuest(session: GuestSession): Promise<void> {
    try {
      await write([await guestPut(session)]);
    } catch (error) {
      if (!isConditionalFailure(error)) {
        throw error;
      }
      await rejectGuest(session);
    }
  }

  async function readStoredProgression(ownerId: string) {
    const item = await port.get({ tableName, key: progressionKey(ownerId) });
    return item === null ? null : readProgression(item);
  }

  async function progressAwardPut(
    ownerId: string,
    zone: ZoneSlug,
    points: number,
    challengeId: string,
  ): Promise<DynamoPut> {
    const current = await port.get({ tableName, key: progressionKey(ownerId) });
    const stored = current === null ? null : readProgression(current);
    return progressWrite(applyAward(stored, ownerId, zone, points, challengeId), current);
  }

  function progressWrite(
    stored: StoredProgression,
    current: Readonly<Record<string, unknown>> | null,
  ): DynamoPut {
    const expected = revisionOf(current);
    return request(
      toProgressionItem(stored, expected + 1),
      current === null ? notExists("pk") : eq("revision", expected),
    );
  }

  async function playerProfilePut(player: RegisteredPlayer): Promise<DynamoPut> {
    const current = await port.get({ tableName, key: playerKey(player.playerId) });
    if (current === null) {
      throw new PersistenceConflictError("revision_conflict");
    }
    const expected = revisionOf(current);
    return request(toPlayerItem(player, expected + 1), eq("revision", expected));
  }

  async function guestPut(session: GuestSession): Promise<DynamoPut> {
    const current = await port.get({ tableName, key: guestKey(session.id) });
    const expected = revisionOf(current);
    const target = session.mergedIntoPlayerId ?? "";
    return request(
      toGuestItem(session, expected + 1),
      and(
        or(notExists("pk"), eq("revision", expected)),
        or(notExists("mergeTarget"), eq("mergeTarget", ""), eq("mergeTarget", target)),
      ),
    );
  }

  async function rejectGuest(session: GuestSession): Promise<never> {
    const latest = await port.get({ tableName, key: guestKey(session.id) });
    const target =
      latest === null || typeof latest.mergeTarget !== "string" ? "" : latest.mergeTarget;
    const incoming = session.mergedIntoPlayerId ?? "";
    if (target !== "" && target !== incoming) {
      throw new PersistenceConflictError("guest_merge_conflict");
    }
    throw new PersistenceConflictError("revision_conflict");
  }

  async function writePlayer(player: RegisteredPlayer, extra: readonly DynamoPut[]): Promise<void> {
    try {
      await write([...(await playerPuts(player)), ...extra]);
    } catch (error) {
      if (!isConditionalFailure(error)) {
        throw error;
      }
      await rejectPlayer(player);
    }
  }

  async function playerPuts(player: RegisteredPlayer): Promise<readonly DynamoPut[]> {
    if (player.status === "deleted") {
      throw new PersistenceConflictError("deletion_finalized_blocked");
    }
    const current = await port.get({ tableName, key: playerKey(player.playerId) });
    const lock = await port.get({ tableName, key: subjectKey(player.cognito.subject) });
    if (lock !== null && lock.playerId !== player.playerId) {
      throw new Error("cognito_subject_taken");
    }
    if (current !== null && current.cognitoSubject !== player.cognito.subject) {
      throw new Error("player_subject_changed");
    }
    const expected = revisionOf(current);
    const playerCondition: WriteCondition =
      current === null
        ? notExists("pk")
        : and(
            eq("revision", expected),
            eq("cognitoSubject", player.cognito.subject),
            eq("playerId", player.playerId),
          );
    return [
      request(toPlayerItem(player, expected + 1), playerCondition),
      request(
        toSubjectItem(player.cognito.subject, player.playerId),
        or(notExists("pk"), eq("playerId", player.playerId)),
      ),
    ];
  }

  async function rejectPlayer(player: RegisteredPlayer): Promise<never> {
    const lock = await port.get({ tableName, key: subjectKey(player.cognito.subject) });
    if (lock !== null && lock.playerId !== player.playerId) {
      throw new Error("cognito_subject_taken");
    }
    const current = await port.get({ tableName, key: playerKey(player.playerId) });
    if (current !== null && current.cognitoSubject !== player.cognito.subject) {
      throw new Error("player_subject_changed");
    }
    throw new PersistenceConflictError("revision_conflict");
  }

  async function writeDeletion(
    playerId: string,
    state: AccountState,
    extra: readonly DynamoPut[],
  ): Promise<void> {
    if (state.status === "deleted") {
      throw new PersistenceConflictError("deletion_finalized_blocked");
    }
    const current = await port.get({ tableName, key: deletionKey(playerId) });
    const stored = current === null ? null : readDeletion(current);
    if (stored?.status === "deleted") {
      throw new PersistenceConflictError("deletion_finalized_blocked");
    }
    if (
      stored?.status === "deletion_grace" &&
      state.status === "deletion_grace" &&
      stored.graceEndsAt !== state.graceEndsAt
    ) {
      throw new PersistenceConflictError("deletion_conflict");
    }
    const expected = revisionOf(current);
    const condition: WriteCondition =
      current === null
        ? notExists("pk")
        : and(
            eq("revision", expected),
            eq("status", stored?.status ?? ""),
            eq("graceEndsAt", stored?.graceEndsAt ?? ""),
          );
    await write([request(toDeletionItem(playerId, state, expected + 1), condition), ...extra]);
  }

  function awardPut(award: StoredAward): DynamoPut {
    assertRankedAward(award);
    return request(
      toAwardItem(award),
      or(
        notExists("pk"),
        and(
          eq("finalScore", award.award.finalScore),
          eq("ruleVersion", award.award.ruleVersion),
          eq("reason", award.award.reason),
        ),
      ),
    );
  }

  function idempotencyPut(record: IdempotencyRecord): DynamoPut {
    return request(
      toIdempotencyItem(record),
      or(
        notExists("pk"),
        and(eq("requestHash", record.requestHash), eq("operation", record.operation)),
      ),
    );
  }

  function auditPut(record: AuditRecord, id: string): DynamoPut {
    return request(toAuditItem(record, id), notExists("pk"));
  }

  async function saveDevice(session: PlayerDeviceSession): Promise<void> {
    const key = deviceKey(session.playerId, session.id);
    const currentItem = await port.get({ tableName, key });
    if (session.revokedAt !== null) {
      throw new PersistenceConflictError("conditional_failed");
    }
    if (currentItem === null) {
      try {
        await write([request(toDeviceItem(session, 1), notExists("pk"))]);
      } catch (error) {
        if (!isConditionalFailure(error)) {
          throw error;
        }
        throw new PersistenceConflictError("revision_conflict");
      }
      return;
    }
    const current = readDevice(currentItem);
    if (
      current.playerId !== session.playerId ||
      current.revokedAt !== null ||
      current.createdAt !== session.createdAt ||
      current.absoluteExpiresAt !== session.absoluteExpiresAt ||
      current.id !== session.id
    ) {
      throw new PersistenceConflictError("conditional_failed");
    }
    const expected = revisionOf(currentItem);
    try {
      await write([
        request(
          toDeviceItem(session, expected + 1),
          and(eq("revision", expected), eq("playerId", session.playerId), notExists("revokedAt")),
        ),
      ]);
    } catch (error) {
      if (!isConditionalFailure(error)) {
        throw error;
      }
      throw new PersistenceConflictError("revision_conflict");
    }
  }

  async function revokeDevice(
    playerId: string,
    sessionId: string,
    revokedAt: string,
  ): Promise<{ readonly session: PlayerDeviceSession; readonly wrote: boolean } | null> {
    const key = deviceKey(playerId, sessionId);
    const currentItem = await port.get({ tableName, key });
    if (currentItem === null) {
      return null;
    }
    const current = readDevice(currentItem);
    if (current.playerId !== playerId || currentItem.playerId !== playerId) {
      throw new PersistenceConflictError("conditional_failed");
    }
    if (current.revokedAt !== null) {
      return { session: current, wrote: false };
    }
    const next: PlayerDeviceSession = { ...current, revokedAt };
    const expected = revisionOf(currentItem);
    try {
      await write([
        request(
          toDeviceItem(next, expected + 1),
          and(eq("revision", expected), eq("playerId", playerId), notExists("revokedAt")),
        ),
      ]);
    } catch (error) {
      if (!isConditionalFailure(error)) {
        throw error;
      }
      const latest = await port.get({ tableName, key });
      if (latest === null) {
        return null;
      }
      const stored = readDevice(latest);
      if (stored.playerId === playerId && stored.revokedAt !== null) {
        return { session: stored, wrote: false };
      }
      throw new PersistenceConflictError("revision_conflict");
    }
    return { session: next, wrote: true };
  }

  async function saveRevision(
    key: { pk: string; sk: string },
    itemFor: (revision: number) => Record<string, unknown>,
  ): Promise<void> {
    const current = await port.get({ tableName, key });
    const expected = revisionOf(current);
    try {
      await write([
        request(
          itemFor(expected + 1),
          current === null ? notExists("pk") : eq("revision", expected),
        ),
      ]);
    } catch (error) {
      if (!isConditionalFailure(error)) {
        throw error;
      }
      throw new PersistenceConflictError("revision_conflict");
    }
  }

  async function queryPlayerChildren<T>(
    playerId: string,
    prefix: string,
    page: PageRequest | undefined,
    read: (item: Record<string, unknown>) => T,
  ) {
    return queryPartition(playerKey(playerId).pk, prefix, page, read);
  }

  async function queryPartition<T>(
    pk: string,
    prefix: string,
    page: PageRequest | undefined,
    read: (item: Record<string, unknown>) => T,
  ) {
    const result = await port.query({
      tableName,
      pk,
      skPrefix: prefix,
      limit: pageLimit(page),
      cursor: decodeCursor(page?.cursor, pk),
    });
    return {
      items: result.items.map((item) => read(item)),
      nextCursor: result.nextCursor === null ? null : encodeCursor(result.nextCursor),
    };
  }

  async function commitSessionProgress(commit: SessionProgressCommit): Promise<void> {
    const idempotencyItem = await port.get({
      tableName,
      key: idempotencyKey(commit.idempotency.key),
    });
    if (idempotencyItem !== null) {
      throw new PersistenceConflictError("idempotency_conflict");
    }
    const current = await port.get({ tableName, key: attemptKey(commit.session.id) });
    const stored = current === null ? null : readAttempt(current);
    if (!sameAttemptState(stored, commit.base)) {
      throw new PersistenceConflictError("revision_conflict");
    }
    const expected = revisionOf(current);
    try {
      await write([
        request(
          toAttemptItem(commit.session, expected + 1),
          current === null ? notExists("pk") : eq("revision", expected),
        ),
        request(toIdempotencyItem(commit.idempotency), notExists("pk")),
      ]);
    } catch (error) {
      if (!isConditionalFailure(error)) {
        throw error;
      }
      const latestIdempotency = await port.get({
        tableName,
        key: idempotencyKey(commit.idempotency.key),
      });
      if (latestIdempotency !== null) {
        throw new PersistenceConflictError("idempotency_conflict");
      }
      const latest = await port.get({ tableName, key: attemptKey(commit.session.id) });
      const latestSession = latest === null ? null : readAttempt(latest);
      if (!sameAttemptState(latestSession, commit.base)) {
        throw new PersistenceConflictError("revision_conflict");
      }
      throw error;
    }
  }

  function request(item: Record<string, unknown>, condition: WriteCondition): DynamoPut {
    return { tableName, item, condition };
  }

  async function write(puts: readonly DynamoPut[]): Promise<void> {
    const [only] = puts;
    if (puts.length === 1 && only !== undefined) {
      await port.put(only);
      return;
    }
    await port.transactWrite({ tableName, puts });
  }

  async function commitReport(commit: ReportCommit): Promise<void> {
    const puts = [
      request(toReportItem(commit.report, 1), notExists("pk")),
      request(toPlayerReportItem(commit.report, 1), notExists("pk")),
      request(toModerationReportItem(commit.report, 1), notExists("pk")),
      request(toIdempotencyItem(commit.idempotency), notExists("pk")),
    ];
    if (commit.audit !== null) {
      puts.push(auditPut(commit.audit, suffix()));
    }
    await commitFresh(puts);
  }

  async function commitReportTransition(commit: ReportTransitionCommit): Promise<void> {
    const canonicalKey = reportKey(commit.report.id);
    const ownedKey = playerReportKey(commit.report.playerId, commit.report.id);
    const queuedKey = moderationReportQueueKey(commit.report.id);
    const [canonical, owned, queued] = await Promise.all([
      port.get({ tableName, key: canonicalKey }),
      port.get({ tableName, key: ownedKey }),
      port.get({ tableName, key: queuedKey }),
    ]);
    if (canonical === null || owned === null || queued === null) {
      throw new PersistenceConflictError("conditional_failed");
    }
    const current = readReport(canonical);
    if (
      current.status !== commit.previousStatus ||
      current.playerId !== commit.report.playerId ||
      readReport(owned).status !== commit.previousStatus ||
      readReport(queued).status !== commit.previousStatus
    ) {
      throw new PersistenceConflictError("revision_conflict");
    }
    const canonicalRevision = revisionOf(canonical);
    const ownedRevision = revisionOf(owned);
    const queuedRevision = revisionOf(queued);
    await commitFresh([
      request(
        toReportItem(commit.report, canonicalRevision + 1),
        and(eq("revision", canonicalRevision), eq("status", commit.previousStatus)),
      ),
      request(
        toPlayerReportItem(commit.report, ownedRevision + 1),
        and(eq("revision", ownedRevision), eq("status", commit.previousStatus)),
      ),
      request(
        toModerationReportItem(commit.report, queuedRevision + 1),
        and(eq("revision", queuedRevision), eq("status", commit.previousStatus)),
      ),
      auditPut(commit.audit, suffix()),
    ]);
  }

  async function commitAppeal(commit: AppealCommit): Promise<void> {
    const puts = [
      request(toAppealItem(commit.appeal, 1), notExists("pk")),
      request(toAppealRefItem(commit.appeal, 1), notExists("pk")),
      request(toModerationAppealItem(commit.appeal, 1), notExists("pk")),
      request(toIdempotencyItem(commit.idempotency), notExists("pk")),
    ];
    if (commit.audit !== null) {
      puts.push(auditPut(commit.audit, suffix()));
    }
    await commitFresh(puts);
  }

  async function commitAppealTransition(commit: AppealTransitionCommit): Promise<void> {
    const decisionKey = appealKey(commit.appeal.playerId, commit.appeal.decisionId);
    const referenceKey = playerAppealRefKey(commit.appeal.playerId, commit.appeal.id);
    const queuedKey = moderationAppealQueueKey(commit.appeal.id);
    const [decision, reference, queued] = await Promise.all([
      port.get({ tableName, key: decisionKey }),
      port.get({ tableName, key: referenceKey }),
      port.get({ tableName, key: queuedKey }),
    ]);
    if (decision === null || reference === null || queued === null) {
      throw new PersistenceConflictError("conditional_failed");
    }
    const current = readAppeal(decision);
    if (
      current.status !== commit.previousStatus ||
      current.id !== commit.appeal.id ||
      readAppeal(reference).status !== commit.previousStatus ||
      readAppeal(queued).status !== commit.previousStatus
    ) {
      throw new PersistenceConflictError("revision_conflict");
    }
    const decisionRevision = revisionOf(decision);
    const referenceRevision = revisionOf(reference);
    const queuedRevision = revisionOf(queued);
    await commitFresh([
      request(
        toAppealItem(commit.appeal, decisionRevision + 1),
        and(eq("revision", decisionRevision), eq("status", commit.previousStatus)),
      ),
      request(
        toAppealRefItem(commit.appeal, referenceRevision + 1),
        and(eq("revision", referenceRevision), eq("status", commit.previousStatus)),
      ),
      request(
        toModerationAppealItem(commit.appeal, queuedRevision + 1),
        and(eq("revision", queuedRevision), eq("status", commit.previousStatus)),
      ),
      auditPut(commit.audit, suffix()),
    ]);
  }

  async function commitFresh(puts: readonly DynamoPut[]): Promise<void> {
    try {
      await write(puts);
    } catch (error) {
      if (!isConditionalFailure(error)) {
        throw error;
      }
      throw new PersistenceConflictError("conditional_failed");
    }
  }
}

function sameIdempotency(left: IdempotencyRecord, right: IdempotencyRecord): boolean {
  return (
    left.key === right.key &&
    left.operation === right.operation &&
    left.requestHash === right.requestHash &&
    left.responseRef === right.responseRef
  );
}
