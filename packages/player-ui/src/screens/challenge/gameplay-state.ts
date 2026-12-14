export type PlayMode = "ranked" | "replay" | "practice";

export interface ChallengeFacts {
  suspects: readonly { id: string; correct: boolean }[];
}

export type ChallengePhase = "playing" | "incorrect" | "revealed" | "completed";

export interface GameplayState {
  phase: ChallengePhase;
  mode: PlayMode;
  selectedId: string | null;
  hintsUsed: number;
  hintsOpen: boolean;
  incorrectCount: number;
  missedIds: readonly string[];
  submissionLocked: boolean;
}

export type GameplayAction =
  | { type: "select"; suspectId: string }
  | { type: "accuse" }
  | { type: "retry" }
  | { type: "open-hints" }
  | { type: "close-hints" }
  | { type: "use-hint" }
  | { type: "reveal" }
  | { type: "replay" }
  | { type: "practice" }
  | { type: "reset"; mode: PlayMode };

export function createGameplay(mode: PlayMode = "ranked"): GameplayState {
  return {
    phase: "playing",
    mode,
    selectedId: null,
    hintsUsed: 0,
    hintsOpen: false,
    incorrectCount: 0,
    missedIds: [],
    submissionLocked: false,
  };
}

export function reduceGameplay(
  state: GameplayState,
  action: GameplayAction,
  challenge: ChallengeFacts,
): GameplayState {
  if (action.type === "reset") {
    return createGameplay(action.mode);
  }
  if (action.type === "replay") {
    return createGameplay("replay");
  }
  if (action.type === "practice") {
    return createGameplay("practice");
  }
  if (action.type === "select") {
    if (state.phase !== "playing" || state.submissionLocked) {
      return state;
    }
    if (state.missedIds.includes(action.suspectId)) {
      return state;
    }
    if (!challenge.suspects.some((suspect) => suspect.id === action.suspectId)) {
      return state;
    }
    return { ...state, selectedId: action.suspectId };
  }
  if (action.type === "accuse") {
    if (state.phase !== "playing" || state.submissionLocked || state.selectedId === null) {
      return state;
    }
    if (state.missedIds.includes(state.selectedId)) {
      return state;
    }
    const correct = challenge.suspects.find((suspect) => suspect.correct);
    if (correct !== undefined && state.selectedId === correct.id) {
      return { ...state, phase: "completed", submissionLocked: true };
    }
    return {
      ...state,
      phase: "incorrect",
      incorrectCount: state.incorrectCount + 1,
      missedIds: [...state.missedIds, state.selectedId],
      submissionLocked: true,
    };
  }
  if (action.type === "retry") {
    if (state.phase !== "incorrect") {
      return state;
    }
    return { ...state, phase: "playing", selectedId: null, submissionLocked: false };
  }
  if (action.type === "open-hints") {
    if (state.phase === "completed" || state.phase === "revealed") {
      return state;
    }
    return { ...state, hintsOpen: true };
  }
  if (action.type === "close-hints") {
    return { ...state, hintsOpen: false };
  }
  if (action.type === "use-hint") {
    if (state.hintsUsed >= 2 || state.phase === "completed" || state.phase === "revealed") {
      return state;
    }
    return { ...state, hintsUsed: state.hintsUsed + 1, hintsOpen: true };
  }
  if (state.phase === "completed" || state.phase === "revealed") {
    return state;
  }
  return { ...state, phase: "revealed", submissionLocked: true, hintsOpen: false };
}
