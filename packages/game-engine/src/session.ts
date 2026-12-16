import { scoreChallenge, type ScoreResult } from "./scoring.js";

export const challengeSessionPhases = [
  "created",
  "in_progress",
  "incorrect",
  "solved",
  "revealed",
  "completed",
] as const;

export type ChallengeSessionPhase = (typeof challengeSessionPhases)[number];

export type SessionMode = "ranked" | "replay" | "practice";

export interface ChallengeSessionState {
  readonly phase: ChallengeSessionPhase;
  readonly mode: SessionMode;
  readonly hintsUsed: number;
  readonly incorrectCount: number;
  readonly submissionLocked: boolean;
  readonly rankedAwardConsumed: boolean;
  readonly stageIndex: number;
}

export type SessionCommand =
  | { readonly type: "start" }
  | { readonly type: "submit_answer"; readonly correct: boolean }
  | { readonly type: "advance_stage" }
  | { readonly type: "retry" }
  | { readonly type: "use_hint" }
  | { readonly type: "reveal" }
  | { readonly type: "complete" };

export type SessionResult =
  | { readonly ok: true; readonly state: ChallengeSessionState }
  | { readonly ok: false; readonly code: "invalid_transition" | "hint_limit" };

export function createChallengeSession(mode: SessionMode = "ranked"): ChallengeSessionState {
  return {
    phase: "created",
    mode,
    hintsUsed: 0,
    incorrectCount: 0,
    submissionLocked: false,
    rankedAwardConsumed: false,
    stageIndex: 0,
  };
}

export function reduceChallengeSession(
  state: ChallengeSessionState,
  command: SessionCommand,
): SessionResult {
  switch (command.type) {
    case "start":
      return state.phase === "created" ? ok({ ...state, phase: "in_progress" }) : invalid();
    case "submit_answer":
      if (state.phase !== "in_progress" || state.submissionLocked) {
        return invalid();
      }
      if (command.correct) {
        return ok({ ...state, phase: "solved", submissionLocked: true });
      }
      return ok({
        ...state,
        phase: "incorrect",
        incorrectCount: state.incorrectCount + 1,
        submissionLocked: true,
      });
    case "advance_stage":
      if (state.phase !== "in_progress" || state.submissionLocked) {
        return invalid();
      }
      return ok({ ...state, stageIndex: state.stageIndex + 1 });
    case "retry":
      if (state.phase !== "incorrect") {
        return invalid();
      }
      return ok({ ...state, phase: "in_progress", submissionLocked: false });
    case "use_hint":
      if (state.phase !== "in_progress" && state.phase !== "incorrect") {
        return invalid();
      }
      if (state.hintsUsed >= 2) {
        return { ok: false, code: "hint_limit" };
      }
      return ok({ ...state, hintsUsed: state.hintsUsed + 1 });
    case "reveal":
      if (state.phase !== "in_progress" && state.phase !== "incorrect") {
        return invalid();
      }
      return ok({ ...state, phase: "revealed", submissionLocked: true });
    case "complete":
      if (state.phase !== "solved") {
        return invalid();
      }
      return ok({
        ...state,
        phase: "completed",
        submissionLocked: true,
        rankedAwardConsumed: state.mode === "ranked" || state.rankedAwardConsumed,
      });
    default: {
      const unreachable: never = command;
      return unreachable;
    }
  }
}

export function scoreSession(
  state: ChallengeSessionState,
  priorRankedAward: boolean,
): ScoreResult | { readonly ok: false; readonly code: "invalid_transition" } {
  if (state.phase !== "completed" && state.phase !== "revealed") {
    return { ok: false, code: "invalid_transition" };
  }
  return scoreChallenge({
    hintsUsed: state.hintsUsed,
    incorrectCount: state.incorrectCount,
    outcome: state.phase === "revealed" ? "revealed" : "solved",
    mode: state.mode,
    alreadyAwarded: priorRankedAward,
  });
}

function ok(state: ChallengeSessionState): SessionResult {
  return { ok: true, state };
}

function invalid(): SessionResult {
  return { ok: false, code: "invalid_transition" };
}
