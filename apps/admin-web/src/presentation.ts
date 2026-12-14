import { authorizeAdmin, type AdminCapability } from "@brainarena/api/admin-access";
import type { EnvironmentState } from "./environment.ts";
import type { DevelopmentFixture } from "./fixtures.ts";
import {
  developmentFixturesActive,
  sampleAppealOriginActorId,
  sampleContentAuthorId,
} from "./fixtures.ts";

export interface CapabilityLine {
  readonly id: string;
  readonly label: string;
  readonly allowed: boolean;
  readonly code: "allowed" | "forbidden" | "client_role_rejected";
  readonly basis: "development_map_preview";
}

export type MapPreview<T> =
  { readonly status: "closed" } | { readonly status: "preview"; readonly value: T };

function line(
  id: string,
  label: string,
  decision: { allowed: boolean; code: CapabilityLine["code"] },
): CapabilityLine {
  return {
    id,
    label,
    allowed: decision.allowed,
    code: decision.code,
    basis: "development_map_preview",
  };
}

/** Reads the unchanged role map for a development preview. Production never reaches this call. */
function previewMap(
  environment: EnvironmentState,
  fixture: DevelopmentFixture,
  capability: AdminCapability,
  extra?: { readonly resourceAuthorId?: string; readonly appealOriginActorId?: string },
) {
  if (!developmentFixturesActive(environment)) {
    throw new Error("Development fixture previews are closed in production.");
  }
  return authorizeAdmin({
    role: fixture.role,
    roleSource: "server",
    capability,
    actorId: fixture.actorId,
    resourceAuthorId: extra?.resourceAuthorId,
    appealOriginActorId: extra?.appealOriginActorId,
  });
}

export function contentStudioLines(
  fixture: DevelopmentFixture,
  environment: EnvironmentState,
): MapPreview<readonly CapabilityLine[]> {
  if (!developmentFixturesActive(environment)) {
    return { status: "closed" };
  }
  return {
    status: "preview",
    value: [
      line("draft", "Draft content", previewMap(environment, fixture, "draft_content")),
      line(
        "approve-other",
        "Approve another author's content",
        previewMap(environment, fixture, "approve_content", {
          resourceAuthorId: sampleContentAuthorId,
        }),
      ),
      line(
        "approve-own",
        "Approve own content",
        previewMap(environment, fixture, "approve_content", { resourceAuthorId: fixture.actorId }),
      ),
      line("publish", "Publish", previewMap(environment, fixture, "publish")),
    ],
  };
}

export function moderationLines(
  fixture: DevelopmentFixture,
  environment: EnvironmentState,
): MapPreview<readonly CapabilityLine[]> {
  if (!developmentFixturesActive(environment)) {
    return { status: "closed" };
  }
  return {
    status: "preview",
    value: [
      line("view", "View moderation", previewMap(environment, fixture, "view_moderation")),
      line("act", "Record a moderation action", previewMap(environment, fixture, "moderate")),
    ],
  };
}

export interface AppealPresentation {
  readonly view: CapabilityLine;
  readonly decideOwn: CapabilityLine;
  readonly decideSample: CapabilityLine;
  readonly conflict: boolean;
}

export function appealPresentation(
  fixture: DevelopmentFixture,
  environment: EnvironmentState,
): MapPreview<AppealPresentation> {
  if (!developmentFixturesActive(environment)) {
    return { status: "closed" };
  }
  const decideOwn = line(
    "decide-own",
    "Decide an appeal of your own moderation action",
    previewMap(environment, fixture, "decide_appeal", { appealOriginActorId: fixture.actorId }),
  );
  const decideSample = line(
    "decide-sample",
    "Decide the sample appeal",
    previewMap(environment, fixture, "decide_appeal", {
      appealOriginActorId: sampleAppealOriginActorId,
    }),
  );
  return {
    status: "preview",
    value: {
      view: line("view", "View appeals", previewMap(environment, fixture, "view_moderation")),
      decideOwn,
      decideSample,
      conflict: fixture.actorId === sampleAppealOriginActorId && !decideOwn.allowed,
    },
  };
}

export function dlqLine(
  fixture: DevelopmentFixture,
  environment: EnvironmentState,
): MapPreview<CapabilityLine> {
  if (!developmentFixturesActive(environment)) {
    return { status: "closed" };
  }
  return {
    status: "preview",
    value: line("dlq", "Final DLQ override", previewMap(environment, fixture, "dlq_override")),
  };
}

export function platformLines(
  fixture: DevelopmentFixture,
  environment: EnvironmentState,
): MapPreview<readonly CapabilityLine[]> {
  const studio = contentStudioLines(fixture, environment);
  const moderation = moderationLines(fixture, environment);
  const appeal = appealPresentation(fixture, environment);
  const dlq = dlqLine(fixture, environment);
  if (
    studio.status === "closed" ||
    moderation.status === "closed" ||
    appeal.status === "closed" ||
    dlq.status === "closed"
  ) {
    return { status: "closed" };
  }
  return {
    status: "preview",
    value: [
      ...studio.value,
      ...moderation.value,
      appeal.value.decideOwn,
      appeal.value.decideSample,
      dlq.value,
      line(
        "mastery",
        "Recalculate mastery",
        previewMap(environment, fixture, "recalculate_mastery"),
      ),
      line("assign-roles", "Assign roles", previewMap(environment, fixture, "assign_roles")),
    ],
  };
}
