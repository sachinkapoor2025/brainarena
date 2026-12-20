import type {
  AnswerSubmissionRequest,
  DeletionRequest,
  EmailJob,
  PushNotificationJob,
  PlayerProfileResponse,
  RegistrationBoundaryRequest,
  ScoreAward,
} from "@brainarena/shared-types";
import {
  accountStatuses,
  ageCategories,
  apiErrorCodes,
  attachmentContentTypes,
  contentStatuses,
  VISUAL_MAX_BYTES,
  VISUAL_MAX_EDGE,
  VISUAL_MIN_HEIGHT,
  VISUAL_MIN_WIDTH,
  visualCategories,
  visualSourceTypes,
  pushCategories,
  pushPlatforms,
  leaderboardPeriods,
  MAX_ATTACHMENT_BYTES,
  playModes,
  zoneSlugs,
  reportReasons,
  reportTargets,
  scoreReasons,
  scoringRuleVersion,
} from "@brainarena/shared-types";
import { z } from "zod";

const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const idempotencyKey = z.string().regex(/^[A-Za-z0-9_-]{8,80}$/);
const countryCode = z.string().regex(/^[A-Z]{2}$/);
const displayName = z.string().trim().min(2).max(32);
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const explanation = z.string().trim().min(1).max(2000);

export const attachmentSchema = z
  .object({
    contentType: z.enum(attachmentContentTypes),
    sizeBytes: z.number().int().positive().max(MAX_ATTACHMENT_BYTES),
  })
  .strict();

export const guestSessionCreateSchema = z.object({}).strict();

const authEmail = z
  .string()
  .trim()
  .min(3)
  .max(254)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
const authPassword = z.string().min(8).max(128);
const authCode = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9]{4,12}$/);

const authName = z.string().trim().min(2).max(80);

export const authSignUpSchema = z
  .object({
    email: authEmail,
    password: authPassword,
    name: authName.optional(),
  })
  .strict();

export const authConfirmSchema = z
  .object({
    email: authEmail,
    code: authCode,
  })
  .strict();

export const authSignInSchema = z
  .object({
    email: authEmail,
    password: authPassword,
  })
  .strict();

export const authForgotPasswordSchema = z
  .object({
    email: authEmail,
  })
  .strict();

export const authConfirmForgotPasswordSchema = z
  .object({
    email: authEmail,
    code: authCode,
    password: authPassword,
  })
  .strict();

export const registrationBoundarySchema = z
  .object({
    displayName,
    ageCategory: z.enum(ageCategories),
    countryCode,
    guestSessionId: identifier.nullable(),
    idempotencyKey,
  })
  .strict();

export const profileUpdateSchema = z.object({ displayName }).strict();

export const challengeSessionCreateSchema = z
  .object({
    challengeId: identifier,
    mode: z.enum(playModes),
  })
  .strict();

export const answerSubmissionSchema = z.union([
  z
    .object({
      answerId: identifier,
      idempotencyKey,
    })
    .strict(),
  z
    .object({
      order: z.array(identifier).min(2).max(8).readonly(),
      idempotencyKey,
    })
    .strict(),
]);

export const idempotencySchema = z.object({ idempotencyKey }).strict();

const contentTitle = z.string().trim().min(1).max(120);
const contentRevision = z.number().int().positive();

function refinePlayableContent(
  value: {
    readonly mechanic?: "choice" | "sequence" | "staged" | "visual";
    readonly category?: string;
    readonly asset?: {
      readonly id: string;
      readonly alt: string;
      readonly sourceContentType: string;
      readonly width: number;
      readonly height: number;
      readonly uploadKey: string;
    };
    readonly prompt?: string;
    readonly instructions?: string;
    readonly options?: readonly { readonly id: string; readonly label: string }[];
    readonly items?: readonly { readonly id: string; readonly label: string }[];
    readonly order?: readonly string[];
    readonly stages?: readonly {
      readonly id: string;
      readonly prompt: string;
      readonly options: readonly { readonly id: string; readonly label: string }[];
      readonly answerId: string;
      readonly hint?: string;
    }[];
    readonly answerId?: string;
    readonly explanation?: string;
    readonly hints?: readonly string[];
  },
  ctx: z.RefinementCtx,
): void {
  const hasPlayableFields =
    value.prompt !== undefined ||
    value.instructions !== undefined ||
    value.options !== undefined ||
    value.items !== undefined ||
    value.order !== undefined ||
    value.stages !== undefined ||
    value.explanation !== undefined ||
    value.category !== undefined ||
    value.asset !== undefined ||
    (value.hints !== undefined && value.hints.length > 0);
  if (value.mechanic === undefined) {
    if (value.answerId === undefined) {
      ctx.addIssue({ code: "custom", path: ["answerId"], message: "Enter an answer id." });
    }
    if (hasPlayableFields) {
      ctx.addIssue({
        code: "custom",
        path: ["mechanic"],
        message: "Legacy content has one answer id.",
      });
    }
    return;
  }
  if (value.mechanic === "choice") {
    refineChoice(value, ctx);
    return;
  }
  if (value.mechanic === "sequence") {
    refineSequence(value, ctx);
    return;
  }
  if (value.mechanic === "staged") {
    refineStaged(value, ctx);
    return;
  }
  refineVisual(value, ctx);
}

