import {
  clientSubmittedScore,
  createChallengeSession,
  reduceChallengeSession,
  scoreSession,
  type ChallengeSessionState,
} from "@brainarena/game-engine";
import type {
  IdempotencyRecord,
  PlayMode,
  PublishedChallenge,
  ScoreAward,
  SessionOwner,
  StoredAward,
  StoredChallengeSession,
  ZoneSlug,
} from "@brainarena/shared-types";
import { recordAudit } from "../audit/record.js";
import type { Clock, IdSource } from "../clock.js";
import { requestHash } from "../clock.js";
import type { GuestSessionService } from "../identity/guest-session-service.js";
import { unfinishedChallengeExpired } from "../identity/session-policy.js";
import { claimIdempotency } from "../idempotency-gate.js";
import type {
  AuditRepository,
  ChallengeCatalogueRepository,
  ChallengeSessionRepository,
  ContentRepository,
  IdempotencyRepository,
  LedgerRepository,
  PlayerRepository,
  SessionProgressCommit,
} from "../repositories.js";
import { isPersistenceConflict } from "../persistence-error.js";
import { serviceError, type ServiceResult } from "../result.js";

export type AttemptActor =
  | { readonly kind: "guest"; readonly credential: string }
  | { readonly kind: "player"; readonly playerId: string };

export interface ChallengeAttemptServiceDeps {
  readonly guests: GuestSessionService;
  readonly players: PlayerRepository;
  readonly catalogue: ChallengeCatalogueRepository;
  readonly content: ContentRepository;
  readonly sessions: ChallengeSessionRepository;
  readonly ledger: LedgerRepository;
  readonly idempotency: IdempotencyRepository;
  readonly audit: AuditRepository;
  readonly clock: Clock;
  readonly ids: IdSource;
}

export interface AttemptStageView {
  readonly index: number;
  readonly count: number;
  readonly id: string;
  readonly prompt: string;
  readonly options: readonly { readonly id: string; readonly label: string }[];
  readonly hintAvailable: boolean;
}

export interface AttemptView {
  readonly session: StoredChallengeSession;
  readonly award: ScoreAward | null;
  readonly hintText?: string | null;
  readonly explanation?: string | null;
  readonly stage?: AttemptStageView | null;
}

interface AttemptCommand {
  readonly actor: AttemptActor;
  readonly sessionId: string;
  readonly idempotencyKey: string;
  readonly untrusted: Readonly<Record<string, unknown>>;
}

export function createChallengeAttemptService(deps: ChallengeAttemptServiceDeps) {
  return {
    start(input: {
      readonly actor: AttemptActor;
      readonly challengeId: string;
      readonly mode: PlayMode;
      readonly idempotencyKey: string;
      readonly untrusted: Readonly<Record<string, unknown>>;
    }): Promise<ServiceResult<AttemptView>> {
      return startAttempt(deps, input);
    },
    get(actor: AttemptActor, sessionId: string): Promise<ServiceResult<AttemptView>> {
      return loadOwned(deps, actor, sessionId);
    },
    published(
      actor: AttemptActor,
      challengeId: string,
    ): Promise<ServiceResult<PublishedChallenge>> {
      return publishedChallenge(deps, actor, challengeId);
    },
    answer(
      input: AttemptCommand &
        ({ readonly answerId: string } | { readonly order: readonly string[] }),
    ): Promise<ServiceResult<AttemptView>> {
      return answerAttempt(deps, input);
    },
    hint(input: AttemptCommand): Promise<ServiceResult<AttemptView>> {
      return hintAttempt(deps, input);
    },
    reveal(input: AttemptCommand): Promise<ServiceResult<AttemptView>> {
      return finish(deps, input, "reveal", { type: "reveal" });
    },
    complete(input: AttemptCommand): Promise<ServiceResult<AttemptView>> {
      return finish(deps, input, "completion", { type: "complete" });
    },
  };
}

export type ChallengeAttemptService = ReturnType<typeof createChallengeAttemptService>;

