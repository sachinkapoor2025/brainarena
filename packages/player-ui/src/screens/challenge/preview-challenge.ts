export const previewChallengeKind = "development-preview" as const;

export interface PreviewSuspect {
  id: string;
  name: string;
  detail: string;
  correct: boolean;
  feedbackTitle: string;
  feedback: string;
}

export interface PreviewHint {
  id: string;
  text: string;
}

export interface PreviewChallenge {
  id: string;
  zone: string;
  title: string;
  brief: string;
  wideBrief: string;
  suspects: readonly PreviewSuspect[];
  hints: readonly [PreviewHint, PreviewHint];
  solutionTitle: string;
  solution: string;
}

export const previewChallengeLibrary = {
  kind: previewChallengeKind,
  notice: "Development preview case. Not the live challenge library.",
  cases: [
    {
      id: "the-missing-mango-cake",
      zone: "Mystery Zone",
      title: "The Missing Mango Cake",
      brief:
        "The bakery's prize mango cake vanished at 9:05 pm while rain poured outside. Who is lying?",
      wideBrief:
        "The bakery's prize mango cake vanished at 9:05 pm while rain poured outside. Spot the contradiction in the suspects' alibis.",
      suspects: [
        {
          id: "tina",
          name: "Tina",
          detail: "Muddy boots matched her 8:50 pm delivery.",
          correct: false,
          feedbackTitle: "Tina's Alibi Checks Out!",
          feedback:
            "Her muddy boots matched her 8:50 pm delivery log. Recheck the 9:05 pm arrivals.",
        },
        {
          id: "mei-lin",
          name: "Mei Lin",
          detail: "Arrived at 9:10 pm with a bone-dry umbrella.",
          correct: true,
          feedbackTitle: "",
          feedback: "",
        },
        {
          id: "rohan",
          name: "Rohan",
          detail: "Locked the back alley gate at 8:45 pm.",
          correct: false,
          feedbackTitle: "Rohan's Timing Checks Out",
          feedback:
            "The alley gate was locked at 8:45 pm, before the cake vanished. Recheck who arrived around 9:05 pm.",
        },
      ],
      hints: [
        {
          id: "weather",
          text: "Check the weather outside at 9:05 pm — anyone walking in should have wet gear.",
        },
        {
          id: "contradiction",
          text: "Compare arrival time with wet or dry gear. Someone who walked in from the rain would not be dry.",
        },
      ],
      solutionTitle: "It Was Mei Lin",
      solution:
        "Rain poured continuously from 8:30 to 9:30 pm. Mei Lin's umbrella was bone-dry because she never stepped outside—she hid the cake in the pantry before 9:05 pm.",
    },
  ],
} as const satisfies {
  kind: typeof previewChallengeKind;
  notice: string;
  cases: readonly PreviewChallenge[];
};

export function findPreviewChallenge(id: string): PreviewChallenge | null {
  const match = previewChallengeLibrary.cases.find((item) => item.id === id);
  return match ?? null;
}

export function correctSuspect(challenge: PreviewChallenge): PreviewSuspect {
  const suspect = challenge.suspects.find((item) => item.correct);
  if (suspect === undefined) {
    throw new Error("Preview challenge is missing a correct suspect.");
  }
  return suspect;
}
