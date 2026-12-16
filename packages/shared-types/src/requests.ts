import type {
  AccountStatus,
  AgeCategory,
  LeaderboardPeriod,
  PlayMode,
  ReportAttachment,
  ReportReason,
  ReportTarget,
} from "./domain.js";

export interface RegistrationBoundaryRequest {
  readonly displayName: string;
  readonly ageCategory: AgeCategory;
  readonly countryCode: string;
  readonly guestSessionId: string | null;
  readonly idempotencyKey: string;
}

export interface ProfileUpdateRequest {
  readonly displayName: string;
}

export interface ChallengeSessionCreateRequest {
  readonly challengeId: string;
  readonly mode: PlayMode;
}

export type AnswerSubmissionRequest =
  | {
      readonly answerId: string;
      readonly idempotencyKey: string;
    }
  | {
      readonly order: readonly string[];
      readonly idempotencyKey: string;
    };

export interface IdempotencyRequest {
  readonly idempotencyKey: string;
}

export interface PrivacyUpdateRequest {
  readonly worldLeaderboardVisibility: boolean;
  readonly showRegisteredCountry: boolean;
  readonly spoilerFreeShareCards: boolean;
}

export interface AiHelperUpdateRequest {
  readonly nudges?: boolean;
  readonly postCaseExplanation?: boolean;
  readonly strictSolo?: boolean;
}

export interface QuietHoursUpdateRequest {
  readonly enabled?: boolean;
  readonly start?: string;
  readonly end?: string;
  readonly timeZone?: string;
}

export interface NotificationUpdateRequest {
  readonly dailyCase?: boolean;
  readonly engagement?: boolean;
  readonly promotionalEmail?: boolean;
  readonly quietHours?: QuietHoursUpdateRequest;
}

export interface LeaderboardReadRequest {
  readonly period: LeaderboardPeriod;
}

export interface ReportCreateRequest {
  readonly target: ReportTarget;
  readonly reason: ReportReason;
  readonly explanation: string;
  readonly idempotencyKey: string;
  readonly attachments: readonly ReportAttachment[];
}

export interface AppealCreateRequest {
  readonly decisionId: string;
  readonly explanation: string;
  readonly idempotencyKey: string;
  readonly attachments: readonly ReportAttachment[];
}

export interface DeletionRequest {
  readonly confirmation: "DELETE";
  readonly idempotencyKey: string;
}

export interface PlayerProfileResponse {
  readonly playerId: string;
  readonly kind: "registered";
  readonly displayName: string;
  readonly ageCategory: AgeCategory;
  readonly countryCode: string;
  readonly emailVerified: boolean;
  readonly status: AccountStatus;
}