async function startAttempt(
  deps: ChallengeAttemptServiceDeps,
  input: {
    readonly actor: AttemptActor;
    readonly challengeId: string;
    readonly mode: PlayMode;
    readonly idempotencyKey: string;
    readonly untrusted: Readonly<Record<string, unknown>>;
  },
): Promise<ServiceResult<AttemptView>> {
  const rejected = rejectUntrusted(input.untrusted);
  if (rejected !== null) {
    return rejected;
  }
  const supplied = rejectSuppliedSchedule(input.untrusted);
  if (supplied !== null) {
    return supplied;
  }
  const owner = await resolveOwner(deps, input.actor);
  if (!owner.ok) {
    return owner;
  }
  const hash = requestHash("challenge_session", {
    owner: ownerKey(owner.data),
    challengeId: input.challengeId,
    mode: input.mode,
  });
  const gate = await claimIdempotency(
    deps.idempotency,
    input.idempotencyKey,
    "challenge_session",
    hash,
  );
  if (gate.kind === "error") {
    return gate.error;
  }
  if (gate.kind === "replay") {
    return loadOwned(deps, input.actor, gate.record.responseRef);
  }
  const challenge = await deps.catalogue.findPublished(input.challengeId);
  if (challenge === null) {
    return serviceError("not_found", "The challenge is unknown.");
  }
  const started = reduceChallengeSession(createChallengeSession(input.mode), { type: "start" });
  if (!started.ok) {
    return serviceError("invalid_transition", "The challenge session could not be started.");
  }
  const session: StoredChallengeSession = {
    id: deps.ids.next("attempt"),
    owner: owner.data,
    challengeId: challenge.id,
    challengeVersion: challenge.version,
    phase: started.state.phase,
    mode: started.state.mode,
    hintsUsed: started.state.hintsUsed,
    incorrectCount: started.state.incorrectCount,
    submissionLocked: started.state.submissionLocked,
    ...(challenge.staged !== undefined ? { stageIndex: 0 } : {}),
    startedAt: deps.clock.nowIso(),
  };
  const committed = await commitSessionProgress(
    deps,
    input.actor,
    {
      base: null,
      session,
      idempotency: {
        key: input.idempotencyKey,
        operation: "challenge_session",
        requestHash: hash,
        responseRef: session.id,
      },
    },
    "challenge_session",
    hash,
  );
  if (committed !== null) {
    return committed;
  }
  return { ok: true, data: await withStage(deps, { session, award: null }) };
}

async function answerAttempt(
  deps: ChallengeAttemptServiceDeps,
  input: AttemptCommand & ({ readonly answerId: string } | { readonly order: readonly string[] }),
): Promise<ServiceResult<AttemptView>> {
  return mutate(deps, input, "answer", async (session) => {
    const pinned = await pinnedPlay(deps, session);
    if (pinned === null) {
      return serviceError("not_found", "The published version for this attempt is not available.");
    }
    const judged = judgeAnswer(pinned, session.stageIndex ?? 0, input);
    if (!judged.ok) {
      return judged;
    }
    if (judged.data.advance) {
      return applyCommand(session, { type: "advance_stage" });
    }
    const reduced = applyCommand(session, {
      type: "submit_answer",
      correct: judged.data.correct,
    });
    if (!reduced.ok || reduced.data.session.phase !== "incorrect") {
      return reduced;
    }
    return applyCommand(reduced.data.session, { type: "retry" });
  });
}

function judgeAnswer(
  pinned: PinnedPlay,
  stageIndex: number,
  input: { readonly answerId?: string; readonly order?: readonly string[] },
): ServiceResult<{ readonly correct: boolean; readonly advance: boolean }> {
  if (pinned.stages !== null) {
    if (input.order !== undefined) {
      return serviceError("validation_error", "Choose the option for this stage.");
    }
    if (input.answerId === undefined) {
      return serviceError("validation_error", "Choose one answer.");
    }
    return judgeStage(pinned.stages, stageIndex, input.answerId);
  }
  if (input.order !== undefined) {
    if (pinned.order === null) {
      return serviceError("validation_error", "This challenge takes one answer.");
    }
    if (!isPermutation(pinned.order, input.order)) {
      return serviceError("validation_error", "Arrange every item once.");
    }
    return {
      ok: true,
      data: {
        correct: pinned.order.every((id, index) => input.order?.[index] === id),
        advance: false,
      },
    };
  }
  if (pinned.order !== null) {
    return serviceError("validation_error", "Submit the items in order.");
  }
  if (input.answerId === undefined) {
    return serviceError("validation_error", "Choose one answer.");
  }
  if (pinned.optionIds !== null && !pinned.optionIds.includes(input.answerId)) {
    return serviceError("validation_error", "Choose one of the options.");
  }
  return { ok: true, data: { correct: pinned.answerId === input.answerId, advance: false } };
}

