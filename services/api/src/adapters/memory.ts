import type {
  AccountState,
  AuditRecord,
  GuestSession,
  IdempotencyRecord,
  PlayerDeviceSession,
  PlayerReport,
  PublishedChallenge,
  RegisteredPlayer,
  StoredAppeal,
  AchievementAward,
  StoredAward,
  StoredChallengeSession,
} from "@brainarena/shared-types";
import { assertRankedAward, sameAttemptState, sameAward } from "./dynamodb/items.js";
import { decodeCursor, encodeCursor, pageLimit } from "./dynamodb/pagination.js";
import {
  PersistenceConflictError,
  PersistenceRejectedError,
} from "../modules/persistence-error.js";
import type {
  AppealCommit,
  AppealRepository,
  AttemptCommit,
  SessionProgressCommit,
  AuditRepository,
  ChallengeCatalogueRepository,
  ChallengeSessionRepository,
  DeletionCommit,
  DeletionRepository,
  DeviceSessionRepository,
  GuestCredential,
  GuestMergeCommit,
  GuestSessionRepository,
  IdempotencyRepository,
  AchievementRepository,
  LedgerRepository,
  PageRequest,
  PlayerRepository,
  PushDeviceRepository,
  ProgressionRepository,
  RegistrationCommit,
  ReportCommit,
  ContentRecord,
  ContentRepository,
  ReportRepository,
} from "../modules/repositories.js";
import { createMemoryPushDeviceRepository } from "../modules/notifications/push-device-repository.js";
import { createMemoryContentRepository } from "./memory-content.js";
import {
  applyAward,
  transferProgression,
  type StoredProgression,
} from "../modules/progression/progression.js";

/**
 * Process-local adapters for tests and local development.
 * Each call creates isolated maps. This is not production persistence.
 * The guest secret is retained here only so a repeated create can return it.
 * The DynamoDB adapter stores the hash and cannot recover that secret.
 */
export interface MemoryAdapters {
  readonly guests: GuestSessionRepository;
  readonly players: PlayerRepository;
  readonly catalogue: ChallengeCatalogueRepository & {
    seed(challenge: PublishedChallenge, answerId: string): void;
  };
  readonly sessions: ChallengeSessionRepository;
  readonly ledger: LedgerRepository;
  readonly progression: ProgressionRepository;
  readonly achievements: AchievementRepository;
  readonly idempotency: IdempotencyRepository;
  readonly audit: AuditRepository & { list(): Promise<readonly AuditRecord[]> };
  readonly deletion: DeletionRepository;
  readonly devices: DeviceSessionRepository;
  readonly pushDevices: PushDeviceRepository;
  readonly reports: ReportRepository;
  readonly appeals: AppealRepository;
  readonly content: ContentRepository;
}

