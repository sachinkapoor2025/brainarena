export const scoringPreviewKind = "development-preview" as const;

export type ScoreOutcome = "unsolved" | "solved" | "revealed";
export type PlayMode = "ranked" | "replay" | "practice";

export interface ScoreInput {
  hintsUsed: number;
  incorrectCount: number;
  outcome: ScoreOutcome;
  mode: PlayMode;
}

export interface ScorePreview {
  kind: typeof scoringPreviewKind;
  authoritative: false;
  base: 0 | 60;
  bonus: number;
  total: number;
  hintsUsed: number;
  incorrectCount: number;
  extraMisses: number;
  hintPenalty: number;
  missPenalty: number;
  reason: string;
}

const basePoints = 60;
const bonusPool = 40;
const hintCost = 15;
const extraMissCost = 5;
const maxHints = 2;

export function previewScore(input: ScoreInput): ScorePreview {
  const hintsUsed = clamp(input.hintsUsed, 0, maxHints);
  const incorrectCount = clamp(input.incorrectCount, 0, 99);
  const extraMisses = Math.max(0, incorrectCount - 1);
  const hintPenalty = hintCost * hintsUsed;
  const missPenalty = extraMissCost * extraMisses;
  const bonus = Math.max(0, bonusPool - hintPenalty - missPenalty);
  const rankedSolve = input.outcome === "solved" && input.mode === "ranked";
  const awardedBonus = rankedSolve ? bonus : 0;
  const base = rankedSolve ? basePoints : 0;
  return {
    kind: scoringPreviewKind,
    authoritative: false,
    base,
    bonus: awardedBonus,
    total: base + awardedBonus,
    hintsUsed,
    incorrectCount,
    extraMisses,
    hintPenalty,
    missPenalty,
    reason: scoreReason(input, rankedSolve),
  };
}

export function completionNavigation(kind: "next" | "zones" | "home"): {
  path: string;
  awardsPoints: false;
} {
  if (kind === "next") {
    return { path: "/zones/mystery", awardsPoints: false };
  }
  if (kind === "home") {
    return { path: "/home", awardsPoints: false };
  }
  return { path: "/zones", awardsPoints: false };
}

function scoreReason(input: ScoreInput, rankedSolve: boolean): string {
  if (input.outcome === "revealed") {
    return "Solution reveal awards 0 ranking points.";
  }
  if (input.mode === "replay") {
    return "Replay awards 0 ranking points.";
  }
  if (input.mode === "practice") {
    return "Practice awards 0 ranking points.";
  }
  if (!rankedSolve) {
    return "A valid ranked solve is required before points are previewed.";
  }
  return "Development preview of a ranked solve. This total was not written to a ledger.";
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, Math.trunc(value)));
}
