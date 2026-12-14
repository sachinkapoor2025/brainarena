import type { PushDeviceRepository } from "./notifications/push-device-repository.js";
import type { StoredProgression } from "./progression/progression.js";
import type {
  AccountState,
  AchievementAward,
  AuditRecord,
  ContentSummary,
  ContentVersion,
  GuestSession,
  IdempotencyRecord,
  LeaderboardQuery,
  PlayerDeviceSession,
  PlayerReport,
  PublishedChallenge,
  RankingRecord,
  RegisteredPlayer,
  ZoneSlug,
  StoredAppeal,
  StoredAward,
  StoredChallengeSession,
} from "@brainarena/shared-types";

export interface PageRequest {
  readonly limit?: number;
  readonly cursor?: string | null;
}

export interface PageResult<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
}

export interface RegistrationCommit {
  readonly player: RegisteredPlayer;
  readonly idempotency: IdempotencyRecord;
  readonly audit: AuditRecord;
}

export interface GuestMergeCommit {
  readonly session: GuestSession;
  readonly idempotency: IdempotencyRecord;
  readonly audit: AuditRecord | null;
  readonly player?: RegisteredPlayer | null;
  readonly transferProgression?: boolean;
}

export interface DeletionCommit {
  readonly player: RegisteredPlayer;
  readonly state: AccountState;
  readonly idempotency: IdempotencyRecord | null;
  readonly audit: AuditRecord | null;
}

export interface ReportCommit {
  readonly report: PlayerReport;
  readonly idempotency: IdempotencyRecord;
  readonly audit: AuditRecord | null;
}

export interface ReportTransitionCommit {
  readonly previousStatus: PlayerReport["status"];
  readonly report: PlayerReport;
  readonly audit: AuditRecord;
}

export interface AppealTransitionCommit {
  readonly previousStatus: StoredAppeal["status"];
  readonly appeal: StoredAppeal;
  readonly audit: AuditRecord;
}

export interface AppealCommit {
  readonly appeal: StoredAppeal;
  readonly idempotency: IdempotencyRecord;
  readonly audit: AuditRecord | null;
}

export interface ContentRecord {
  readonly version: ContentVersion;
  readonly revision: number;
}

export interface ContentListFilter {
  readonly status?: ContentVersion["status"];
  readonly zone?: ContentVersion["zone"];
  readonly title?: string;
}

export interface ContentCreateCommit {
  readonly record: ContentRecord;
  readonly idempotency: IdempotencyRecord;
  readonly audit: AuditRecord;
}

export interface ContentUpdateCommit {
  readonly previousStatus: ContentVersion["status"];
  readonly record: ContentRecord;
  readonly audit: AuditRecord;
}

export interface ContentNextCommit {
  readonly previousRevision: number;
  readonly record: ContentRecord;
  readonly idempotency: IdempotencyRecord;
  readonly audit: AuditRecord;
}

export interface ContentPublishCommit {
  readonly record: ContentRecord;
  readonly challenge: PublishedChallenge;
  readonly answerId: string;
  readonly idempotency: IdempotencyRecord;
  readonly audit: AuditRecord;
}

export interface ContentRepository {
  find(id: string, version: number): Promise<ContentRecord | null>;
  findLatest(id: string): Promise<ContentRecord | null>;
  listVersions(id: string): Promise<readonly ContentRecord[]>;
  list(filter: ContentListFilter, page?: PageRequest): Promise<PageResult<ContentSummary>>;
  listPage(page?: PageRequest): Promise<PageResult<ContentSummary>>;
  commitCreate(commit: ContentCreateCommit): Promise<void>;
  commitUpdate(commit: ContentUpdateCommit): Promise<void>;
  commitNext(commit: ContentNextCommit): Promise<void>;
  commitPublish(commit: ContentPublishCommit): Promise<void>;
}

export interface AttemptCommit {
  readonly session: StoredChallengeSession;
  readonly award: StoredAward | null;
  readonly idempotency: IdempotencyRecord;
  readonly audit: AuditRecord | null;
  readonly progressionZone?: ZoneSlug | null;
}

export interface SessionProgressCommit {
  readonly base: StoredChallengeSession | null;
  readonly session: StoredChallengeSession;
  readonly idempotency: IdempotencyRecord;
}

export interface GuestCredential {
  readonly hash: string;
  readonly secret: string;
}

export interface GuestSessionRepository {
  findById(id: string): Promise<GuestSession | null>;
  findByCredentialHash(hash: string): Promise<GuestSession | null>;
  save(session: GuestSession): Promise<void>;
  commitMerged(commit: GuestMergeCommit): Promise<void>;
  bindCredential(sessionId: string, credential: GuestCredential): Promise<void>;
  secretFor(sessionId: string): Promise<string | null>;
}