function judgeStage(
  stages: readonly PinnedStage[],
  stageIndex: number,
  answerId: string,
): ServiceResult<{ readonly correct: boolean; readonly advance: boolean }> {
  const current = stages[stageIndex];
  if (current === undefined) {
    return serviceError("invalid_transition", "That stage is not open.");
  }
  if (current.options.some((option) => option.id === answerId)) {
    const correct = current.answerId === answerId;
    return { ok: true, data: { correct, advance: correct && stageIndex < stages.length - 1 } };
  }
  for (let index = stageIndex + 1; index < stages.length; index += 1) {
    const stage = stages[index];
    if (stage?.options.some((option) => option.id === answerId) === true) {
      return serviceError("validation_error", "That stage is not open yet.");
    }
  }
  for (let index = 0; index < stageIndex; index += 1) {
    const stage = stages[index];
    if (stage?.options.some((option) => option.id === answerId) === true) {
      return serviceError("validation_error", "That stage is already complete.");
    }
  }
  return serviceError("validation_error", "Choose one of the options.");
}

function isPermutation(order: readonly string[], submitted: readonly string[]): boolean {
  if (order.length !== submitted.length || new Set(submitted).size !== submitted.length) {
    return false;
  }
  return submitted.every((id) => order.includes(id));
}

async function mutate(
  deps: ChallengeAttemptServiceDeps,
  input: AttemptCommand,
  operation: "answer" | "hint",
  apply: (
    session: StoredChallengeSession,
  ) => ServiceResult<AttemptView> | Promise<ServiceResult<AttemptView>>,
): Promise<ServiceResult<AttemptView>> {
  const rejected = rejectUntrusted(input.untrusted);
  if (rejected !== null) {
    return rejected;
  }
  const owned = await loadOwned(deps, input.actor, input.sessionId);
  if (!owned.ok) {
    return owned;
  }
  const hash = requestHash(operation, { ...input.untrusted, sessionId: input.sessionId });
  const gate = await claimIdempotency(deps.idempotency, input.idempotencyKey, operation, hash);
  if (gate.kind === "error") {
    return gate.error;
  }
  if (gate.kind === "replay") {
    return loadOwned(deps, input.actor, input.sessionId);
  }
  const applied = await apply(owned.data.session);
  if (!applied.ok) {
    return applied;
  }
  const committed = await commitSessionProgress(
    deps,
    input.actor,
    {
      base: owned.data.session,
      session: applied.data.session,
      idempotency: {
        key: input.idempotencyKey,
        operation,
        requestHash: hash,
        responseRef: applied.data.session.id,
      },
    },
    operation,
    hash,
  );
  if (committed !== null) {
    return committed;
  }
  return { ok: true, data: await withStage(deps, applied.data) };
}

async function commitSessionProgress(
  deps: ChallengeAttemptServiceDeps,
  actor: AttemptActor,
  commit: SessionProgressCommit,
  operation: IdempotencyRecord["operation"],
  hash: string,
): Promise<ServiceResult<AttemptView> | null> {
  try {
    await deps.sessions.commitProgress(commit);
    return null;
  } catch (error) {
    if (isPersistenceConflict(error, "idempotency_conflict")) {
      const stored = await deps.idempotency.find(commit.idempotency.key);
      if (stored !== null && stored.operation === operation && stored.requestHash === hash) {
        return loadOwned(deps, actor, stored.responseRef);
      }
      return serviceError("conflict", "The idempotency key was reused with a different request.");
    }
    if (isPersistenceConflict(error, "revision_conflict")) {
      return serviceError("conflict", "The challenge session was updated by another request.");
    }
    throw error;
  }
}

