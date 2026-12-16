import type {
  AdminRole,
  AuditRecord,
  ContentReview,
  ContentStage,
  ContentSummary,
  ContentVersion,
  PublishedChallenge,
} from "@brainarena/shared-types";
import {
  contentApproveSchema,
  contentDraftSchema,
  contentListSchema,
  contentNextSchema,
  contentPublishSchema,
  contentRejectSchema,
  contentRevisionSchema,
  contentSaveSchema,
} from "@brainarena/shared-validation";
import { authorizeAdmin } from "../admin-access/permissions.js";
import { recordAudit } from "../audit/record.js";
import type { Clock, IdSource } from "../clock.js";
import { requestHash } from "../clock.js";
import { claimIdempotency } from "../idempotency-gate.js";
import { isPersistenceConflict, PersistenceRejectedError } from "../persistence-error.js";
import type {
  ContentListFilter,
  ContentRecord,
  ContentRepository,
  IdempotencyRepository,
  AuditRepository,
  PageRequest,
  PageResult,
} from "../repositories.js";
import { serviceError, type ServiceResult } from "../result.js";

export interface ContentActor {
  readonly subject: string;
  readonly role: AdminRole;
}

export interface ContentStudioServiceDeps {
  readonly content: ContentRepository;
  readonly idempotency: IdempotencyRepository;
  readonly audit: AuditRepository;
  readonly clock: Clock;
  readonly ids: IdSource;
}

export interface ContentViewer {
  readonly subject: string;
  readonly role: AdminRole;
}

export interface ContentReadRecord {
  readonly version: Omit<ContentVersion, "answerId" | "stages"> & {
    readonly answerId?: string;
    readonly stages?: readonly (Omit<ContentStage, "answerId" | "hint"> & {
      readonly answerId?: string;
      readonly hint?: string;
    })[];
  };
  readonly revision: number;
}

export interface ContentCatalogue {
  readonly items: readonly ContentSummary[];
  readonly nextCursor: string | null;
  readonly viewer: ContentViewer;
}

const identityFields = [
  "role",
  "authorId",
  "actorId",
  "subject",
  "sub",
  "groups",
  "status",
  "reviewerId",
  "publication",
  "version",
  "id",
] as const;

const clockFields = ["publishedAt", "submittedAt", "createdAt", "updatedAt", "at"] as const;

export function createContentStudioService(deps: ContentStudioServiceDeps) {
  return {
    list(
      actor: ContentActor,
      query: Readonly<Record<string, string | undefined>>,
      page: PageRequest,
    ): Promise<ServiceResult<ContentCatalogue>> {
      return listContent(deps, actor, query, page);
    },
    get(actor: ContentActor, id: string): Promise<ServiceResult<ContentReadRecord>> {
      return readLatest(deps, actor, id);
    },
    versions(
      actor: ContentActor,
      id: string,
    ): Promise<ServiceResult<readonly ContentReadRecord[]>> {
      return listVersions(deps, actor, id);
    },
    create(actor: ContentActor, untrusted: unknown): Promise<ServiceResult<ContentRecord>> {
      return createDraft(deps, actor, untrusted);
    },
    save(
      actor: ContentActor,
      id: string,
      untrusted: unknown,
    ): Promise<ServiceResult<ContentRecord>> {
      return saveDraft(deps, actor, id, untrusted);
    },
    submit(
      actor: ContentActor,
      id: string,
      untrusted: unknown,
    ): Promise<ServiceResult<ContentRecord>> {
      return submitDraft(deps, actor, id, untrusted);
    },
    approve(
      actor: ContentActor,
      id: string,
      untrusted: unknown,
    ): Promise<ServiceResult<ContentRecord>> {
      return reviewContent(deps, actor, id, untrusted, "approved");
    },
    reject(
      actor: ContentActor,
      id: string,
      untrusted: unknown,
    ): Promise<ServiceResult<ContentRecord>> {
      return reviewContent(deps, actor, id, untrusted, "rejected");
    },
    openVersion(
      actor: ContentActor,
      id: string,
      untrusted: unknown,
    ): Promise<ServiceResult<ContentRecord>> {
      return openNextVersion(deps, actor, id, untrusted);
    },
    publish(
      actor: ContentActor,
      id: string,
      untrusted: unknown,
    ): Promise<ServiceResult<ContentRecord>> {
      return publishContent(deps, actor, id, untrusted);
    },
  };
}