export function createMemoryAdapters(): MemoryAdapters {
  const guestSessions = new Map<string, GuestSession>();
  const credentialHashToId = new Map<string, string>();
  const secrets = new Map<string, string>();
  const players = new Map<string, RegisteredPlayer>();
  const playersBySubject = new Map<string, string>();
  const challenges = new Map<string, PublishedChallenge>();
  const answers = new Map<string, string>();
  const publishedVersions = new Map<string, Map<number, ContentRecord>>();
  const sessions = new Map<string, StoredChallengeSession>();
  const awards = new Map<string, StoredAward>();
  const progression = new Map<string, StoredProgression>();
  const achievementAwards = new Map<string, AchievementAward>();
  const idempotency = new Map<string, IdempotencyRecord>();
  const audit: AuditRecord[] = [];
  const deletions = new Map<string, AccountState>();
  const devices = new Map<string, PlayerDeviceSession>();
  const reports = new Map<string, PlayerReport>();
  const reportQueue = new Map<string, PlayerReport>();
  const appeals = new Map<string, StoredAppeal>();
  const appealQueue = new Map<string, StoredAppeal>();

  function savePlayer(player: RegisteredPlayer): void {
    const bound = playersBySubject.get(player.cognito.subject);
    if (bound !== undefined && bound !== player.playerId) {
      throw new Error("cognito_subject_taken");
    }
    const current = players.get(player.playerId);
    if (current !== undefined && current.cognito.subject !== player.cognito.subject) {
      throw new Error("player_subject_changed");
    }
    players.set(player.playerId, player);
    playersBySubject.set(player.cognito.subject, player.playerId);
  }

  function saveIdempotency(record: IdempotencyRecord): void {
    idempotency.set(record.key, record);
  }

  function saveAudit(record: AuditRecord | null): void {
    if (record !== null) {
      audit.push(record);
    }
  }

  const guests: GuestSessionRepository = {
    async findById(id) {
      return guestSessions.get(id) ?? null;
    },
    async findByCredentialHash(hash) {
      const id = credentialHashToId.get(hash);
      return id === undefined ? null : (guestSessions.get(id) ?? null);
    },
    async save(session) {
      guestSessions.set(session.id, session);
    },
    async commitMerged(commit: GuestMergeCommit) {
      const current = guestSessions.get(commit.session.id);
      const currentTarget = current?.mergedIntoPlayerId ?? null;
      const incoming = commit.session.mergedIntoPlayerId;
      if (currentTarget !== null && incoming !== null && currentTarget !== incoming) {
        throw new PersistenceConflictError("guest_merge_conflict");
      }
      const guestProgress =
        commit.transferProgression === true && incoming !== null
          ? progression.get(`guest:${commit.session.id}`)
          : undefined;
      const moved =
        guestProgress === undefined || incoming === null
          ? null
          : transferProgression(progression.get(incoming) ?? null, guestProgress, incoming);
      if (commit.player != null) {
        savePlayer(commit.player);
      }
      if (moved !== null) {
        progression.set(moved.player.ownerId, moved.player);
        progression.set(moved.guest.ownerId, moved.guest);
      }
      guestSessions.set(commit.session.id, commit.session);
      saveIdempotency(commit.idempotency);
      saveAudit(commit.audit);
    },
    async bindCredential(sessionId, credential: GuestCredential) {
      if (!secrets.has(sessionId)) {
        secrets.set(sessionId, credential.secret);
        credentialHashToId.set(credential.hash, sessionId);
      }
    },
    async secretFor(sessionId) {
      return secrets.get(sessionId) ?? null;
    },
  };

  const playerRepository: PlayerRepository = {
    async findById(playerId) {
      return players.get(playerId) ?? null;
    },
    async findByCognitoSubject(subject) {
      const playerId = playersBySubject.get(subject);
      return playerId === undefined ? null : (players.get(playerId) ?? null);
    },
    async save(player) {
      savePlayer(player);
    },
    async commitNew(commit: RegistrationCommit) {
      savePlayer(commit.player);
      saveIdempotency(commit.idempotency);
      saveAudit(commit.audit);
    },
  };

  const sessionsRepository: ChallengeSessionRepository = {
    async findById(sessionId) {
      return sessions.get(sessionId) ?? null;
    },
    async save(session) {
      sessions.set(session.id, session);
    },
    async commitProgress(commit: SessionProgressCommit) {
      if (idempotency.has(commit.idempotency.key)) {
        throw new PersistenceConflictError("idempotency_conflict");
      }
      const current = sessions.get(commit.session.id) ?? null;
      if (!sameAttemptState(current, commit.base)) {
        throw new PersistenceConflictError("revision_conflict");
      }
      sessions.set(commit.session.id, commit.session);
      idempotency.set(commit.idempotency.key, commit.idempotency);
    },
    async commitOutcome(commit: AttemptCommit) {
      let awardIsNew = false;
      if (commit.award !== null) {
        assertRankedAward(commit.award);
        const key = awardKey(commit.award);
        const existing = awards.get(key);
        if (existing !== undefined && !sameAward(existing, commit.award)) {
          throw new PersistenceConflictError("duplicate_award");
        }
        awardIsNew = existing === undefined;
      }
      const current = sessions.get(commit.session.id);
      if (
        current !== undefined &&
        (current.phase === "completed" || current.phase === "revealed")
      ) {
        throw new PersistenceConflictError("revision_conflict");
      }
      if (commit.award !== null) {
        awards.set(awardKey(commit.award), commit.award);
        if (awardIsNew && commit.progressionZone != null) {
          const ownerId = commit.award.playerId;
          progression.set(
            ownerId,
            applyAward(
              progression.get(ownerId) ?? null,
              ownerId,
              commit.progressionZone,
              commit.award.award.finalScore,
              commit.award.challengeId,
            ),
          );
        }
      }
      sessions.set(commit.session.id, commit.session);
      saveIdempotency(commit.idempotency);
      saveAudit(commit.audit);
    },
  };

  return {
    guests,
    players: playerRepository,
    catalogue: {
      seed(challenge, answerId) {
        challenges.set(challenge.id, challenge);
        answers.set(challenge.id, answerId);
        const stored = publishedVersions.get(challenge.id) ?? new Map<number, ContentRecord>();
        stored.set(challenge.version, {
          revision: 1,
          version: {
            id: challenge.id,
            version: challenge.version,
            zone: challenge.zone,
            title: challenge.title,
            answerId,
            status: "published",
            authorId: "catalogue",
            createdAt: "2026-06-01T00:00:00.000Z",
            updatedAt: "2026-06-01T00:00:00.000Z",
            submittedAt: null,
            review: null,
            publishedAt: "2026-06-01T00:00:00.000Z",
          },
        });
        publishedVersions.set(challenge.id, stored);
      },
      async findPublished(challengeId) {
        return challenges.get(challengeId) ?? null;
      },
      async correctAnswerId(challengeId) {
        return answers.get(challengeId) ?? null;
      },
    },
    content: createMemoryContentRepository({
      challenges,
      answers,
      idempotency,
      audit,
      publishedVersions,
    }),
    sessions: sessionsRepository,
    progression: {
      async find(ownerId) {
        return progression.get(ownerId) ?? null;
      },
    },
    ledger: {
      async findAward(playerId, challengeId, version) {
        return awards.get(awardKey({ playerId, challengeId, challengeVersion: version })) ?? null;
      },
      async saveAward(award) {
        const key = awardKey(award);
        const existing = awards.get(key);
        if (existing !== undefined && !sameAward(existing, award)) {
          throw new PersistenceConflictError("duplicate_award");
        }
        awards.set(key, award);
      },
    },
    achievements: {
      async findAwards(playerId, page) {
        return listAchievementAwards(achievementAwards, playerId, page);
      },
      async saveAward(award) {
        const key = achievementMapKey(award.playerId, award.definitionId);
        if (achievementAwards.has(key)) {
          return;
        }
        achievementAwards.set(key, award);
      },
    },
    idempotency: {
      async find(key) {
        return idempotency.get(key) ?? null;
      },
      async save(record) {
        saveIdempotency(record);
      },
    },
    audit: {
      async append(record) {
        saveAudit(record);
      },
      async list() {
        return audit;
      },
    },
    deletion: {
      async findByPlayer(playerId) {
        return deletions.get(playerId) ?? null;
      },
      async save(playerId, state) {
        deletions.set(playerId, state);
      },
      async commit(commit: DeletionCommit) {
        savePlayer(commit.player);
        deletions.set(commit.player.playerId, commit.state);
        if (commit.idempotency !== null) {
          saveIdempotency(commit.idempotency);
        }
        saveAudit(commit.audit);
      },
    },
    devices: deviceRepository(devices),
    pushDevices: createMemoryPushDeviceRepository(),
    reports: reportRepository(reports, reportQueue, idempotency, saveIdempotency, saveAudit),
    appeals: appealRepository(appeals, appealQueue, idempotency, saveIdempotency, saveAudit),
  };
}

