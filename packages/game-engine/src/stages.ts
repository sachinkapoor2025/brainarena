/**
 * Stage progression for games that ask for several choices before one server-checked answer.
 * Points stay in scoreChallenge, which the server runs. This reducer never awards points.
 */

export interface StageSpec {
  readonly id: string;
  readonly solutionId: string;
}

export interface StageBoardState {
  readonly phase: "briefing" | "stage" | "answer" | "solved" | "revealed" | "completed";
  readonly stageIndex: number;
  readonly stageMisses: number;
  readonly finalMisses: number;
  readonly hintsUsed: number;
  readonly lastChoiceId: string | null;
  readonly lastCorrect: boolean | null;
}

export type StageBoardCommand =
  | { readonly type: "begin" }
  | { readonly type: "choose"; readonly choiceId: string }
  | { readonly type: "server_hint"; readonly hintsUsed: number }
  | { readonly type: "server_incorrect" }
  | { readonly type: "server_solved" }
  | { readonly type: "server_revealed" }
  | { readonly type: "server_completed" }
  | { readonly type: "replay" };

export type StageBoardResult =
  | { readonly ok: true; readonly state: StageBoardState }
  | { readonly ok: false; readonly code: "invalid_transition" | "hint_limit" };

export function createStageBoard(): StageBoardState {
  return {
    phase: "briefing",
    stageIndex: 0,
    stageMisses: 0,
    finalMisses: 0,
    hintsUsed: 0,
    lastChoiceId: null,
    lastCorrect: null,
  };
}

export function reduceStageBoard(
  state: StageBoardState,
  command: StageBoardCommand,
  stages: readonly StageSpec[],
): StageBoardResult {
  switch (command.type) {
    case "begin":
      return state.phase === "briefing" && stages.length > 0
        ? ok({ ...state, phase: "stage" })
        : invalid();
    case "choose":
      return choose(state, command.choiceId, stages);
    case "server_hint":
      return noteHint(state, command.hintsUsed);
    case "server_incorrect":
      return state.phase === "answer"
        ? ok({ ...state, finalMisses: state.finalMisses + 1, lastCorrect: false })
        : invalid();
    case "server_solved":
      return state.phase === "answer"
        ? ok({ ...state, phase: "solved", lastCorrect: true })
        : invalid();
    case "server_revealed":
      return state.phase === "stage" || state.phase === "answer"
        ? ok({ ...state, phase: "revealed" })
        : invalid();
    case "server_completed":
      return state.phase === "solved" ? ok({ ...state, phase: "completed" }) : invalid();
    case "replay":
      return ok(createStageBoard());
    default: {
      const unreachable: never = command;
      return unreachable;
    }
  }
}

function choose(
  state: StageBoardState,
  choiceId: string,
  stages: readonly StageSpec[],
): StageBoardResult {
  if (state.phase !== "stage") {
    return invalid();
  }
  const stage = stages[state.stageIndex];
  if (stage === undefined) {
    return invalid();
  }
  if (stage.solutionId !== choiceId) {
    return ok({
      ...state,
      stageMisses: state.stageMisses + 1,
      lastChoiceId: choiceId,
      lastCorrect: false,
    });
  }
  const nextIndex = state.stageIndex + 1;
  if (nextIndex >= stages.length) {
    return ok({
      ...state,
      phase: "answer",
      stageIndex: nextIndex,
      lastChoiceId: choiceId,
      lastCorrect: true,
    });
  }
  return ok({
    ...state,
    stageIndex: nextIndex,
    lastChoiceId: choiceId,
    lastCorrect: true,
  });
}

function noteHint(state: StageBoardState, hintsUsed: number): StageBoardResult {
  if (state.phase !== "stage" && state.phase !== "answer") {
    return invalid();
  }
  if (!Number.isInteger(hintsUsed) || hintsUsed < state.hintsUsed) {
    return invalid();
  }
  if (hintsUsed > 2) {
    return { ok: false, code: "hint_limit" };
  }
  return ok({ ...state, hintsUsed });
}

function ok(state: StageBoardState): StageBoardResult {
  return { ok: true, state };
}

function invalid(): StageBoardResult {
  return { ok: false, code: "invalid_transition" };
}
