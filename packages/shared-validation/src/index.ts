import type { AdminRole } from "@brainarena/shared-types";
import { adminRoles } from "@brainarena/shared-types";
import { z } from "zod";

export const adminRoleSchema = z.enum(adminRoles);

export const healthDataSchema = z.object({
  service: z.literal("api"),
  phase: z.literal("foundation"),
  productRoutesEnabled: z.boolean(),
});

export {
  aiHelperUpdateSchema,
  authConfirmForgotPasswordSchema,
  authConfirmSchema,
  authForgotPasswordSchema,
  authSignInSchema,
  authSignUpSchema,
  answerSubmissionSchema,
  apiFailureSchema,
  appealCreateSchema,
  attachmentSchema,
  challengeSessionCreateSchema,
  contentApproveSchema,
  contentDraftSchema,
  contentListSchema,
  contentNextSchema,
  contentPublishSchema,
  visualCompleteSchema,
  visualUploadSchema,
  contentRejectSchema,
  contentRevisionSchema,
  contentSaveSchema,
  deletionCancelSchema,
  deletionRequestSchema,
  emailJobSchema,
  pushDeviceDeactivationSchema,
  pushDeviceRegistrationSchema,
  pushNotificationJobSchema,
  guestSessionCreateSchema,
  idempotencySchema,
  leaderboardReadSchema,
  achievementHistorySchema,
  ledgerLookupSchema,
  notificationUpdateSchema,
  playerProfileSchema,
  privacyUpdateSchema,
  quietHoursUpdateSchema,
  profileUpdateSchema,
  registrationBoundarySchema,
  reportCreateSchema,
  scoreAwardSchema,
  sessionRevokeSchema,
} from "./schemas.js";

type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
type Assert<T extends true> = T;
type _AdminRoleMatchesSchema = Assert<Equal<AdminRole, z.infer<typeof adminRoleSchema>>>;