function deviceRepository(devices: Map<string, PlayerDeviceSession>): DeviceSessionRepository {
  const notices = new Map<
    string,
    { readonly status: "pending" | "queued"; readonly createdAt: string }
  >();
  return {
    async findForPlayer(playerId, sessionId) {
      const session = devices.get(deviceMapKey(playerId, sessionId));
      if (session === undefined || session.playerId !== playerId) {
        return null;
      }
      return session;
    },
    async listForPlayer(playerId, page) {
      return listDevices(devices, playerId, page);
    },
    async save(session) {
      const key = deviceMapKey(session.playerId, session.id);
      const current = devices.get(key);
      if (session.revokedAt !== null) {
        throw new PersistenceConflictError("conditional_failed");
      }
      if (current !== undefined) {
        if (
          current.playerId !== session.playerId ||
          current.revokedAt !== null ||
          current.createdAt !== session.createdAt ||
          current.absoluteExpiresAt !== session.absoluteExpiresAt
        ) {
          throw new PersistenceConflictError("conditional_failed");
        }
      }
      devices.set(key, session);
    },
    async commitCreated(session, publicationKey) {
      if (session.revokedAt !== null) {
        throw new PersistenceConflictError("conditional_failed");
      }
      const key = deviceMapKey(session.playerId, session.id);
      if (devices.has(key)) {
        return "present";
      }
      devices.set(key, session);
      notices.set(noticeMapKey(session.playerId, publicationKey), {
        status: "pending",
        createdAt: session.createdAt,
      });
      return "created";
    },
    async publication(playerId, publicationKey) {
      return notices.get(noticeMapKey(playerId, publicationKey))?.status ?? null;
    },
    async markPublicationQueued(playerId, publicationKey) {
      const key = noticeMapKey(playerId, publicationKey);
      const current = notices.get(key);
      if (current?.status === "pending") {
        notices.set(key, { status: "queued", createdAt: current.createdAt });
      }
    },
    async revoke(playerId, sessionId, revokedAt) {
      const key = deviceMapKey(playerId, sessionId);
      const current = devices.get(key);
      if (current === undefined || current.playerId !== playerId) {
        return null;
      }
      if (current.revokedAt !== null) {
        return { session: current, wrote: false };
      }
      const next: PlayerDeviceSession = { ...current, revokedAt };
      devices.set(key, next);
      return { session: next, wrote: true };
    },
  };
}