export type ContentStudioService = ReturnType<typeof createContentStudioService>;

async function listContent(
  deps: ContentStudioServiceDeps,
  actor: ContentActor,
  query: Readonly<Record<string, string | undefined>>,
  page: PageRequest,
): Promise<ServiceResult<ContentCatalogue>> {
  const parsed = contentListSchema.safeParse({
    ...(query.status === undefined ? {} : { status: query.status }),
    ...(query.zone === undefined ? {} : { zone: query.zone }),
    ...(query.q === undefined ? {} : { q: query.q }),
  });
  if (!parsed.success) {
    return serviceError("validation_error", validationMessage(parsed.error));
  }
  const filter: ContentListFilter = {
    status: parsed.data.status,
    zone: parsed.data.zone,
    title: parsed.data.q,
  };
  try {
    const listed: PageResult<ContentSummary> = await deps.content.list(filter, page);
    return { ok: true, data: { ...listed, viewer: viewerOf(actor) } };
  } catch (error) {
    return persistenceResult(error);
  }
}

async function readLatest(
  deps: ContentStudioServiceDeps,
  actor: ContentActor,
  id: string,
): Promise<ServiceResult<ContentReadRecord>> {
  const record = await deps.content.findLatest(id);
  if (record === null) {
    return serviceError("not_found", "The content is unknown.");
  }
  return { ok: true, data: presentRecord(actor, record) };
}

async function listVersions(
  deps: ContentStudioServiceDeps,
  actor: ContentActor,
  id: string,
): Promise<ServiceResult<readonly ContentReadRecord[]>> {
  const versions = await deps.content.listVersions(id);
  if (versions.length === 0) {
    return serviceError("not_found", "The content is unknown.");
  }
  return { ok: true, data: versions.map((record) => presentRecord(actor, record)) };
}

async function createDraft(
  deps: ContentStudioServiceDeps,
  actor: ContentActor,
  untrusted: unknown,
): Promise<ServiceResult<ContentRecord>> {
  const denied = requireDraft(actor);
  if (denied !== null) {
    return denied;
  }
  const rejected = rejectSuppliedIdentity(untrusted);
  if (rejected !== null) {
    return rejected;
  }
  const parsed = contentDraftSchema.safeParse(untrusted);
  if (!parsed.success) {
    return serviceError("validation_error", validationMessage(parsed.error));
  }
  const hash = requestHash("content_create", {
    actorId: actor.subject,
    ...playableHash(parsed.data),
  });
  const gate = await claimIdempotency(
    deps.idempotency,
    parsed.data.idempotencyKey,
    "content_create",
    hash,
  );
  if (gate.kind === "error") {
    return gate.error;
  }
  if (gate.kind === "replay") {
    return replayRecord(deps, gate.record.responseRef);
  }
  const now = serverNow(deps);
  if (!now.ok) {
    return now;
  }
  const version = playableVersion(
    {
      id: deps.ids.next("content"),
      version: 1,
      zone: parsed.data.zone,
      title: parsed.data.title,
      answerId: parsed.data.answerId ?? (parsed.data.mechanic === "staged" ? "staged" : "sequence"),
      status: "draft",
      authorId: actor.subject,
      createdAt: now.data,
      updatedAt: now.data,
      submittedAt: null,
      review: null,
      publishedAt: null,
    },
    parsed.data,
  );
  const audit = auditFor(deps, "content_draft_created", actor.subject, now.data);
  if (!audit.ok) {
    return audit;
  }
  try {
    await deps.content.commitCreate({
      record: { version, revision: 1 },
      idempotency: {
        key: parsed.data.idempotencyKey,
        operation: "content_create",
        requestHash: hash,
        responseRef: `${version.id}#1`,
      },
      audit: audit.data,
    });
  } catch (error) {
    return persistenceResult(error);
  }
  return { ok: true, data: { version, revision: 1 } };
}

