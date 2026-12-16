export interface PlayableChoice {
  readonly id: string;
  readonly label: string;
}

export interface PlayableStage {
  readonly id: string;
  readonly title: string;
  readonly prompt: string;
  readonly choices: readonly PlayableChoice[];
  readonly solutionId: string;
  readonly plate: string;
  readonly success: string;
  readonly miss: string;
}

export interface PlayableGame {
  readonly zone: "puzzle";
  readonly title: string;
  readonly introduction: string;
  readonly instructions: string;
  readonly stages: readonly PlayableStage[];
  readonly hints: readonly [string, string];
  readonly finalPrompt: string;
  readonly explanation: string;
}
