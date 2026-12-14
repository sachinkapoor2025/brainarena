export const SCORING_RULE_VERSION = "scoring-v1" as const;

export const BASE_POINTS = 60;
export const BONUS_POOL = 40;
export const HINT_COST = 15;
export const EXTRA_MISS_COST = 5;
export const MAX_HINTS = 2;

export const scoreReasons = ["ranked_solve", "reveal", "replay", "practice", "unsolved"] as const;

export type ScoreReason = (typeof scoreReasons)[number];

export type AwardMode = "ranked" | "replay" | "practice";

export type AwardOutcome = "unsolved" | "solved" | "revealed";

export interface ScoreCommand {
  readonly hintsUsed: number;
  readonly incorrectCount: number;
  readonly outcome: AwardOutcome;
  readonly mode: AwardMode;
  readonly alreadyAwarded: boolean;
}

export interface ScoreAward {
  readonly ruleVersion: typeof SCORING_RULE_VERSION;
  readonly basePoints: 0 | 60;
  readonly bonusPoints: number;
  readonly hintDeduction: number;
  readonly incorrectDeduction: number;
  readonly finalScore: number;
  readonly eligible: boolean;
  readonly reason: ScoreReason;
}

export type ScoreResult =
  | { readonly ok: true; readonly award: ScoreAward; readonly writesLedger: boolean }
  | {
      readonly ok: false;
      readonly code: "duplicate_award" | "invalid_hint_count" | "invalid_incorrect_count";
    };

export type RankingUpdateResult = {
  readonly status: "applied" | "rejected_duplicate" | "ineligible";
  readonly pointsAdded: number;
};

const clientScoreFields = ["finalScore", "score", "rankedAward"] as const;

export function clientSubmittedScore(body: Readonly<Record<string, unknown>>): boolean {
  return clientScoreFields.some((field) => field in body);
}

export function scoreChallenge(command: ScoreCommand): ScoreResult {
  if (
    !Number.isInteger(command.hintsUsed) ||
    command.hintsUsed < 0 ||
    command.hintsUsed > MAX_HINTS
  ) {
    return { ok: false, code: "invalid_hint_count" };
  }
  if (!Number.isInteger(command.incorrectCount) || command.incorrectCount < 0) {
    return { ok: false, code: "invalid_incorrect_count" };
  }
  const reason = awardReason(command);
  if (reason === "ranked_solve" && command.alreadyAwarded) {
    return { ok: false, code: "duplicate_award" };
  }
  if (reason !== "ranked_solve") {
    return { ok: true, award: zeroAward(reason), writesLedger: false };
  }
  const hintDeduction = HINT_COST * command.hintsUsed;
  const extraMisses = Math.max(0, command.incorrectCount - 1);
  const incorrectDeduction = EXTRA_MISS_COST * extraMisses;
  const bonusPoints = Math.max(0, BONUS_POOL - hintDeduction - incorrectDeduction);
  return {
    ok: true,
    writesLedger: true,
    award: {
      ruleVersion: SCORING_RULE_VERSION,
      basePoints: 60,
      bonusPoints,
      hintDeduction,
      incorrectDeduction,
      finalScore: BASE_POINTS + bonusPoints,
      eligible: true,
      reason: "ranked_solve",
    },
  };
}

export function applyRankingUpdate(input: {
  readonly award: ScoreAward | null;
  readonly duplicate: boolean;
}): RankingUpdateResult {
  if (input.duplicate) {
    return { status: "rejected_duplicate", pointsAdded: 0 };
  }
  if (input.award === null || !input.award.eligible) {
    return { status: "ineligible", pointsAdded: 0 };
  }
  return { status: "applied", pointsAdded: input.award.finalScore };
}

function awardReason(command: ScoreCommand): ScoreReason {
  if (command.outcome === "revealed") {
    return "reveal";
  }
  if (command.mode === "replay") {
    return "replay";
  }
  if (command.mode === "practice") {
    return "practice";
  }
  if (command.outcome === "solved") {
    return "ranked_solve";
  }
  return "unsolved";
}

function zeroAward(reason: Exclude<ScoreReason, "ranked_solve">): ScoreAward {
  return {
    ruleVersion: SCORING_RULE_VERSION,
    basePoints: 0,
    bonusPoints: 0,
    hintDeduction: 0,
    incorrectDeduction: 0,
    finalScore: 0,
    eligible: false,
    reason,
  };
}