async function saveDraft(
  deps: ContentStudioServiceDeps,
  actor: ContentActor,
  id: string,
  untrusted: unknown,
): Promise<ServiceResult<ContentRecord>> {
  const denied = requireDraft(actor);
  if (denied !== null) {
    return denied;
  }
  const rejected = rejectSuppliedIdentity(untrusted);
  if (rejected !== null) {
    return rejected;
  }
  const parsed = contentSaveSchema.safeParse(untrusted);
  if (!parsed.success) {
    return serviceError("validation_error", validationMessage(parsed.error));
  }
  const current = await deps.content.findLatest(id);
  if (current === null) {
    return serviceError("not_found", "The content is unknown.");
  }
  const editable = editableDraft(actor, current, parsed.data.revision);
  if (!editable.ok) {
    return editable;
  }
  const now = serverNow(deps);
  if (!now.ok) {
    return now;
  }
  const version = playableVersion(
    {
      ...stripPlayable(current.version),
      zone: parsed.data.zone,
      title: parsed.data.title,
      answerId: parsed.data.answerId ?? (parsed.data.mechanic === "staged" ? "staged" : "sequence"),
      updatedAt: now.data,
    },
    parsed.data,
  );
  return writeUpdate(deps, actor, current, version, "content_draft_saved", now.data);
}

async function submitDraft(
  deps: ContentStudioServiceDeps,
  actor: ContentActor,
  id: string,
  untrusted: unknown,
): Promise<ServiceResult<ContentRecord>> {
  const denied = requireDraft(actor);
  if (denied !== null) {
    return denied;
  }
  const rejected = rejectSuppliedIdentity(untrusted);
  if (rejected !== null) {
    return rejected;
  }
  const parsed = contentRevisionSchema.safeParse(untrusted);
  if (!parsed.success) {
    return serviceError("validation_error", validationMessage(parsed.error));
  }
  const current = await deps.content.findLatest(id);
  if (current === null) {
    return serviceError("not_found", "The content is unknown.");
  }
  const editable = editableDraft(actor, current, parsed.data.revision);
  if (!editable.ok) {
    return editable;
  }
  const now = serverNow(deps);
  if (!now.ok) {
    return now;
  }
  const version: ContentVersion = {
    ...current.version,
    status: "submitted",
    submittedAt: now.data,
    updatedAt: now.data,
  };
  return writeUpdate(deps, actor, current, version, "content_submitted", now.data);
}

async function reviewContent(
  deps: ContentStudioServiceDeps,
  actor: ContentActor,
  id: string,
  untrusted: unknown,
  decision: ContentReview["decision"],
): Promise<ServiceResult<ContentRecord>> {
  const rejected = rejectSuppliedIdentity(untrusted);
  if (rejected !== null) {
    return rejected;
  }
  const parsed =
    decision === "rejected"
      ? contentRejectSchema.safeParse(untrusted)
      : contentApproveSchema.safeParse(untrusted);
  if (!parsed.success) {
    return serviceError("validation_error", validationMessage(parsed.error));
  }
  const current = await deps.content.findLatest(id);
  if (current === null) {
    return serviceError("not_found", "The content is unknown.");
  }
  const allowed = authorizeAdmin({
    role: actor.role,
    roleSource: "server",
    capability: "approve_content",
    actorId: actor.subject,
    resourceAuthorId: current.version.authorId,
  });
  if (!allowed.allowed) {
    return serviceError(
      "forbidden",
      actor.subject === current.version.authorId
        ? "You cannot approve your own content."
        : "This role cannot review content.",
    );
  }
  if (current.revision !== parsed.data.revision) {
    return serviceError("conflict", "The content was updated by another request.");
  }
  if (current.version.status !== "submitted" || current.version.review !== null) {
    return serviceError(
      "invalid_transition",
      "Only a submitted version without a review can be reviewed.",
    );
  }
  const now = serverNow(deps);
  if (!now.ok) {
    return now;
  }
  const reason = parsed.data.reason ?? "";
  const review: ContentReview = {
    decision,
    reviewerId: actor.subject,
    reason,
    at: now.data,
  };
  const version: ContentVersion = {
    ...current.version,
    status: decision === "approved" ? "approved" : "submitted",
    review,
    updatedAt: now.data,
  };
  return writeUpdate(
    deps,
    actor,
    current,
    version,
    decision === "approved" ? "content_approved" : "content_rejected",
    now.data,
  );
}

