export const scoringRuleVersion = "scoring-v1" as const;

export type ScoringRuleVersion = typeof scoringRuleVersion;

export const scoreReasons = ["ranked_solve", "reveal", "replay", "practice", "unsolved"] as const;

export type ScoreReason = (typeof scoreReasons)[number];

export interface ScoreAward {
  readonly ruleVersion: ScoringRuleVersion;
  readonly basePoints: 0 | 60;
  readonly bonusPoints: number;
  readonly hintDeduction: number;
  readonly incorrectDeduction: number;
  readonly finalScore: number;
  readonly eligible: boolean;
  readonly reason: ScoreReason;
}

export const playModes = ["ranked", "replay", "practice"] as const;

export type PlayMode = (typeof playModes)[number];

export const challengeSessionPhases = [
  "created",
  "in_progress",
  "incorrect",
  "solved",
  "revealed",
  "completed",
] as const;

export type ChallengeSessionPhase = (typeof challengeSessionPhases)[number];

export const zoneSlugs = ["mystery", "funny", "idea-lab", "puzzle", "what-if"] as const;

export type ZoneSlug = (typeof zoneSlugs)[number];

export const ageCategories = ["15-17", "18+"] as const;

export type AgeCategory = (typeof ageCategories)[number];

export const accountStatuses = [
  "pending_verification",
  "active",
  "restricted",
  "suspended",
  "deletion_grace",
  "deleted",
] as const;

export type AccountStatus = (typeof accountStatuses)[number];

export const mergeStatuses = [
  "pending",
  "processing",
  "completed",
  "failed",
  "already_transferred",
  "blocked_expired",
] as const;

export type MergeStatus = (typeof mergeStatuses)[number];

export const appealStatuses = ["eligible", "submitted", "under_review", "resolved"] as const;

export type AppealStatus = (typeof appealStatuses)[number];

export const reportTargets = ["profile", "display_name", "idea_lab_submission"] as const;

export type ReportTarget = (typeof reportTargets)[number];

export const reportReasons = ["harassment", "spam", "spoiler", "inappropriate_bio"] as const;

export type ReportReason = (typeof reportReasons)[number];

export const reportStatuses = ["submitted", "under_review", "actioned", "dismissed"] as const;

export type ReportStatus = (typeof reportStatuses)[number];

export const attachmentContentTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
] as const;

export type AttachmentContentType = (typeof attachmentContentTypes)[number];

export const MAX_REPORT_ATTACHMENTS = 3;

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export const rankingUpdateStatuses = [
  "pending",
  "applied",
  "rejected_duplicate",
  "ineligible",
] as const;

export type RankingUpdateStatus = (typeof rankingUpdateStatuses)[number];

export const leaderboardScopes = ["world", "country"] as const;

export type LeaderboardScope = (typeof leaderboardScopes)[number];

export const leaderboardPeriods = ["season", "all-time"] as const;

export type LeaderboardPeriod = (typeof leaderboardPeriods)[number];

export const contentStatuses = ["draft", "submitted", "approved", "published"] as const;

export type ContentStatus = (typeof contentStatuses)[number];

export const contentReviewDecisions = ["approved", "rejected"] as const;

export type ContentReviewDecision = (typeof contentReviewDecisions)[number];

export interface ContentReview {
  readonly decision: ContentReviewDecision;
  readonly reviewerId: string;
  readonly reason: string;
  readonly at: string;
}

export const visualCategories = [
  "scene-investigation",
  "odd-one-out",
  "hidden-object",
  "visual-pattern",
] as const;

export type VisualCategory = (typeof visualCategories)[number];

export const visualSourceTypes = ["image/jpeg", "image/png", "image/webp"] as const;

export type VisualSourceType = (typeof visualSourceTypes)[number];