async function finish(
  deps: ChallengeAttemptServiceDeps,
  input: AttemptCommand,
  operation: "reveal" | "completion",
  command: { readonly type: "reveal" } | { readonly type: "complete" },
): Promise<ServiceResult<AttemptView>> {
  const rejected = rejectUntrusted(input.untrusted);
  if (rejected !== null) {
    return rejected;
  }
  const owned = await loadOwned(deps, input.actor, input.sessionId);
  if (!owned.ok) {
    return owned;
  }
  const hash = requestHash(operation, { sessionId: input.sessionId });
  const gate = await claimIdempotency(deps.idempotency, input.idempotencyKey, operation, hash);
  if (gate.kind === "error") {
    return gate.error;
  }
  if (gate.kind === "replay") {
    if (gate.record.responseRef.endsWith(":duplicate")) {
      return serviceError("duplicate_award", "This ranked challenge was already awarded.");
    }
    return loadScored(deps, owned.data.session);
  }
  if (owned.data.session.phase === "completed" || owned.data.session.phase === "revealed") {
    return serviceError(
      "invalid_transition",
      "That action is not valid for this challenge session.",
    );
  }
  if (command.type === "complete" && owned.data.session.mode === "ranked") {
    const existing =
      (await deps.ledger.findAward(
        ownerKey(owned.data.session.owner),
        owned.data.session.challengeId,
        owned.data.session.challengeVersion,
      )) ??
      (await findTransferredAward(
        deps,
        owned.data.session.owner,
        owned.data.session.challengeId,
        owned.data.session.challengeVersion,
      ));
    if (existing !== null) {
      await deps.idempotency.save({
        key: input.idempotencyKey,
        operation,
        requestHash: hash,
        responseRef: `${owned.data.session.id}:duplicate`,
      });
      return serviceError("duplicate_award", "This ranked challenge was already awarded.");
    }
  }
  const reduced = applyCommand(owned.data.session, command);
  if (!reduced.ok) {
    return reduced;
  }
  const scored = scoreSession(toEngine(reduced.data.session), false);
  if (!scored.ok) {
    return serviceError(scored.code, "The attempt could not be scored.");
  }
  const owner = ownerKey(reduced.data.session.owner);
  const pinned = scored.writesLedger ? await pinnedPublished(deps, reduced.data.session) : null;
  if (scored.writesLedger && pinned === null) {
    return serviceError("not_found", "The published version for this attempt is not available.");
  }
  const recorded = scored.writesLedger
    ? recordAudit({
        action: "ranked_award",
        actorId: owner,
        clock: { source: "server", at: deps.clock.nowIso() },
      })
    : null;
  try {
    await deps.sessions.commitOutcome({
      session: reduced.data.session,
      award: scored.writesLedger
        ? {
            playerId: owner,
            challengeId: reduced.data.session.challengeId,
            challengeVersion: reduced.data.session.challengeVersion,
            award: scored.award,
          }
        : null,
      idempotency: {
        key: input.idempotencyKey,
        operation,
        requestHash: hash,
        responseRef: reduced.data.session.id,
      },
      audit: recorded !== null && recorded.ok ? recorded.record : null,
      progressionZone: pinned?.zone ?? null,
    });
  } catch (error) {
    if (isPersistenceConflict(error, "duplicate_award")) {
      await deps.idempotency.save({
        key: input.idempotencyKey,
        operation,
        requestHash: hash,
        responseRef: `${reduced.data.session.id}:duplicate`,
      });
      return serviceError("duplicate_award", "This ranked challenge was already awarded.");
    }
    if (isPersistenceConflict(error, "revision_conflict")) {
      return serviceError("conflict", "The challenge session was updated by another request.");
    }
    throw error;
  }
  const remembered = await rememberGuestPoints(deps, reduced.data.session, scored.award);
  if (!remembered.ok) {
    return remembered;
  }
  return {
    ok: true,
    data: await withExplanation(deps, { session: reduced.data.session, award: scored.award }),
  };
}

async function hintAttempt(
  deps: ChallengeAttemptServiceDeps,
  input: AttemptCommand,
): Promise<ServiceResult<AttemptView>> {
  const hinted = await mutate(deps, input, "hint", (session) =>
    applyCommand(session, { type: "use_hint" }),
  );
  if (!hinted.ok) {
    return hinted;
  }
  const pinned = await pinnedPlay(deps, hinted.data.session);
  const stageIndex = hinted.data.session.stageIndex ?? 0;
  const stageHint = pinned?.stages?.[stageIndex]?.hint;
  const hintText =
    pinned?.stages !== null && pinned?.stages !== undefined
      ? (stageHint ?? null)
      : (pinned?.hints[hinted.data.session.hintsUsed - 1] ?? null);
  return { ok: true, data: await withStage(deps, { ...hinted.data, hintText }) };
}