async function openNextVersion(
  deps: ContentStudioServiceDeps,
  actor: ContentActor,
  id: string,
  untrusted: unknown,
): Promise<ServiceResult<ContentRecord>> {
  const denied = requireDraft(actor);
  if (denied !== null) {
    return denied;
  }
  const rejected = rejectSuppliedIdentity(untrusted);
  if (rejected !== null) {
    return rejected;
  }
  const parsed = contentNextSchema.safeParse(untrusted);
  if (!parsed.success) {
    return serviceError("validation_error", validationMessage(parsed.error));
  }
  const current = await deps.content.findLatest(id);
  if (current === null) {
    return serviceError("not_found", "The content is unknown.");
  }
  if (actor.role === "content_manager" && current.version.authorId !== actor.subject) {
    return serviceError("forbidden", "A content manager can edit only their own drafts.");
  }
  const hash = requestHash("content_version", {
    actorId: actor.subject,
    id,
    version: current.version.version + 1,
    ...playableHash(parsed.data),
  });
  const gate = await claimIdempotency(
    deps.idempotency,
    parsed.data.idempotencyKey,
    "content_version",
    hash,
  );
  if (gate.kind === "error") {
    return gate.error;
  }
  if (gate.kind === "replay") {
    return replayRecord(deps, gate.record.responseRef);
  }
  if (current.version.status !== "published") {
    return serviceError(
      "invalid_transition",
      "A new version can be opened only after the current version is published.",
    );
  }
  if (current.revision !== parsed.data.revision) {
    return serviceError("conflict", "The content was updated by another request.");
  }
  const now = serverNow(deps);
  if (!now.ok) {
    return now;
  }
  const version = playableVersion(
    {
      id,
      version: current.version.version + 1,
      zone: parsed.data.zone,
      title: parsed.data.title,
      answerId: parsed.data.answerId ?? (parsed.data.mechanic === "staged" ? "staged" : "sequence"),
      status: "draft",
      authorId: actor.subject,
      createdAt: now.data,
      updatedAt: now.data,
      submittedAt: null,
      review: null,
      publishedAt: null,
    },
    parsed.data,
  );
  const audit = auditFor(deps, "content_version_opened", actor.subject, now.data);
  if (!audit.ok) {
    return audit;
  }
  try {
    await deps.content.commitNext({
      previousRevision: current.revision,
      record: { version, revision: 1 },
      idempotency: {
        key: parsed.data.idempotencyKey,
        operation: "content_version",
        requestHash: hash,
        responseRef: `${id}#${String(version.version)}`,
      },
      audit: audit.data,
    });
  } catch (error) {
    return persistenceResult(error);
  }
  return { ok: true, data: { version, revision: 1 } };
}

async function publishContent(
  deps: ContentStudioServiceDeps,
  actor: ContentActor,
  id: string,
  untrusted: unknown,
): Promise<ServiceResult<ContentRecord>> {
  const allowed = authorizeAdmin({
    role: actor.role,
    roleSource: "server",
    capability: "publish",
    actorId: actor.subject,
  });
  if (!allowed.allowed) {
    return serviceError("forbidden", "Only a super admin can publish content.");
  }
  const rejected = rejectSuppliedIdentity(untrusted);
  if (rejected !== null) {
    return rejected;
  }
  const parsed = contentPublishSchema.safeParse(untrusted);
  if (!parsed.success) {
    return serviceError("validation_error", validationMessage(parsed.error));
  }
  const current = await deps.content.findLatest(id);
  if (current === null) {
    return serviceError("not_found", "The content is unknown.");
  }
  const hash = requestHash("content_publish", {
    id,
    version: current.version.version,
    revision: parsed.data.revision,
  });
  const gate = await claimIdempotency(
    deps.idempotency,
    parsed.data.idempotencyKey,
    "content_publish",
    hash,
  );
  if (gate.kind === "error") {
    return gate.error;
  }
  if (gate.kind === "replay") {
    return replayRecord(deps, gate.record.responseRef);
  }
  if (current.revision !== parsed.data.revision) {
    return serviceError("conflict", "The content was updated by another request.");
  }
  if (current.version.status !== "approved") {
    return serviceError("invalid_transition", "Only an approved version can be published.");
  }
  const now = serverNow(deps);
  if (!now.ok) {
    return now;
  }
  const version: ContentVersion = {
    ...current.version,
    status: "published",
    publishedAt: now.data,
    updatedAt: now.data,
  };
  const challenge = publishedChallenge(version);
  const audit = auditFor(deps, "content_published", actor.subject, now.data);
  if (!audit.ok) {
    return audit;
  }
  const record: ContentRecord = { version, revision: current.revision + 1 };
  try {
    await deps.content.commitPublish({
      record,
      challenge,
      answerId: version.answerId,
      idempotency: {
        key: parsed.data.idempotencyKey,
        operation: "content_publish",
        requestHash: hash,
        responseRef: `${id}#${String(version.version)}`,
      },
      audit: audit.data,
    });
  } catch (error) {
    return persistenceResult(error);
  }
  return { ok: true, data: record };
}