function refineChoice(
  value: {
    readonly category?: string;
    readonly asset?: unknown;
    readonly prompt?: string;
    readonly instructions?: string;
    readonly options?: readonly {
      readonly id: string;
      readonly label: string;
      readonly region?: unknown;
    }[];
    readonly items?: readonly { readonly id: string; readonly label: string }[];
    readonly order?: readonly string[];
    readonly stages?: readonly unknown[];
    readonly answerId?: string;
    readonly explanation?: string;
    readonly hints?: readonly string[];
  },
  ctx: z.RefinementCtx,
): void {
  if (
    value.items !== undefined ||
    value.order !== undefined ||
    value.instructions !== undefined ||
    value.stages !== undefined ||
    value.category !== undefined ||
    value.asset !== undefined ||
    value.options?.some((option) => option.region !== undefined) === true
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["mechanic"],
      message: "Multiple choice uses options.",
    });
  }
  if (value.prompt === undefined) {
    ctx.addIssue({ code: "custom", path: ["prompt"], message: "Enter a question." });
  }
  if (value.answerId === undefined) {
    ctx.addIssue({ code: "custom", path: ["answerId"], message: "Choose a correct option." });
  }
  if (value.options === undefined || value.options.length < 2) {
    ctx.addIssue({
      code: "custom",
      path: ["options"],
      message: "Enter at least two options.",
    });
  }
  if (value.explanation === undefined) {
    ctx.addIssue({ code: "custom", path: ["explanation"], message: "Enter an explanation." });
  }
  const options = value.options ?? [];
  const ids = options.map((option) => option.id);
  if (new Set(ids).size !== ids.length) {
    ctx.addIssue({ code: "custom", path: ["options"], message: "Option ids must be unique." });
  }
  if (value.answerId !== undefined && options.length >= 2 && !ids.includes(value.answerId)) {
    ctx.addIssue({
      code: "custom",
      path: ["answerId"],
      message: "Choose a correct option.",
    });
  }
  const correct = options.find((option) => option.id === value.answerId);
  if (
    correct !== undefined &&
    value.hints?.some((hint) => hint.toLocaleLowerCase() === correct.label.toLocaleLowerCase()) ===
      true
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["hints"],
      message: "A hint cannot reveal the answer.",
    });
  }
}

function refineSequence(
  value: {
    readonly category?: string;
    readonly asset?: unknown;
    readonly prompt?: string;
    readonly options?: readonly { readonly id: string; readonly label: string }[];
    readonly items?: readonly { readonly id: string; readonly label: string }[];
    readonly order?: readonly string[];
    readonly stages?: readonly unknown[];
    readonly answerId?: string;
    readonly explanation?: string;
    readonly hints?: readonly string[];
  },
  ctx: z.RefinementCtx,
): void {
  if (
    value.options !== undefined ||
    value.answerId !== undefined ||
    value.stages !== undefined ||
    value.category !== undefined ||
    value.asset !== undefined
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["mechanic"],
      message: "Sequence content uses a private order.",
    });
  }
  if (value.prompt === undefined) {
    ctx.addIssue({ code: "custom", path: ["prompt"], message: "Enter a question." });
  }
  if (value.explanation === undefined) {
    ctx.addIssue({ code: "custom", path: ["explanation"], message: "Enter an explanation." });
  }
  if (value.items === undefined || value.items.length < 2) {
    ctx.addIssue({ code: "custom", path: ["items"], message: "Enter at least two items." });
  }
  const items = value.items ?? [];
  const ids = items.map((item) => item.id);
  if (new Set(ids).size !== ids.length) {
    ctx.addIssue({ code: "custom", path: ["items"], message: "Item ids must be unique." });
  }
  const order = value.order ?? [];
  if (items.length >= 2 && !sameMembers(ids, order)) {
    ctx.addIssue({
      code: "custom",
      path: ["order"],
      message: "The correct order must include every item once.",
    });
  }
  const labels = order.map((id) => items.find((item) => item.id === id)?.label ?? "");
  const revealed = new Set(
    [labels.join(", "), labels.join("\n")].map((text) => text.toLocaleLowerCase()),
  );
  if (value.hints?.some((hint) => revealed.has(hint.toLocaleLowerCase())) === true) {
    ctx.addIssue({
      code: "custom",
      path: ["hints"],
      message: "A hint cannot reveal the answer.",
    });
  }
}