async function publishedChallenge(
  deps: ChallengeAttemptServiceDeps,
  actor: AttemptActor,
  challengeId: string,
): Promise<ServiceResult<PublishedChallenge>> {
  const owner = await resolveOwner(deps, actor);
  if (!owner.ok) {
    return owner;
  }
  const published = await deps.catalogue.findPublished(challengeId);
  if (published === null) {
    return serviceError("not_found", "The challenge is unknown.");
  }
  return { ok: true, data: published };
}

async function loadOwned(
  deps: ChallengeAttemptServiceDeps,
  actor: AttemptActor,
  sessionId: string,
): Promise<ServiceResult<AttemptView>> {
  const owner = await resolveOwner(deps, actor);
  if (!owner.ok) {
    return owner;
  }
  const session = await deps.sessions.findById(sessionId);
  if (session === null) {
    return serviceError("not_found", "The challenge session is unknown.");
  }
  if (!sameOwner(session.owner, owner.data)) {
    return serviceError("forbidden", "This challenge session belongs to another player.");
  }
  if (unfinishedChallengeExpired(session, deps.clock.nowIso())) {
    return serviceError("session_expired", "The unfinished challenge has expired.");
  }
  if (session.phase === "completed" || session.phase === "revealed") {
    return { ok: true, data: await withExplanation(deps, { session, award: null }) };
  }
  return { ok: true, data: await withStage(deps, { session, award: null }) };
}

async function loadScored(
  deps: ChallengeAttemptServiceDeps,
  session: StoredChallengeSession,
): Promise<ServiceResult<AttemptView>> {
  const stored = await deps.sessions.findById(session.id);
  if (stored === null) {
    return serviceError("not_found", "The challenge session is unknown.");
  }
  const award = await deps.ledger.findAward(
    ownerKey(stored.owner),
    stored.challengeId,
    stored.challengeVersion,
  );
  const visible = award?.award ?? zeroFromSession(stored);
  const remembered = await rememberGuestPoints(deps, stored, visible);
  if (!remembered.ok) {
    return remembered;
  }
  return { ok: true, data: await withExplanation(deps, { session: stored, award: visible }) };
}

async function rememberGuestPoints(
  deps: ChallengeAttemptServiceDeps,
  session: StoredChallengeSession,
  award: ScoreAward | null,
): Promise<ServiceResult<null>> {
  if (session.owner.kind !== "guest" || award === null || !award.eligible) {
    return { ok: true, data: null };
  }
  const progress = await deps.guests.recordProgress({
    sessionId: session.owner.sessionId,
    completedChallengeId: session.challengeId,
    points: award.finalScore,
    achievementIds: [],
  });
  if (!progress.ok) {
    return progress;
  }
  return { ok: true, data: null };
}

function zeroFromSession(session: StoredChallengeSession): ScoreAward | null {
  if (session.phase !== "completed" && session.phase !== "revealed") {
    return null;
  }
  const scored = scoreSession(toEngine(session), false);
  return scored.ok ? scored.award : null;
}

async function resolveOwner(
  deps: ChallengeAttemptServiceDeps,
  actor: AttemptActor,
): Promise<ServiceResult<SessionOwner>> {
  if (actor.kind === "guest") {
    const guest = await activeGuest(deps, actor.credential);
    if (!guest.ok) {
      return guest;
    }
    return { ok: true, data: { kind: "guest", sessionId: guest.data.id } };
  }
  const player = await deps.players.findById(actor.playerId);
  if (player === null || player.kind !== "registered") {
    return serviceError("not_found", "The registered player is unknown.");
  }
  if (player.status === "deleted" || player.status === "suspended") {
    return serviceError("account_unavailable", "This account cannot play.");
  }
  return { ok: true, data: { kind: "player", playerId: player.playerId } };
}

function sameOwner(left: SessionOwner, right: SessionOwner): boolean {
  if (left.kind === "guest" && right.kind === "guest") {
    return left.sessionId === right.sessionId;
  }
  if (left.kind === "player" && right.kind === "player") {
    return left.playerId === right.playerId;
  }
  return false;
}