async function writeUpdate(
  deps: ContentStudioServiceDeps,
  actor: ContentActor,
  current: ContentRecord,
  version: ContentVersion,
  action: string,
  at: string,
): Promise<ServiceResult<ContentRecord>> {
  const audit = auditFor(deps, action, actor.subject, at);
  if (!audit.ok) {
    return audit;
  }
  const record: ContentRecord = { version, revision: current.revision + 1 };
  try {
    await deps.content.commitUpdate({
      previousStatus: current.version.status,
      record,
      audit: audit.data,
    });
  } catch (error) {
    return persistenceResult(error);
  }
  return { ok: true, data: record };
}

function requireDraft(actor: ContentActor): ServiceResult<never> | null {
  const allowed = authorizeAdmin({
    role: actor.role,
    roleSource: "server",
    capability: "draft_content",
    actorId: actor.subject,
  });
  if (!allowed.allowed) {
    return serviceError("forbidden", "This role cannot draft content.");
  }
  return null;
}

function editableDraft(
  actor: ContentActor,
  current: ContentRecord,
  revision: number,
): ServiceResult<true> {
  if (actor.role === "content_manager" && current.version.authorId !== actor.subject) {
    return serviceError("forbidden", "A content manager can edit only their own drafts.");
  }
  if (current.revision !== revision) {
    return serviceError("conflict", "The content was updated by another request.");
  }
  if (current.version.status !== "draft") {
    return serviceError("invalid_transition", "Only a draft can be edited or submitted.");
  }
  return { ok: true, data: true };
}

function rejectSuppliedIdentity(value: unknown): ServiceResult<never> | null {
  if (!isRecord(value)) {
    return serviceError("validation_error", "The request is not valid.");
  }
  for (const field of identityFields) {
    if (field in value) {
      return serviceError("client_identity_rejected", "The server assigns identity and status.");
    }
  }
  for (const field of clockFields) {
    if (field in value) {
      return serviceError("client_clock_rejected", "The server sets content timestamps.");
    }
  }
  return null;
}

function viewerOf(actor: ContentActor): ContentViewer {
  return { subject: actor.subject, role: actor.role };
}

function presentRecord(actor: ContentActor, record: ContentRecord): ContentReadRecord {
  if (mayReadAnswer(actor, record.version)) {
    return record;
  }
  const {
    answerId: _answerId,
    explanation: _explanation,
    hints: _hints,
    order,
    stages,
    ...version
  } = record.version;
  if (
    record.version.mechanic === "sequence" &&
    record.version.items !== undefined &&
    order !== undefined
  ) {
    return {
      revision: record.revision,
      version: { ...version, items: publicSequenceItems(record.version.items, order) },
    };
  }
  if (record.version.mechanic === "staged" && stages !== undefined) {
    return {
      revision: record.revision,
      version: {
        ...version,
        stages: stages.map((stage) => ({
          id: stage.id,
          prompt: stage.prompt,
          options: stage.options.map((option) => ({ id: option.id, label: option.label })),
        })),
      },
    };
  }
  return { revision: record.revision, version };
}

function mayReadAnswer(actor: ContentActor, version: ContentVersion): boolean {
  const draft = authorizeAdmin({
    role: actor.role,
    roleSource: "server",
    capability: "draft_content",
    actorId: actor.subject,
  });
  if (draft.allowed && (actor.role === "super_admin" || actor.subject === version.authorId)) {
    return true;
  }
  const review = authorizeAdmin({
    role: actor.role,
    roleSource: "server",
    capability: "approve_content",
    actorId: actor.subject,
    resourceAuthorId: version.authorId,
  });
  if (review.allowed) {
    return true;
  }
  return authorizeAdmin({
    role: actor.role,
    roleSource: "server",
    capability: "publish",
    actorId: actor.subject,
  }).allowed;
}

function serverNow(deps: ContentStudioServiceDeps): ServiceResult<string> {
  const at = Date.parse(deps.clock.nowIso());
  if (Number.isNaN(at)) {
    return serviceError("validation_error", "The server clock is not valid.");
  }
  return { ok: true, data: new Date(at).toISOString() };
}