function listDevices(
  devices: Map<string, PlayerDeviceSession>,
  playerId: string,
  page: PageRequest | undefined,
) {
  const pk = `PLAYER#${playerId}`;
  const cursor = decodeCursor(page?.cursor, pk);
  if (cursor !== null && !cursor.sk.startsWith("DEVICE#")) {
    throw new PersistenceRejectedError("The page cursor is not valid.");
  }
  const after = cursor === null ? "" : cursor.sk.slice("DEVICE#".length);
  const limit = pageLimit(page);
  const mine = [...devices.values()]
    .filter((session) => session.playerId === playerId)
    .sort((left, right) => left.id.localeCompare(right.id));
  const eligible = after === "" ? mine : mine.filter((session) => session.id > after);
  const items = eligible.slice(0, limit);
  const last = items[items.length - 1];
  return {
    items,
    nextCursor:
      last !== undefined && eligible.length > items.length
        ? encodeCursor({ pk, sk: `DEVICE#${last.id}` })
        : null,
  };
}

function deviceMapKey(playerId: string, sessionId: string): string {
  return `${playerId}\n${sessionId}`;
}

function noticeMapKey(playerId: string, publicationKey: string): string {
  return `${playerId}\n${publicationKey}`;
}

function listAchievementAwards(
  stored: Map<string, AchievementAward>,
  playerId: string,
  page: PageRequest | undefined,
) {
  const pk = `PLAYER#${playerId}`;
  const cursor = decodeCursor(page?.cursor, pk);
  if (cursor !== null && !cursor.sk.startsWith("ACH#")) {
    throw new PersistenceRejectedError("The page cursor is not valid.");
  }
  const after = cursor === null ? "" : cursor.sk.slice("ACH#".length);
  const limit = pageLimit(page);
  const mine = [...stored.values()]
    .filter((award) => award.playerId === playerId)
    .sort((left, right) => left.definitionId.localeCompare(right.definitionId));
  const eligible = after === "" ? mine : mine.filter((award) => award.definitionId > after);
  const items = eligible.slice(0, limit);
  const last = items[items.length - 1];
  return {
    items,
    nextCursor:
      last !== undefined && eligible.length > items.length
        ? encodeCursor({ pk, sk: `ACH#${last.definitionId}` })
        : null,
  };
}

