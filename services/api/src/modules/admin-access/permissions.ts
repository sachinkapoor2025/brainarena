import type { AdminRole } from "@brainarena/shared-types";

export const adminCapabilities = [
  "draft_content",
  "approve_content",
  "publish",
  "view_moderation",
  "moderate",
  "decide_appeal",
  "dlq_override",
  "recalculate_mastery",
  "assign_roles",
] as const;

export type AdminCapability = (typeof adminCapabilities)[number];

export interface AuthorizationDecision {
  readonly allowed: boolean;
  readonly code: "allowed" | "forbidden" | "client_role_rejected";
}

export function authorizeAdmin(input: {
  readonly role: AdminRole | null;
  readonly roleSource: "server" | "client";
  readonly capability: AdminCapability;
  readonly actorId: string;
  readonly resourceAuthorId?: string;
  readonly appealOriginActorId?: string;
}): AuthorizationDecision {
  if (input.roleSource !== "server" || input.role === null) {
    return { allowed: false, code: "client_role_rejected" };
  }
  const role = input.role;
  switch (input.capability) {
    case "draft_content":
      return allow(role === "content_manager" || role === "super_admin");
    case "approve_content":
      return allow(
        (role === "reviewer" || role === "super_admin") &&
          input.resourceAuthorId !== undefined &&
          input.actorId !== input.resourceAuthorId,
      );
    case "publish":
    case "dlq_override":
    case "assign_roles":
      return allow(role === "super_admin");
    case "view_moderation":
      return allow(true);
    case "moderate":
      return allow(role === "operations_manager" || role === "super_admin");
    case "decide_appeal":
      return allow(
        (role === "operations_manager" || role === "super_admin") &&
          input.appealOriginActorId !== undefined &&
          input.actorId !== input.appealOriginActorId,
      );
    case "recalculate_mastery":
      return allow(role === "operations_manager" || role === "super_admin");
    default: {
      const unreachable: never = input.capability;
      return unreachable;
    }
  }
}

function allow(allowed: boolean): AuthorizationDecision {
  return allowed ? { allowed: true, code: "allowed" } : { allowed: false, code: "forbidden" };
}