function auditFor(
  deps: ContentStudioServiceDeps,
  action: string,
  actorId: string,
  at: string,
): ServiceResult<AuditRecord> {
  const recorded = recordAudit({ action, actorId, clock: { source: "server", at } });
  if (!recorded.ok) {
    return serviceError(recorded.code, "The audit record could not be written.");
  }
  return { ok: true, data: recorded.record };
}

async function replayRecord(
  deps: ContentStudioServiceDeps,
  responseRef: string,
): Promise<ServiceResult<ContentRecord>> {
  const split = responseRef.lastIndexOf("#");
  if (split > 0) {
    const id = responseRef.slice(0, split);
    const version = Number(responseRef.slice(split + 1));
    if (Number.isInteger(version)) {
      const record = await deps.content.find(id, version);
      if (record !== null) {
        return { ok: true, data: record };
      }
    }
  }
  const latest = await deps.content.findLatest(responseRef);
  if (latest === null) {
    return serviceError("conflict", "The idempotency key was reused with a different request.");
  }
  return { ok: true, data: latest };
}

function persistenceResult(error: unknown): ServiceResult<never> {
  if (error instanceof PersistenceRejectedError) {
    return serviceError("validation_error", "The request is not valid.");
  }
  if (
    isPersistenceConflict(error, "revision_conflict") ||
    isPersistenceConflict(error, "idempotency_conflict")
  ) {
    return serviceError("conflict", "The content was updated by another request.");
  }
  if (isPersistenceConflict(error)) {
    return serviceError("conflict", "The content could not be saved.");
  }
  throw error;
}

function validationMessage(error: { issues: readonly { path: readonly PropertyKey[] }[] }): string {
  const issue = error.issues[0];
  const field = issue?.path[0];
  if (field === "title") {
    return "Enter a title.";
  }
  if (field === "zone") {
    return "Choose a zone.";
  }
  if (field === "answerId") {
    return "Enter an answer id.";
  }
  if (field === "prompt") {
    return "Enter a question.";
  }
  if (field === "options") {
    return "Enter at least two options.";
  }
  if (field === "items") {
    return "Enter at least two items.";
  }
  if (field === "order") {
    return "The correct order must include every item once.";
  }
  if (field === "stages") {
    return "Enter at least three stages.";
  }
  if (field === "explanation") {
    return "Enter an explanation.";
  }
  if (field === "hints") {
    return "A hint cannot reveal the answer.";
  }
  if (field === "mechanic") {
    return "Legacy content has one answer id.";
  }
  if (field === "reason") {
    return "A rejection reason is required.";
  }
  if (field === "idempotencyKey") {
    return "Idempotency-Key is required.";
  }
  if (field === "revision") {
    return "The content revision is required.";
  }
  if (field === "status" || field === "q") {
    return "The content filter is not valid.";
  }
  return "The request is not valid.";
}

interface PlayableDraft {
  readonly mechanic?: "choice" | "sequence" | "staged";
  readonly zone: ContentVersion["zone"];
  readonly title: string;
  readonly prompt?: string;
  readonly instructions?: string;
  readonly options?: ContentVersion["options"];
  readonly items?: ContentVersion["items"];
  readonly order?: readonly string[];
  readonly stages?: ContentVersion["stages"];
  readonly answerId?: string;
  readonly explanation?: string;
  readonly hints?: readonly string[];
}

function playableHash(draft: PlayableDraft): PlayableDraft {
  if (draft.mechanic === "sequence") {
    return {
      zone: draft.zone,
      title: draft.title,
      mechanic: "sequence",
      prompt: draft.prompt,
      ...(draft.instructions !== undefined ? { instructions: draft.instructions } : {}),
      items: draft.items,
      order: draft.order,
      explanation: draft.explanation,
      hints: draft.hints ?? [],
    };
  }
  if (draft.mechanic === "staged") {
    return {
      zone: draft.zone,
      title: draft.title,
      mechanic: "staged",
      prompt: draft.prompt,
      stages: draft.stages,
      explanation: draft.explanation,
    };
  }
  return {
    zone: draft.zone,
    title: draft.title,
    answerId: draft.answerId,
    ...(draft.mechanic === "choice"
      ? {
          mechanic: "choice" as const,
          prompt: draft.prompt,
          options: draft.options,
          explanation: draft.explanation,
          hints: draft.hints ?? [],
        }
      : {}),
  };
}

