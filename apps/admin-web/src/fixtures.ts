import { authorizeAdmin } from "@brainarena/api/admin-access";
import type { AdminRole } from "@brainarena/shared-types";
import { adminRoleSchema } from "@brainarena/shared-validation";
import type { EnvironmentState } from "./environment.ts";

export const developmentFixtures = [
  {
    id: "content-manager",
    role: "content_manager",
    actorId: "fixture-content-manager",
    label: "Content Manager",
  },
  {
    id: "reviewer",
    role: "reviewer",
    actorId: "fixture-reviewer",
    label: "Reviewer",
  },
  {
    id: "operations-manager",
    role: "operations_manager",
    actorId: "fixture-operations-manager",
    label: "Operations Manager",
  },
  {
    id: "super-admin",
    role: "super_admin",
    actorId: "fixture-super-admin",
    label: "Super Admin",
  },
] as const satisfies readonly {
  readonly id: string;
  readonly role: AdminRole;
  readonly actorId: string;
  readonly label: string;
}[];

export type DevelopmentFixture = (typeof developmentFixtures)[number];

/** The operations-manager fixture issued the sample moderation action. */
export const sampleAppealOriginActorId = "fixture-operations-manager";

export const sampleContentAuthorId = "fixture-other-author";

export type FixtureResolution =
  | { readonly status: "none"; readonly identity: "none" }
  | { readonly status: "selected"; readonly fixture: DevelopmentFixture; readonly identity: "none" }
  | { readonly status: "rejected"; readonly identity: "none"; readonly reason: string }
  | { readonly status: "closed"; readonly identity: "none" };

export function developmentFixturesActive(environment: EnvironmentState): boolean {
  return environment.name !== "PROD";
}

export function resolveDevelopmentFixture(input: {
  readonly fixture: string | null;
  readonly role: string | null;
  readonly environment: EnvironmentState;
}): FixtureResolution {
  if (!developmentFixturesActive(input.environment)) {
    return { status: "closed", identity: "none" };
  }
  if (input.role !== null && input.role !== "") {
    const parsed = adminRoleSchema.safeParse(input.role);
    const decision = authorizeAdmin({
      role: parsed.success ? parsed.data : null,
      roleSource: "client",
      capability: "view_moderation",
      actorId: "client-supplied",
    });
    if (decision.allowed || decision.code !== "client_role_rejected") {
      throw new Error("A client-supplied role must be rejected.");
    }
    return {
      status: "rejected",
      identity: "none",
      reason: "A client-supplied role is not authorization.",
    };
  }
  if (input.fixture === null || input.fixture === "") {
    return { status: "none", identity: "none" };
  }
  const fixture = developmentFixtures.find((item) => item.id === input.fixture);
  if (fixture === undefined) {
    return {
      status: "rejected",
      identity: "none",
      reason: "That development fixture is unknown.",
    };
  }
  return { status: "selected", fixture, identity: "none" };
}

export function withFixture(href: string, fixtureId: string | null): string {
  if (fixtureId === null) {
    return href;
  }
  return `${href}?fixture=${encodeURIComponent(fixtureId)}`;
}