function refineStaged(
  value: {
    readonly prompt?: string;
    readonly instructions?: string;
    readonly options?: readonly unknown[];
    readonly items?: readonly unknown[];
    readonly order?: readonly string[];
    readonly stages?: readonly {
      readonly id: string;
      readonly options: readonly {
        readonly id: string;
        readonly label: string;
        readonly region?: unknown;
      }[];
      readonly answerId: string;
      readonly hint?: string;
    }[];
    readonly category?: string;
    readonly asset?: unknown;
    readonly answerId?: string;
    readonly explanation?: string;
    readonly hints?: readonly string[];
  },
  ctx: z.RefinementCtx,
): void {
  if (
    value.options !== undefined ||
    value.items !== undefined ||
    value.order !== undefined ||
    value.instructions !== undefined ||
    value.answerId !== undefined ||
    value.hints !== undefined ||
    value.category !== undefined ||
    value.asset !== undefined ||
    value.stages?.some((stage) => stage.options.some((option) => option.region !== undefined)) ===
      true
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["mechanic"],
      message: "Staged content keeps each answer on its stage.",
    });
  }
  if (value.prompt === undefined) {
    ctx.addIssue({ code: "custom", path: ["prompt"], message: "Enter a question." });
  }
  if (value.explanation === undefined) {
    ctx.addIssue({ code: "custom", path: ["explanation"], message: "Enter an explanation." });
  }
  const stages = value.stages ?? [];
  if (stages.length < 3) {
    ctx.addIssue({ code: "custom", path: ["stages"], message: "Enter at least three stages." });
  }
  const stageIds = stages.map((stage) => stage.id);
  if (new Set(stageIds).size !== stageIds.length) {
    ctx.addIssue({ code: "custom", path: ["stages"], message: "Stage ids must be unique." });
  }
  const optionIds: string[] = [];
  for (const [index, stage] of stages.entries()) {
    const ids = stage.options.map((option) => option.id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: "custom",
        path: ["stages", index, "options"],
        message: "Option ids must be unique.",
      });
    }
    if (!ids.includes(stage.answerId)) {
      ctx.addIssue({
        code: "custom",
        path: ["stages", index, "answerId"],
        message: "Choose a correct option.",
      });
    }
    const correct = stage.options.find((option) => option.id === stage.answerId);
    if (
      correct !== undefined &&
      stage.hint !== undefined &&
      stage.hint.toLocaleLowerCase() === correct.label.toLocaleLowerCase()
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["stages", index, "hint"],
        message: "A hint cannot reveal the answer.",
      });
    }
    optionIds.push(...ids);
  }
  if (new Set(optionIds).size !== optionIds.length) {
    ctx.addIssue({
      code: "custom",
      path: ["stages"],
      message: "Option ids must be unique.",
    });
  }
}

function sameMembers(ids: readonly string[], order: readonly string[]): boolean {
  if (ids.length !== order.length || new Set(order).size !== order.length) {
    return false;
  }
  return order.every((id) => ids.includes(id));
}