function stripPlayable(version: ContentVersion): ContentVersion {
  const {
    mechanic: _mechanic,
    prompt: _prompt,
    instructions: _instructions,
    options: _options,
    items: _items,
    order: _order,
    stages: _stages,
    explanation: _explanation,
    hints: _hints,
    ...rest
  } = version;
  return rest;
}

function playableVersion(version: ContentVersion, draft: PlayableDraft): ContentVersion {
  if (
    draft.mechanic === "staged" &&
    draft.prompt !== undefined &&
    draft.stages !== undefined &&
    draft.explanation !== undefined
  ) {
    return {
      ...version,
      answerId: "staged",
      mechanic: "staged",
      prompt: draft.prompt,
      stages: draft.stages.map((stage) => ({
        id: stage.id,
        prompt: stage.prompt,
        options: stage.options.map((option) => ({ id: option.id, label: option.label })),
        answerId: stage.answerId,
        ...(stage.hint !== undefined ? { hint: stage.hint } : {}),
      })),
      explanation: draft.explanation,
    };
  }
  if (
    draft.mechanic === "sequence" &&
    draft.prompt !== undefined &&
    draft.items !== undefined &&
    draft.order !== undefined &&
    draft.explanation !== undefined
  ) {
    return {
      ...version,
      answerId: "sequence",
      mechanic: "sequence",
      prompt: draft.prompt,
      items: draft.items,
      order: [...draft.order],
      explanation: draft.explanation,
      ...(draft.instructions !== undefined ? { instructions: draft.instructions } : {}),
      ...(draft.hints !== undefined && draft.hints.length > 0 ? { hints: draft.hints } : {}),
    };
  }
  if (
    draft.mechanic !== "choice" ||
    draft.prompt === undefined ||
    draft.options === undefined ||
    draft.explanation === undefined
  ) {
    return version;
  }
  return {
    ...version,
    mechanic: "choice",
    prompt: draft.prompt,
    options: draft.options,
    explanation: draft.explanation,
    ...(draft.hints !== undefined && draft.hints.length > 0 ? { hints: draft.hints } : {}),
  };
}

function publishedChallenge(version: ContentVersion): PublishedChallenge {
  const challenge: PublishedChallenge = {
    id: version.id,
    zone: version.zone,
    version: version.version,
    publication: "published",
    title: version.title,
  };
  if (
    version.mechanic === "choice" &&
    version.prompt !== undefined &&
    version.options !== undefined
  ) {
    return {
      ...challenge,
      choice: {
        mechanic: "choice",
        prompt: version.prompt,
        options: version.options.map((option) => ({ id: option.id, label: option.label })),
        hintCount: version.hints?.length ?? 0,
      },
    };
  }
  if (
    version.mechanic === "sequence" &&
    version.prompt !== undefined &&
    version.items !== undefined &&
    version.order !== undefined
  ) {
    return {
      ...challenge,
      sequence: {
        mechanic: "sequence",
        prompt: version.prompt,
        ...(version.instructions !== undefined ? { instructions: version.instructions } : {}),
        items: publicSequenceItems(version.items, version.order).map((item) => ({
          id: item.id,
          label: item.label,
        })),
        hintCount: version.hints?.length ?? 0,
      },
    };
  }
  if (
    version.mechanic === "staged" &&
    version.prompt !== undefined &&
    version.stages !== undefined &&
    version.stages.length >= 3
  ) {
    const hintCount = version.stages.filter((stage) => stage.hint !== undefined).length;
    return {
      ...challenge,
      staged: {
        mechanic: "staged",
        prompt: version.prompt,
        stageCount: version.stages.length,
        hintCount: Math.min(2, hintCount),
      },
    };
  }
  return challenge;
}

function publicSequenceItems<T extends { readonly id: string }>(
  items: readonly T[],
  order: readonly string[],
): readonly T[] {
  const ranked = [...items].sort((left, right) =>
    left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
  );
  const rankedIds = ranked.map((item) => item.id);
  if (rankedIds.length === order.length && rankedIds.every((id, index) => id === order[index])) {
    const [first, ...rest] = ranked;
    return first === undefined ? ranked : [...rest, first];
  }
  return ranked;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