async function activeGuest(deps: ChallengeAttemptServiceDeps, credential: string) {
  const guest = await deps.guests.getByCredential(credential);
  if (!guest.ok) {
    return guest;
  }
  if (guest.data.status === "merged") {
    return serviceError("conflict", "This guest session is already merged.");
  }
  if (guest.data.status !== "active") {
    return serviceError("session_expired", "The guest session is expired.");
  }
  return guest;
}

function applyCommand(
  session: StoredChallengeSession,
  command: Parameters<typeof reduceChallengeSession>[1],
): ServiceResult<AttemptView> {
  const reduced = reduceChallengeSession(toEngine(session), command);
  if (!reduced.ok) {
    return serviceError(
      reduced.code,
      reduced.code === "hint_limit"
        ? "A challenge accepts at most two hints."
        : "That action is not valid for this challenge session.",
    );
  }
  return {
    ok: true,
    data: {
      session: {
        ...session,
        phase: reduced.state.phase,
        hintsUsed: reduced.state.hintsUsed,
        incorrectCount: reduced.state.incorrectCount,
        submissionLocked: reduced.state.submissionLocked,
        ...(session.stageIndex !== undefined || reduced.state.stageIndex > 0
          ? { stageIndex: reduced.state.stageIndex }
          : {}),
      },
      award: null,
    },
  };
}

function toEngine(session: StoredChallengeSession): ChallengeSessionState {
  return {
    phase: session.phase,
    mode: session.mode,
    hintsUsed: session.hintsUsed,
    incorrectCount: session.incorrectCount,
    submissionLocked: session.submissionLocked,
    rankedAwardConsumed: session.phase === "completed" && session.mode === "ranked",
    stageIndex: session.stageIndex ?? 0,
  };
}

function ownerKey(owner: SessionOwner): string {
  return owner.kind === "guest" ? `guest:${owner.sessionId}` : owner.playerId;
}

async function findTransferredAward(
  deps: ChallengeAttemptServiceDeps,
  owner: SessionOwner,
  challengeId: string,
  version: number,
): Promise<StoredAward | null> {
  if (owner.kind !== "player") {
    return null;
  }
  const player = await deps.players.findById(owner.playerId);
  if (player === null) {
    return null;
  }
  for (const guestId of player.mergedGuestSessionIds) {
    const award = await deps.ledger.findAward(`guest:${guestId}`, challengeId, version);
    if (award !== null) {
      return award;
    }
  }
  return null;
}

interface PinnedStage {
  readonly id: string;
  readonly prompt: string;
  readonly options: readonly { readonly id: string; readonly label: string }[];
  readonly answerId: string;
  readonly hint?: string;
}

interface PinnedPlay {
  readonly answerId: string;
  readonly zone: ZoneSlug;
  readonly optionIds: readonly string[] | null;
  readonly order: readonly string[] | null;
  readonly stages: readonly PinnedStage[] | null;
  readonly hints: readonly string[];
  readonly explanation: string | null;
}

async function pinnedPublished(
  deps: ChallengeAttemptServiceDeps,
  session: StoredChallengeSession,
): Promise<{ readonly answerId: string; readonly zone: ZoneSlug } | null> {
  const pinned = await pinnedPlay(deps, session);
  return pinned === null ? null : { answerId: pinned.answerId, zone: pinned.zone };
}

async function pinnedPlay(
  deps: ChallengeAttemptServiceDeps,
  session: StoredChallengeSession,
): Promise<PinnedPlay | null> {
  const stored = await deps.content.find(session.challengeId, session.challengeVersion);
  if (
    stored !== null &&
    stored.version.status === "published" &&
    stored.version.version === session.challengeVersion
  ) {
    return playFromVersion(stored.version);
  }
  const live = await deps.catalogue.findPublished(session.challengeId);
  if (live === null || live.version !== session.challengeVersion) {
    return null;
  }
  if (live.sequence !== undefined || live.staged !== undefined || live.visual !== undefined) {
    return null;
  }
  const answerId = await deps.catalogue.correctAnswerId(session.challengeId);
  if (answerId === null) {
    return null;
  }
  return {
    answerId,
    zone: live.zone,
    optionIds: live.choice?.options.map((option) => option.id) ?? null,
    order: null,
    stages: null,
    hints: [],
    explanation: null,
  };
}