function refineVisual(
  value: {
    readonly category?: string;
    readonly asset?: {
      readonly alt: string;
      readonly width: number;
      readonly height: number;
    };
    readonly prompt?: string;
    readonly instructions?: string;
    readonly options?: readonly {
      readonly id: string;
      readonly label: string;
      readonly region?: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
      };
    }[];
    readonly items?: readonly unknown[];
    readonly order?: readonly string[];
    readonly stages?: readonly unknown[];
    readonly answerId?: string;
    readonly explanation?: string;
    readonly hints?: readonly string[];
  },
  ctx: z.RefinementCtx,
): void {
  if (
    value.items !== undefined ||
    value.order !== undefined ||
    value.instructions !== undefined ||
    value.stages !== undefined
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["mechanic"],
      message: "A visual puzzle uses one scene and one answer.",
    });
  }
  if (value.category === undefined) {
    ctx.addIssue({ code: "custom", path: ["category"], message: "Choose a visual category." });
  }
  if (value.prompt === undefined) {
    ctx.addIssue({ code: "custom", path: ["prompt"], message: "Enter a question." });
  }
  if (value.answerId === undefined) {
    ctx.addIssue({ code: "custom", path: ["answerId"], message: "Choose a correct option." });
  }
  if (value.explanation === undefined) {
    ctx.addIssue({ code: "custom", path: ["explanation"], message: "Enter an explanation." });
  }
  if (value.options === undefined || value.options.length < 2) {
    ctx.addIssue({ code: "custom", path: ["options"], message: "Enter at least two options." });
  }
  const options = value.options ?? [];
  const ids = options.map((option) => option.id);
  if (new Set(ids).size !== ids.length) {
    ctx.addIssue({ code: "custom", path: ["options"], message: "Option ids must be unique." });
  }
  if (value.answerId !== undefined && options.length >= 2 && !ids.includes(value.answerId)) {
    ctx.addIssue({ code: "custom", path: ["answerId"], message: "Choose a correct option." });
  }
  const correct = options.find((option) => option.id === value.answerId);
  if (
    correct !== undefined &&
    value.hints?.some((hint) => hint.toLocaleLowerCase() === correct.label.toLocaleLowerCase()) ===
      true
  ) {
    ctx.addIssue({ code: "custom", path: ["hints"], message: "A hint cannot reveal the answer." });
  }
  if (
    value.asset !== undefined &&
    correct !== undefined &&
    revealsAnswer(value.asset.alt, correct.label)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["asset", "alt"],
      message: "Alt text cannot reveal the answer.",
    });
  }
  if (value.asset !== undefined && value.asset.width <= value.asset.height) {
    ctx.addIssue({
      code: "custom",
      path: ["asset", "width"],
      message: "The scene image must be landscape.",
    });
  }
  options.forEach((option, index) => {
    const region = option.region;
    if (region === undefined) {
      return;
    }
    if (region.x + region.width > 100 || region.y + region.height > 100) {
      ctx.addIssue({
        code: "custom",
        path: ["options", index, "region"],
        message: "A region must stay inside the image.",
      });
    }
  });
}

function revealsAnswer(text: string, label: string): boolean {
  const normalized = label.trim().toLocaleLowerCase();
  return normalized.length > 0 && text.toLocaleLowerCase().includes(normalized);
}

const regionSchema = z
  .object({
    x: z.number().min(0).max(100),
    y: z.number().min(0).max(100),
    width: z.number().positive().max(100),
    height: z.number().positive().max(100),
  })
  .strict();

const choiceOptionSchema = z
  .object({
    id: identifier,
    label: z.string().trim().min(1).max(120),
    region: regionSchema.optional(),
  })
  .strict();

const visualAssetSchema = z
  .object({
    id: identifier,
    alt: z.string().trim().min(1).max(300),
    sourceContentType: z.enum(visualSourceTypes),
    width: z.number().int().min(VISUAL_MIN_WIDTH).max(VISUAL_MAX_EDGE),
    height: z.number().int().min(VISUAL_MIN_HEIGHT).max(VISUAL_MAX_EDGE),
    uploadKey: z.string().regex(/^uploads\/[A-Za-z0-9_-]{1,80}\/[A-Za-z0-9_-]{1,80}\/source$/),
  })
  .strict();

