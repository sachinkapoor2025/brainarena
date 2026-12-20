import type { AdminRole } from "@brainarena/shared-types";

const roleLabels: Record<AdminRole, string> = {
  content_manager: "CONTENT MANAGER",
  reviewer: "REVIEWER",
  operations_manager: "OPERATIONS MANAGER",
  super_admin: "SUPER ADMIN",
};

export function roleBadge(role: string | null | undefined): string | null {
  if (
    role === "content_manager" ||
    role === "reviewer" ||
    role === "operations_manager" ||
    role === "super_admin"
  ) {
    return roleLabels[role];
  }
  return null;
}

export function greetingName(name: string | null | undefined): string | null {
  if (typeof name !== "string") {
    return null;
  }
  const first = name.trim().split(/\s+/)[0];
  return first !== undefined && first.length > 0 ? first : null;
}

export function memberSince(createdAt: string | null | undefined): string | null {
  if (typeof createdAt !== "string" || createdAt.trim().length === 0) {
    return null;
  }
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const formatted = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
  return `Member since ${formatted}`;
}