function achievementMapKey(playerId: string, definitionId: string): string {
  return `${playerId}\n${definitionId}`;
}

function reportRepository(
  reports: Map<string, PlayerReport>,
  reportQueue: Map<string, PlayerReport>,
  idempotency: Map<string, IdempotencyRecord>,
  saveIdempotency: (record: IdempotencyRecord) => void,
  saveAudit: (record: AuditRecord | null) => void,
): ReportRepository {
  return {
    async findById(id) {
      return reports.get(id) ?? null;
    },
    async listForPlayer(playerId, page) {
      return listOwned(reports, playerId, "REPORT#", page, (report) => report.id);
    },
    async listQueue(page) {
      return listPartition(reportQueue, "MOD#REPORT", "REPORT#", page, (report) => report.id);
    },
    async save(report) {
      reports.set(report.id, report);
    },
    async commitNew(commit: ReportCommit) {
      if (
        reports.has(commit.report.id) ||
        reportQueue.has(commit.report.id) ||
        idempotency.has(commit.idempotency.key)
      ) {
        throw new PersistenceConflictError("conditional_failed");
      }
      reports.set(commit.report.id, commit.report);
      reportQueue.set(commit.report.id, commit.report);
      saveIdempotency(commit.idempotency);
      saveAudit(commit.audit);
    },
    async commitTransition(commit) {
      const current = reports.get(commit.report.id);
      const queued = reportQueue.get(commit.report.id);
      if (
        current === undefined ||
        queued === undefined ||
        current.status !== commit.previousStatus ||
        queued.status !== commit.previousStatus ||
        current.playerId !== commit.report.playerId
      ) {
        throw new PersistenceConflictError("revision_conflict");
      }
      reports.set(commit.report.id, commit.report);
      reportQueue.set(commit.report.id, commit.report);
      saveAudit(commit.audit);
    },
  };
}