const contentStageSchema = z
  .object({
    id: identifier,
    prompt: z.string().trim().min(1).max(500),
    options: z.array(choiceOptionSchema).min(2).max(6),
    answerId: identifier,
    hint: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

const playableContent = {
  mechanic: z
    .union([z.literal("choice"), z.literal("sequence"), z.literal("staged"), z.literal("visual")])
    .optional(),
  zone: z.enum(zoneSlugs),
  title: contentTitle,
  category: z.enum(visualCategories).optional(),
  asset: visualAssetSchema.optional(),
  prompt: z.string().trim().min(1).max(500).optional(),
  instructions: z.string().trim().min(1).max(500).optional(),
  options: z.array(choiceOptionSchema).max(8).optional(),
  items: z.array(choiceOptionSchema).max(8).optional(),
  order: z.array(identifier).max(8).optional(),
  stages: z.array(contentStageSchema).max(8).optional(),
  answerId: identifier.optional(),
  explanation: z.string().trim().min(1).max(2000).optional(),
  hints: z.array(z.string().trim().min(1).max(200)).max(2).optional(),
};

export const contentDraftSchema = z
  .object({ ...playableContent, idempotencyKey })
  .strict()
  .superRefine(refinePlayableContent);

export const contentSaveSchema = z
  .object({ ...playableContent, revision: contentRevision })
  .strict()
  .superRefine(refinePlayableContent);

export const contentNextSchema = z
  .object({ ...playableContent, revision: contentRevision, idempotencyKey })
  .strict()
  .superRefine(refinePlayableContent);

export const contentRevisionSchema = z.object({ revision: contentRevision }).strict();

export const contentApproveSchema = z
  .object({
    revision: contentRevision,
    reason: explanation.optional(),
  })
  .strict();

export const contentRejectSchema = z
  .object({
    revision: contentRevision,
    reason: explanation,
  })
  .strict();

export const visualUploadSchema = z
  .object({
    contentType: z.enum(visualSourceTypes),
    sizeBytes: z.number().int().positive().max(VISUAL_MAX_BYTES),
  })
  .strict();

export const visualCompleteSchema = z
  .object({
    assetId: identifier,
    alt: z.string().trim().min(1).max(300),
    revision: contentRevision,
  })
  .strict();

export const contentPublishSchema = z
  .object({
    revision: contentRevision,
    idempotencyKey,
  })
  .strict();

export const contentListSchema = z
  .object({
    status: z.enum(contentStatuses).optional(),
    zone: z.enum(zoneSlugs).optional(),
    q: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export const ledgerLookupSchema = z
  .object({
    playerId: identifier,
    challengeId: identifier,
    version: z.number().int().positive().max(999999),
  })
  .strict();

export const achievementHistorySchema = z
  .object({
    playerId: identifier,
  })
  .strict();

export const privacyUpdateSchema = z
  .object({
    worldLeaderboardVisibility: z.boolean(),
    showRegisteredCountry: z.boolean(),
    spoilerFreeShareCards: z.boolean(),
  })
  .strict();

export const aiHelperUpdateSchema = z
  .object({
    nudges: z.boolean().optional(),
    postCaseExplanation: z.boolean().optional(),
    strictSolo: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((item) => item !== undefined));

export const quietHoursUpdateSchema = z
  .object({
    enabled: z.boolean().optional(),
    start: clockTime.optional(),
    end: clockTime.optional(),
    timeZone: z.string().min(1).max(64).optional(),
  })
  .strict();

export const notificationUpdateSchema = z
  .object({
    dailyCase: z.boolean().optional(),
    engagement: z.boolean().optional(),
    promotionalEmail: z.boolean().optional(),
    quietHours: quietHoursUpdateSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.dailyCase !== undefined ||
      value.engagement !== undefined ||
      value.promotionalEmail !== undefined ||
      value.quietHours !== undefined,
  );

export const leaderboardReadSchema = z
  .object({
    period: z.enum(leaderboardPeriods),
  })
  .strict();

export const reportCreateSchema = z
  .object({
    target: z.enum(reportTargets),
    reason: z.enum(reportReasons),
    explanation,
    idempotencyKey,
    attachments: z.array(attachmentSchema).max(3),
  })
  .strict();

export const appealCreateSchema = z
  .object({
    decisionId: identifier,
    explanation,
    idempotencyKey,
    attachments: z.array(attachmentSchema).max(3),
  })
  .strict();

export const deletionRequestSchema = z
  .object({
    confirmation: z.literal("DELETE"),
    idempotencyKey,
  })
  .strict();

export const deletionCancelSchema = z.object({}).strict();

export const sessionRevokeSchema = z.object({}).strict();

export const playerProfileSchema = z
  .object({
    playerId: identifier,
    kind: z.literal("registered"),
    displayName,
    ageCategory: z.enum(ageCategories),
    countryCode,
    emailVerified: z.boolean(),
    status: z.enum(accountStatuses),
  })
  .strict();

export const scoreAwardSchema = z
  .object({
    ruleVersion: z.literal(scoringRuleVersion),
    basePoints: z.union([z.literal(0), z.literal(60)]),
    bonusPoints: z.number().int().min(0).max(40),
    hintDeduction: z.number().int().min(0),
    incorrectDeduction: z.number().int().min(0),
    finalScore: z.number().int().min(0).max(100),
    eligible: z.boolean(),
    reason: z.enum(scoreReasons),
  })
  .strict()
  .refine((award) => {
    if (!award.eligible) {
      return (
        award.finalScore === 0 &&
        award.basePoints === 0 &&
        award.bonusPoints === 0 &&
        award.hintDeduction === 0 &&
        award.incorrectDeduction === 0 &&
        award.reason !== "ranked_solve"
      );
    }
    return (
      award.basePoints === 60 &&
      award.reason === "ranked_solve" &&
      award.finalScore === 60 + award.bonusPoints &&
      award.bonusPoints === Math.max(0, 40 - award.hintDeduction - award.incorrectDeduction)
    );
  }, "score award breaks scoring-v1");

export const apiFailureSchema = z
  .object({
    ok: z.literal(false),
    error: z
      .object({
        code: z.enum(apiErrorCodes),
        message: z.string().min(1),
        details: z
          .array(
            z
              .object({
                field: z.string().min(1),
                message: z.string().min(1),
              })
              .strict(),
          )
          .optional(),
      })
      .strict(),
  })
  .strict();

type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
type Assert<T extends true> = T;
type _RegistrationMatches = Assert<
  Equal<RegistrationBoundaryRequest, z.infer<typeof registrationBoundarySchema>>
>;
type _AnswerMatches = Assert<
  Equal<AnswerSubmissionRequest, z.infer<typeof answerSubmissionSchema>>
>;
type _DeletionMatches = Assert<Equal<DeletionRequest, z.infer<typeof deletionRequestSchema>>>;
type _ProfileMatches = Assert<Equal<PlayerProfileResponse, z.infer<typeof playerProfileSchema>>>;
type _AwardMatches = Assert<Equal<ScoreAward, z.infer<typeof scoreAwardSchema>>>;

const emailAddress = z
  .string()
  .trim()
  .min(3)
  .max(254)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
const emailTimestamp = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/);
const secretKey =
  /password|token|secret|credential|authorization|recovery|verification|smtp|bearer|jwt/i;

function emailJobHasSecretKey(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some((item) => emailJobHasSecretKey(item));
  }
  if (typeof value !== "object" || value === null) {
    return false;
  }
  return Object.entries(value).some(([key, child]) => {
    const normalized = key.toLowerCase();
    return secretKey.test(normalized) || normalized === "code" || emailJobHasSecretKey(child);
  });
}

export const emailJobSchema = z
  .object({
    jobId: identifier,
    recipient: emailAddress,
    templateId: z.string().regex(/^[a-z0-9_-]{1,40}$/),
    templateData: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,31}$/), z.string().max(200)),
    createdAt: emailTimestamp,
    idempotencyKey,
  })
  .strict()
  .refine((job) => !emailJobHasSecretKey(job), "Email jobs cannot carry authentication secrets.");

type _EmailJobMatches = Assert<Equal<EmailJob, z.infer<typeof emailJobSchema>>>;

const pushToken = z
  .string()
  .min(8)
  .max(4096)
  .refine((value) => !/\s/u.test(value), "A push token cannot contain whitespace.");

export const pushDeviceRegistrationSchema = z
  .object({
    platform: z.enum(pushPlatforms),
    pushToken,
    previousPushToken: pushToken.optional(),
    idempotencyKey,
  })
  .strict();

export const pushDeviceDeactivationSchema = z
  .object({
    pushToken,
    idempotencyKey,
  })
  .strict();

export const pushNotificationJobSchema = z
  .object({
    jobId: identifier,
    playerId: identifier,
    category: z.enum(pushCategories),
    templateId: z.string().regex(/^[a-z0-9_]{1,40}$/),
    templateData: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9]{0,31}$/), z.string().max(200)),
    createdAt: emailTimestamp,
    idempotencyKey,
  })
  .strict()
  .refine((job) => !emailJobHasSecretKey(job), "Push jobs cannot carry authentication secrets.");

type _PushJobMatches = Assert<
  Equal<PushNotificationJob, z.infer<typeof pushNotificationJobSchema>>
>;
