import type { AdminRole } from "@brainarena/shared-types";
import {
  adminCapabilities,
  authorizeAdmin,
  type AdminCapability,
} from "../admin-access/permissions.js";
import { emailDeliveryReason } from "../operations/operations-service.js";
import { serviceError, type ServiceResult } from "../result.js";

export interface PlatformActor {
  readonly subject: string;
  readonly role: AdminRole;
}

const roles = ["content_manager", "reviewer", "operations_manager", "super_admin"] as const;

const labels: Record<AdminCapability, string> = {
  draft_content: "Drafts, versions, and submit",
  approve_content: "Approve another author's submission",
  publish: "Publish",
  view_moderation: "View moderation",
  moderate: "Moderate",
  decide_appeal: "Decide another administrator's appeal",
  dlq_override: "DLQ override",
  recalculate_mastery: "Mastery recalculation",
  assign_roles: "Assign roles",
};

const identityFields = [
  "role",
  "actorId",
  "subject",
  "sub",
  "groups",
  "outcome",
  "status",
] as const;
const clockFields = ["at", "timestamp", "createdAt"] as const;

export const leaderboardReason =
  "World and country reads are registered. No season is active, a lifetime ranking is not configured, score editing is not registered, and drift is not calculated.";

export const analyticsReason =
  "No analytics source is stored. Traffic and country breakdowns are not recorded.";

export const budgetReason =
  "No budget source is connected. The approved alerts are email-only at 50, 80, and 100 percent and do not stop gameplay.";

export const settingsReason =
  "Role assignment and privileged settings are not registered. The environment badge is not a switcher.";

export interface PlatformStatus {
  readonly viewer: PlatformActor;
  readonly leaderboards: {
    readonly available: false;
    readonly drift: null;
    readonly reason: string;
  };
  readonly communications: { readonly available: false; readonly reason: string };
  readonly analytics: { readonly available: false; readonly reason: string };
  readonly budget: {
    readonly available: false;
    readonly spend: null;
    readonly alertPercents: readonly [50, 80, 100];
    readonly reason: string;
  };
  readonly settings: { readonly available: false; readonly reason: string };
  readonly matrix: {
    readonly grants: false;
    readonly roles: typeof roles;
    readonly rows: readonly {
      readonly capability: AdminCapability;
      readonly label: string;
      readonly allowed: Record<(typeof roles)[number], boolean>;
    }[];
    readonly selfApprovalAllowed: boolean;
    readonly selfAppealAllowed: boolean;
  };
  readonly actions: readonly [];
}

export function createPlatformService() {
  return {
    snapshot(
      actor: PlatformActor,
      query: Readonly<Record<string, string | undefined>>,
    ): ServiceResult<PlatformStatus> {
      const rejected = rejectFields(query);
      if (rejected !== null) {
        return rejected;
      }
      return { ok: true, data: statusOf(actor) };
    },
    mutate(actor: PlatformActor, untrusted: unknown): ServiceResult<never> {
      void actor;
      if (!isRecord(untrusted)) {
        return serviceError("validation_error", "The request is not valid.");
      }
      const rejected = rejectFields(untrusted);
      if (rejected !== null) {
        return rejected;
      }
      return serviceError(
        "not_found",
        "No platform setting, metric, or role change is registered.",
      );
    },
  };
}

function statusOf(actor: PlatformActor): PlatformStatus {
  return {
    viewer: { subject: actor.subject, role: actor.role },
    leaderboards: { available: false, drift: null, reason: leaderboardReason },
    communications: { available: false, reason: emailDeliveryReason },
    analytics: { available: false, reason: analyticsReason },
    budget: { available: false, spend: null, alertPercents: [50, 80, 100], reason: budgetReason },
    settings: { available: false, reason: settingsReason },
    matrix: matrixOf(),
    actions: [],
  };
}

function matrixOf(): PlatformStatus["matrix"] {
  const rows = adminCapabilities.map((capability) => ({
    capability,
    label: labels[capability],
    allowed: {
      content_manager: allowed("content_manager", capability),
      reviewer: allowed("reviewer", capability),
      operations_manager: allowed("operations_manager", capability),
      super_admin: allowed("super_admin", capability),
    },
  }));
  const selfApprovalAllowed = roles.some(
    (role) =>
      authorizeAdmin({
        role,
        roleSource: "server",
        capability: "approve_content",
        actorId: "same-author",
        resourceAuthorId: "same-author",
      }).allowed,
  );
  const selfAppealAllowed = roles.some(
    (role) =>
      authorizeAdmin({
        role,
        roleSource: "server",
        capability: "decide_appeal",
        actorId: "same-actor",
        appealOriginActorId: "same-actor",
      }).allowed,
  );
  return { grants: false, roles, rows, selfApprovalAllowed, selfAppealAllowed };
}

function allowed(role: (typeof roles)[number], capability: AdminCapability): boolean {
  return authorizeAdmin({
    role,
    roleSource: "server",
    capability,
    actorId: "map-actor",
    resourceAuthorId: capability === "approve_content" ? "other-author" : undefined,
    appealOriginActorId: capability === "decide_appeal" ? "other-actor" : undefined,
  }).allowed;
}

function rejectFields(fields: Readonly<Record<string, unknown>>): ServiceResult<never> | null {
  for (const key of Object.keys(fields)) {
    if (identityFields.includes(key as (typeof identityFields)[number])) {
      return serviceError("client_identity_rejected", "The server assigns identity.");
    }
    if (clockFields.includes(key as (typeof clockFields)[number])) {
      return serviceError("client_clock_rejected", "The server does not accept that time.");
    }
    return serviceError("validation_error", "The request is not valid.");
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
