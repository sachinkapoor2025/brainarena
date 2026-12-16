import type { ApiFieldError } from "./domain.js";

export type { ApiFieldError };
export {
  accountStatuses,
  ageCategories,
  apiErrorCodes,
  appealStatuses,
  attachmentContentTypes,
  challengeSessionPhases,
  contentReviewDecisions,
  emailTemplateIds,
  pushCategories,
  pushPlatforms,
  contentStatuses,
  leaderboardPeriods,
  leaderboardScopes,
  MAX_ATTACHMENT_BYTES,
  MAX_REPORT_ATTACHMENTS,
  mergeStatuses,
  playModes,
  rankingUpdateStatuses,
  reportReasons,
  reportStatuses,
  reportTargets,
  scoreReasons,
  scoringRuleVersion,
  VISUAL_DESKTOP_WIDTH,
  VISUAL_MAX_BYTES,
  VISUAL_MAX_EDGE,
  VISUAL_MIN_HEIGHT,
  VISUAL_MIN_WIDTH,
  VISUAL_PHONE_WIDTH,
  visualCategories,
  visualSourceTypes,
  zoneSlugs,
} from "./domain.js";
export type {
  AccountState,
  AccountStatus,
  AchievementAward,
  AchievementDefinition,
  AgeCategory,
  AiHelperPreferences,
  AnswerSubmission,
  ApiErrorCode,
  AppealStatus,
  AttachmentContentType,
  AuditRecord,
  AuthenticationProvider,
  ChallengeCompletion,
  ChallengeSessionPhase,
  CognitoIdentityReference,
  ChoiceOption,
  ContentStage,
  PublishedVisual,
  VisualAsset,
  VisualCategory,
  VisualRegion,
  VisualSourceType,
  SequenceItem,
  ContentReview,
  ContentReviewDecision,
  ContentStatus,
  ContentSummary,
  ContentVersion,
  EmailJob,
  PushCategory,
  PushDeviceRegistration,
  PushNotificationJob,
  PushPlatform,
  EmailTemplateId,
  GuestPlayer,
  GuestProgress,
  GuestSession,
  HintUsage,
  IdempotencyRecord,
  LeaderboardPeriod,
  LeaderboardQuery,
  LeaderboardScope,
  MasteryRecord,
  MergeState,
  MergeStatus,
  NotificationPreferences,
  PlayerDeviceSession,
  PlayerProgress,
  PlayerReport,
  PlayMode,
  PrivacyPreferences,
  PublishedChallenge,
  PublishedChoice,
  PublishedSequence,
  PublishedStaged,
  QuietHours,
  RankingRecord,
  RankingUpdateStatus,
  RegisteredPlayer,
  ReportAttachment,
  ReportReason,
  ReportStatus,
  ReportTarget,
  ScoreAward,
  ScoreReason,
  ScoringRuleVersion,
  Season,
  SessionOwner,
  SolutionReveal,
  StoredAppeal,
  StoredAward,
  StoredChallengeSession,
  ZoneProgress,
  ZoneSlug,
} from "./domain.js";
export type {
  AiHelperUpdateRequest,
  AnswerSubmissionRequest,
  AppealCreateRequest,
  ChallengeSessionCreateRequest,
  DeletionRequest,
  IdempotencyRequest,
  LeaderboardReadRequest,
  NotificationUpdateRequest,
  PlayerProfileResponse,
  PrivacyUpdateRequest,
  ProfileUpdateRequest,
  QuietHoursUpdateRequest,
  RegistrationBoundaryRequest,
  ReportCreateRequest,
} from "./requests.js";
export { apiAuthRequirements, playerApiContracts } from "./contracts.js";
export type { ApiAuthRequirement, PlayerApiContract, PlayerContractId } from "./contracts.js";

export const adminRoles = [
  "super_admin",
  "content_manager",
  "reviewer",
  "operations_manager",
] as const;

export type AdminRole = (typeof adminRoles)[number];

export interface ApiErrorBody {
  readonly code: string;
  readonly message: string;
  readonly details?: readonly ApiFieldError[];
}

export interface ApiSuccess<T> {
  readonly ok: true;
  readonly data: T;
}

export interface ApiFailure {
  readonly ok: false;
  readonly error: ApiErrorBody;
}

export type ApiResult<T> = ApiSuccess<T> | ApiFailure;

export interface HealthData {
  readonly service: "api";
  readonly phase: "foundation";
  readonly productRoutesEnabled: boolean;
}