function playFromVersion(version: {
  readonly answerId: string;
  readonly zone: ZoneSlug;
  readonly mechanic?: "choice" | "sequence" | "staged" | "visual";
  readonly options?: readonly { readonly id: string; readonly label: string }[];
  readonly order?: readonly string[];
  readonly stages?: readonly {
    readonly id: string;
    readonly prompt: string;
    readonly options: readonly { readonly id: string; readonly label: string }[];
    readonly answerId: string;
    readonly hint?: string;
  }[];
  readonly hints?: readonly string[];
  readonly explanation?: string;
}): PinnedPlay | null {
  if (
    version.mechanic === "sequence" &&
    (version.order === undefined || version.order.length < 2)
  ) {
    return null;
  }
  if (
    version.mechanic === "staged" &&
    (version.stages === undefined || version.stages.length < 3)
  ) {
    return null;
  }
  return {
    answerId: version.answerId,
    zone: version.zone,
    optionIds:
      version.mechanic === "choice" || version.mechanic === "visual"
        ? (version.options?.map((option) => option.id) ?? [])
        : null,
    order: version.mechanic === "sequence" ? [...(version.order ?? [])] : null,
    stages:
      version.mechanic === "staged"
        ? (version.stages?.map((stage) => ({
            id: stage.id,
            prompt: stage.prompt,
            options: stage.options.map((option) => ({ id: option.id, label: option.label })),
            answerId: stage.answerId,
            ...(stage.hint !== undefined ? { hint: stage.hint } : {}),
          })) ?? null)
        : null,
    hints: version.hints ?? [],
    explanation: version.explanation ?? null,
  };
}

async function withStage(
  deps: ChallengeAttemptServiceDeps,
  view: AttemptView,
): Promise<AttemptView> {
  if (view.session.phase !== "in_progress" && view.session.phase !== "incorrect") {
    return view;
  }
  const pinned = await pinnedPlay(deps, view.session);
  const stages = pinned?.stages;
  if (stages === null || stages === undefined) {
    return view;
  }
  const index = view.session.stageIndex ?? 0;
  const stage = stages[index];
  if (stage === undefined) {
    return view;
  }
  return {
    ...view,
    stage: {
      index,
      count: stages.length,
      id: stage.id,
      prompt: stage.prompt,
      options: stage.options.map((option) => ({ id: option.id, label: option.label })),
      hintAvailable: stage.hint !== undefined && view.session.hintsUsed < 2,
    },
  };
}

async function withExplanation(
  deps: ChallengeAttemptServiceDeps,
  view: AttemptView,
): Promise<AttemptView> {
  if (view.session.phase !== "revealed" && view.session.phase !== "completed") {
    return view;
  }
  const pinned = await pinnedPlay(deps, view.session);
  if (pinned?.explanation === null || pinned?.explanation === undefined) {
    return view;
  }
  return { ...view, explanation: pinned.explanation };
}

function rejectSuppliedSchedule(
  body: Readonly<Record<string, unknown>>,
): ReturnType<typeof serviceError> | null {
  if ("date" in body || "startsAt" in body || "endsAt" in body || "awardedAt" in body) {
    return serviceError("client_clock_rejected", "The server clock is UTC.");
  }
  if (
    "challengeVersion" in body ||
    "version" in body ||
    "seasonId" in body ||
    "assignmentId" in body ||
    "difficulty" in body
  ) {
    return serviceError("validation_error", "The server chooses the published version.");
  }
  return null;
}

function rejectUntrusted(
  body: Readonly<Record<string, unknown>>,
): ReturnType<typeof serviceError> | null {
  if (clientSubmittedScore(body) || "correct" in body) {
    return serviceError("client_score_rejected", "The server scores the attempt.");
  }
  if ("stageIndex" in body || "stageId" in body || "currentStage" in body) {
    return serviceError("validation_error", "The server chooses the stage.");
  }
  if (
    "role" in body ||
    "playerId" in body ||
    "guestId" in body ||
    "sub" in body ||
    "subject" in body ||
    "email" in body ||
    "emailVerified" in body ||
    "groups" in body ||
    "cognito" in body ||
    "username" in body ||
    "token" in body ||
    "tokenExpiresAt" in body ||
    "expiresAt" in body
  ) {
    return serviceError("client_identity_rejected", "The server assigns identity and expiry.");
  }
  return null;
}