export interface PlayerRepository {
  findById(playerId: string): Promise<RegisteredPlayer | null>;
  findByCognitoSubject(subject: string): Promise<RegisteredPlayer | null>;
  save(player: RegisteredPlayer): Promise<void>;
  commitNew(commit: RegistrationCommit): Promise<void>;
}

export interface ChallengeCatalogueRepository {
  findPublished(challengeId: string): Promise<PublishedChallenge | null>;
  correctAnswerId(challengeId: string): Promise<string | null>;
}

export interface ChallengeSessionRepository {
  findById(sessionId: string): Promise<StoredChallengeSession | null>;
  save(session: StoredChallengeSession): Promise<void>;
  commitProgress(commit: SessionProgressCommit): Promise<void>;
  commitOutcome(commit: AttemptCommit): Promise<void>;
}

export interface LedgerRepository {
  findAward(playerId: string, challengeId: string, version: number): Promise<StoredAward | null>;
  saveAward(award: StoredAward): Promise<void>;
}

export interface ProgressionRepository {
  find(ownerId: string): Promise<StoredProgression | null>;
}

export interface LeaderboardRepository {
  findProjection(query: LeaderboardQuery, page?: PageRequest): Promise<PageResult<RankingRecord>>;
}

export interface AchievementRepository {
  findAwards(playerId: string, page?: PageRequest): Promise<PageResult<AchievementAward>>;
  saveAward(award: AchievementAward): Promise<void>;
}

export type { PushDeviceRepository };

export type SessionPublication = "pending" | "queued";

export interface DeviceSessionRepository {
  findForPlayer(playerId: string, sessionId: string): Promise<PlayerDeviceSession | null>;
  listForPlayer(playerId: string, page?: PageRequest): Promise<PageResult<PlayerDeviceSession>>;
  save(session: PlayerDeviceSession): Promise<void>;
  /**
   * Writes a new session and its notification intent in one commit.
   * `present` means the session was already stored. The intent key is a hash,
   * not the session id.
   */
  commitCreated(
    session: PlayerDeviceSession,
    publicationKey: string,
  ): Promise<"created" | "present">;
  publication(playerId: string, publicationKey: string): Promise<SessionPublication | null>;
  markPublicationQueued(playerId: string, publicationKey: string): Promise<void>;
  revoke(
    playerId: string,
    sessionId: string,
    revokedAt: string,
  ): Promise<{ readonly session: PlayerDeviceSession; readonly wrote: boolean } | null>;
}

export interface ReportRepository {
  findById(id: string): Promise<PlayerReport | null>;
  listForPlayer(playerId: string, page?: PageRequest): Promise<PageResult<PlayerReport>>;
  listQueue(page?: PageRequest): Promise<PageResult<PlayerReport>>;
  save(report: PlayerReport): Promise<void>;
  commitNew(commit: ReportCommit): Promise<void>;
  commitTransition(commit: ReportTransitionCommit): Promise<void>;
}

export interface AppealRepository {
  findByPlayerDecision(playerId: string, decisionId: string): Promise<StoredAppeal | null>;
  findForPlayer(playerId: string, appealId: string): Promise<StoredAppeal | null>;
  listForPlayer(playerId: string, page?: PageRequest): Promise<PageResult<StoredAppeal>>;
  listQueue(page?: PageRequest): Promise<PageResult<StoredAppeal>>;
  findQueued(appealId: string): Promise<StoredAppeal | null>;
  save(appeal: StoredAppeal): Promise<void>;
  commitNew(commit: AppealCommit): Promise<void>;
  commitTransition(commit: AppealTransitionCommit): Promise<void>;
}

export interface DeletionRepository {
  findByPlayer(playerId: string): Promise<AccountState | null>;
  save(playerId: string, state: AccountState): Promise<void>;
  commit(commit: DeletionCommit): Promise<void>;
}

export interface AppRepositories {
  readonly guests: GuestSessionRepository;
  readonly players: PlayerRepository;
  readonly catalogue: ChallengeCatalogueRepository;
  readonly content: ContentRepository;
  readonly sessions: ChallengeSessionRepository;
  readonly ledger: LedgerRepository;
  readonly progression: ProgressionRepository;
  readonly achievements: AchievementRepository;
  readonly idempotency: IdempotencyRepository;
  readonly audit: AuditRepository;
  readonly deletion: DeletionRepository;
  readonly devices: DeviceSessionRepository;
  readonly pushDevices: PushDeviceRepository;
  readonly reports: ReportRepository;
  readonly appeals: AppealRepository;
}

export interface IdempotencyRepository {
  find(key: string): Promise<IdempotencyRecord | null>;
  save(record: IdempotencyRecord): Promise<void>;
}

export interface AuditRepository {
  append(record: AuditRecord): Promise<void>;
}