export const VISUAL_MIN_WIDTH = 960;
export const VISUAL_MIN_HEIGHT = 540;
export const VISUAL_MAX_EDGE = 4096;
export const VISUAL_MAX_BYTES = 4 * 1024 * 1024;
export const VISUAL_PHONE_WIDTH = 800;
export const VISUAL_DESKTOP_WIDTH = 1600;

export interface VisualRegion {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ChoiceOption {
  readonly id: string;
  readonly label: string;
  readonly region?: VisualRegion;
}

export interface VisualAsset {
  readonly id: string;
  readonly alt: string;
  readonly sourceContentType: VisualSourceType;
  readonly width: number;
  readonly height: number;
  readonly uploadKey: string;
  readonly phoneKey?: string;
  readonly desktopKey?: string;
}

export interface SequenceItem {
  readonly id: string;
  readonly label: string;
}

export interface ContentStage {
  readonly id: string;
  readonly prompt: string;
  readonly options: readonly ChoiceOption[];
  readonly answerId: string;
  readonly hint?: string;
}

export interface ContentVersion {
  readonly id: string;
  readonly version: number;
  readonly zone: ZoneSlug;
  readonly title: string;
  readonly answerId: string;
  readonly mechanic?: "choice" | "sequence" | "staged" | "visual";
  readonly category?: VisualCategory;
  readonly asset?: VisualAsset;
  readonly prompt?: string;
  readonly instructions?: string;
  readonly options?: readonly ChoiceOption[];
  readonly items?: readonly SequenceItem[];
  readonly order?: readonly string[];
  readonly stages?: readonly ContentStage[];
  readonly explanation?: string;
  readonly hints?: readonly string[];
  readonly status: ContentStatus;
  readonly authorId: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly submittedAt: string | null;
  readonly review: ContentReview | null;
  readonly publishedAt: string | null;
}

export interface ContentSummary {
  readonly id: string;
  readonly version: number;
  readonly zone: ZoneSlug;
  readonly title: string;
  readonly status: ContentStatus;
  readonly reviewDecision: ContentReviewDecision | null;
  readonly authorId: string;
  readonly updatedAt: string;
}

export const apiErrorCodes = [
  "validation_error",
  "unauthenticated",
  "forbidden",
  "not_found",
  "conflict",
  "duplicate_award",
  "hint_limit",
  "invalid_hint_count",
  "invalid_incorrect_count",
  "invalid_transition",
  "session_expired",
  "client_score_rejected",
  "client_identity_rejected",
  "grace_period_open",
  "appeal_exists",
  "account_unavailable",
  "client_clock_rejected",
  "invalid_progress",
  "policy_unconfigured",
  "verification_required",
] as const;

export type ApiErrorCode = (typeof apiErrorCodes)[number];

export type AuthenticationProvider = "cognito_user_pool";

export interface CognitoIdentityReference {
  readonly provider: AuthenticationProvider;
  readonly subject: string;
}

export interface PrivacyPreferences {
  readonly worldLeaderboardVisibility: boolean;
  readonly showRegisteredCountry: boolean;
  readonly spoilerFreeShareCards: boolean;
}

export interface AiHelperPreferences {
  readonly nudges: boolean;
  readonly postCaseExplanation: boolean;
  readonly strictSolo: boolean;
}

export interface QuietHours {
  readonly enabled: boolean;
  readonly start: string;
  readonly end: string;
  readonly timeZone: string;
}

export interface NotificationPreferences {
  readonly dailyCase: boolean;
  readonly engagement: boolean;
  readonly promotionalEmail: boolean;
  readonly quietHours: QuietHours;
}

export interface RegisteredPlayer {
  readonly playerId: string;
  readonly kind: "registered";
  readonly cognito: CognitoIdentityReference;
  readonly displayName: string;
  readonly ageCategory: AgeCategory;
  readonly countryCode: string;
  readonly emailVerified: boolean;
  readonly status: AccountStatus;
  readonly privacy: PrivacyPreferences;
  readonly aiHelper: AiHelperPreferences;
  readonly notifications: NotificationPreferences;
  readonly mergedGuestSessionIds: readonly string[];
}

export interface AccountState {
  readonly status: AccountStatus;
  readonly graceEndsAt: string | null;
  readonly publicProfileVisible: boolean;
  readonly sessionsRevoked: boolean;
}

export interface GuestProgress {
  readonly seasonPoints: number;
  readonly achievementIds: readonly string[];
  readonly completedChallengeIds: readonly string[];
}

export interface GuestSession {
  readonly kind: "server-issued";
  readonly id: string;
  readonly issuedAt: string;
  readonly lastActivityAt: string;
  readonly tokenExpiresAt: string;
  readonly status: "active" | "expired" | "merged";
  readonly progress: GuestProgress;
  readonly mergedIntoPlayerId: string | null;
  readonly merge: MergeState;
}

export interface GuestPlayer {
  readonly kind: "guest";
  readonly sessionId: string;
}

export interface MergeState {
  readonly status: MergeStatus;
  readonly idempotencyKey: string | null;
  readonly points: number;
  readonly achievementIds: readonly string[];
}

export interface PublishedChoice {
  readonly mechanic: "choice";
  readonly prompt: string;
  readonly options: readonly ChoiceOption[];
  readonly hintCount: number;
}

export interface PublishedSequence {
  readonly mechanic: "sequence";
  readonly prompt: string;
  readonly instructions?: string;
  readonly items: readonly SequenceItem[];
  readonly hintCount: number;
}

export interface PublishedStaged {
  readonly mechanic: "staged";
  readonly prompt: string;
  readonly stageCount: number;
  readonly hintCount: number;
}

export interface PublishedVisual {
  readonly mechanic: "visual";
  readonly category: VisualCategory;
  readonly prompt: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  readonly phoneUrl: string;
  readonly desktopUrl: string;
  readonly options: readonly ChoiceOption[];
  readonly hintCount: number;
}

export interface PublishedChallenge {
  readonly id: string;
  readonly zone: ZoneSlug;
  readonly version: number;
  readonly publication: "published";
  readonly title: string;
  readonly choice?: PublishedChoice;
  readonly sequence?: PublishedSequence;
  readonly staged?: PublishedStaged;
  readonly visual?: PublishedVisual;
}

export type SessionOwner =
  | { readonly kind: "guest"; readonly sessionId: string }
  | { readonly kind: "player"; readonly playerId: string };

export interface StoredChallengeSession {
  readonly id: string;
  readonly owner: SessionOwner;
  readonly challengeId: string;
  readonly challengeVersion: number;
  readonly phase: ChallengeSessionPhase;
  readonly mode: PlayMode;
  readonly hintsUsed: number;
  readonly incorrectCount: number;
  readonly submissionLocked: boolean;
  readonly stageIndex?: number;
  readonly startedAt?: string;
}

export interface AnswerSubmission {
  readonly sessionId: string;
  readonly answerId: string;
  readonly submittedAt: string;
}

export interface HintUsage {
  readonly sessionId: string;
  readonly hintNumber: 1 | 2;
  readonly usedAt: string;
}

export interface SolutionReveal {
  readonly sessionId: string;
  readonly revealedAt: string;
  readonly rankedPoints: 0;
}

export interface ChallengeCompletion {
  readonly sessionId: string;
  readonly completedAt: string;
  readonly award: ScoreAward | null;
}

export interface StoredAward {
  readonly playerId: string;
  readonly challengeId: string;
  readonly challengeVersion: number;
  readonly award: ScoreAward;
}

export interface ZoneProgress {
  readonly zone: ZoneSlug;
  readonly completedCount: number;
  readonly mastery: MasteryRecord;
}

export interface MasteryRecord {
  readonly zone: ZoneSlug;
  readonly completedCount: number;
  readonly thresholds: null;
}

export interface PlayerProgress {
  readonly playerId: string;
  readonly zones: readonly ZoneProgress[];
  readonly seasonPoints: number;
  readonly allTimePoints: number;
}

export interface AchievementDefinition {
  readonly id: string;
  readonly title: string;
}

export interface AchievementAward {
  readonly definitionId: string;
  readonly playerId: string;
  readonly awardedAt: string;
  readonly source: "server";
}

export interface Season {
  readonly id: string;
  readonly startsAt: string;
  readonly endsAt: string;
}

export interface RankingRecord {
  readonly playerId: string;
  readonly scope: LeaderboardScope;
  readonly period: LeaderboardPeriod;
  readonly seasonId: string | null;
  readonly countryCode: string | null;
  readonly points: number;
  readonly rank: number | null;
  readonly updateStatus: RankingUpdateStatus;
}

export interface LeaderboardQuery {
  readonly scope: LeaderboardScope;
  readonly period: LeaderboardPeriod;
  readonly countryCode: string | null;
  readonly seasonId: string | null;
}

export interface PlayerDeviceSession {
  readonly id: string;
  readonly playerId: string;
  readonly createdAt: string;
  readonly lastActiveAt: string;
  readonly absoluteExpiresAt: string;
  readonly revokedAt: string | null;
}

export interface ReportAttachment {
  readonly contentType: AttachmentContentType;
  readonly sizeBytes: number;
}

export interface PlayerReport {
  readonly id: string;
  readonly playerId: string;
  readonly target: ReportTarget;
  readonly reason: ReportReason;
  readonly explanation: string;
  readonly attachments: readonly ReportAttachment[];
  readonly status: ReportStatus;
  readonly submittedAt: string;
  readonly moderatedBy: string | null;
}

export interface StoredAppeal {
  readonly id: string;
  readonly playerId: string;
  readonly decisionId: string;
  readonly explanation: string;
  readonly status: AppealStatus;
  readonly submittedAt: string | null;
  readonly slaDueAt: string | null;
  readonly resolvedAt: string | null;
  readonly withinSla: boolean | null;
  readonly outcome: null;
}

export interface IdempotencyRecord {
  readonly key: string;
  readonly operation:
    | "guest_session_create"
    | "registration"
    | "guest_merge"
    | "challenge_session"
    | "answer"
    | "hint"
    | "reveal"
    | "completion"
    | "ranked_award"
    | "deletion_request"
    | "report"
    | "appeal"
    | "content_create"
    | "content_version"
    | "content_publish";
  readonly requestHash: string;
  readonly responseRef: string;
}

export interface AuditRecord {
  readonly action: string;
  readonly actorId: string;
  readonly at: string;
  readonly clockSource: "server";
}

export const emailTemplateIds = ["welcome"] as const;

export type EmailTemplateId = (typeof emailTemplateIds)[number];

export interface EmailJob {
  readonly jobId: string;
  readonly recipient: string;
  readonly templateId: string;
  readonly templateData: Readonly<Record<string, string>>;
  readonly createdAt: string;
  readonly idempotencyKey: string;
}

export const pushPlatforms = ["android", "ios", "web"] as const;

export type PushPlatform = (typeof pushPlatforms)[number];

export const pushCategories = ["security", "engagement", "daily_case", "promotional"] as const;

export type PushCategory = (typeof pushCategories)[number];

export interface PushDeviceRegistration {
  readonly platform: PushPlatform;
  readonly status: "active" | "inactive";
  readonly updatedAt: string;
}

export interface PushNotificationJob {
  readonly jobId: string;
  readonly playerId: string;
  readonly category: PushCategory;
  readonly templateId: string;
  readonly templateData: Readonly<Record<string, string>>;
  readonly createdAt: string;
  readonly idempotencyKey: string;
}

export interface ApiFieldError {
  readonly field: string;
  readonly message: string;
}
