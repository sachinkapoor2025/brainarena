export const gameEnginePackage = "@brainarena/game-engine" as const;

export function gameEngineReady(): true {
  return true;
}

export {
  applyRankingUpdate,
  BASE_POINTS,
  BONUS_POOL,
  clientSubmittedScore,
  EXTRA_MISS_COST,
  HINT_COST,
  MAX_HINTS,
  scoreChallenge,
  SCORING_RULE_VERSION,
  scoreReasons,
} from "./scoring.js";
export type {
  AwardMode,
  AwardOutcome,
  RankingUpdateResult,
  ScoreAward,
  ScoreCommand,
  ScoreReason,
  ScoreResult,
} from "./scoring.js";
export {
  challengeSessionPhases,
  createChallengeSession,
  reduceChallengeSession,
  scoreSession,
} from "./session.js";
export { createSequenceBoard, reduceSequenceBoard } from "./sequence.js";
export { createStageBoard, reduceStageBoard } from "./stages.js";
export type {
  ChallengeSessionPhase,
  ChallengeSessionState,
  SessionCommand,
  SessionMode,
  SessionResult,
} from "./session.js";
export type { SequenceBoardCommand, SequenceBoardResult, SequenceBoardState } from "./sequence.js";
export type { StageBoardCommand, StageBoardResult, StageBoardState, StageSpec } from "./stages.js";