function appealRepository(
  appeals: Map<string, StoredAppeal>,
  appealQueue: Map<string, StoredAppeal>,
  idempotency: Map<string, IdempotencyRecord>,
  saveIdempotency: (record: IdempotencyRecord) => void,
  saveAudit: (record: AuditRecord | null) => void,
): AppealRepository {
  return {
    async findByPlayerDecision(playerId, decisionId) {
      const appeal = appeals.get(appealMapKey(playerId, decisionId));
      return appeal ?? null;
    },
    async findForPlayer(playerId, appealId) {
      for (const appeal of appeals.values()) {
        if (appeal.playerId === playerId && appeal.id === appealId) {
          return appeal;
        }
      }
      return null;
    },
    async listForPlayer(playerId, page) {
      return listOwned(appeals, playerId, "APPEAL#", page, (appeal) => appeal.decisionId);
    },
    async listQueue(page) {
      return listPartition(appealQueue, "MOD#APPEAL", "APPEAL#", page, (appeal) => appeal.id);
    },
    async findQueued(appealId) {
      return appealQueue.get(appealId) ?? null;
    },
    async save(appeal) {
      appeals.set(appealMapKey(appeal.playerId, appeal.decisionId), appeal);
    },
    async commitNew(commit: AppealCommit) {
      const key = appealMapKey(commit.appeal.playerId, commit.appeal.decisionId);
      if (
        appeals.has(key) ||
        appealQueue.has(commit.appeal.id) ||
        idempotency.has(commit.idempotency.key)
      ) {
        throw new PersistenceConflictError("conditional_failed");
      }
      appeals.set(key, commit.appeal);
      appealQueue.set(commit.appeal.id, commit.appeal);
      saveIdempotency(commit.idempotency);
      saveAudit(commit.audit);
    },
    async commitTransition(commit) {
      const key = appealMapKey(commit.appeal.playerId, commit.appeal.decisionId);
      const current = appeals.get(key);
      const queued = appealQueue.get(commit.appeal.id);
      if (
        current === undefined ||
        queued === undefined ||
        current.status !== commit.previousStatus ||
        queued.status !== commit.previousStatus ||
        current.id !== commit.appeal.id
      ) {
        throw new PersistenceConflictError("revision_conflict");
      }
      appeals.set(key, commit.appeal);
      appealQueue.set(commit.appeal.id, commit.appeal);
      saveAudit(commit.audit);
    },
  };
}

function listOwned<T extends { readonly playerId: string }>(
  records: Map<string, T>,
  playerId: string,
  prefix: string,
  page: PageRequest | undefined,
  sortValue: (record: T) => string,
) {
  const pk = `PLAYER#${playerId}`;
  const cursor = decodeCursor(page?.cursor, pk);
  if (cursor !== null && !cursor.sk.startsWith(prefix)) {
    throw new PersistenceRejectedError("The page cursor is not valid.");
  }
  const after = cursor === null ? "" : cursor.sk.slice(prefix.length);
  const limit = pageLimit(page);
  const mine = [...records.values()]
    .filter((record) => record.playerId === playerId)
    .sort((left, right) => sortValue(left).localeCompare(sortValue(right)));
  const eligible = after === "" ? mine : mine.filter((record) => sortValue(record) > after);
  const items = eligible.slice(0, limit);
  const last = items[items.length - 1];
  return {
    items,
    nextCursor:
      last !== undefined && eligible.length > items.length
        ? encodeCursor({ pk, sk: `${prefix}${sortValue(last)}` })
        : null,
  };
}

function listPartition<T>(
  records: Map<string, T>,
  pk: string,
  prefix: string,
  page: PageRequest | undefined,
  sortValue: (record: T) => string,
) {
  const cursor = decodeCursor(page?.cursor, pk);
  if (cursor !== null && !cursor.sk.startsWith(prefix)) {
    throw new PersistenceRejectedError("The page cursor is not valid.");
  }
  const after = cursor === null ? "" : cursor.sk.slice(prefix.length);
  const limit = pageLimit(page);
  const ordered = [...records.values()].sort((left, right) =>
    sortValue(left).localeCompare(sortValue(right)),
  );
  const eligible = after === "" ? ordered : ordered.filter((record) => sortValue(record) > after);
  const items = eligible.slice(0, limit);
  const last = items[items.length - 1];
  return {
    items,
    nextCursor:
      last !== undefined && eligible.length > items.length
        ? encodeCursor({ pk, sk: `${prefix}${sortValue(last)}` })
        : null,
  };
}

function appealMapKey(playerId: string, decisionId: string): string {
  return `${playerId}\n${decisionId}`;
}

function awardKey(
  award: Pick<StoredAward, "playerId" | "challengeId" | "challengeVersion">,
): string {
  return `${award.playerId}:${award.challengeId}:${String(award.challengeVersion)}`;
}
