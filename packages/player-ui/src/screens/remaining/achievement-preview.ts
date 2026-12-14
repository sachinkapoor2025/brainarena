export const achievementPreviewKind = "development-preview" as const;

export const achievementShelf = {
  kind: achievementPreviewKind,
  earned: false as const,
  shelfLabel: "11 / 20",
  notice:
    "Design shelf from the artboard. Nothing here was awarded, and no mastery threshold is stored.",
  items: [
    {
      id: "ace",
      title: "First-Try Ace",
      detail: "Score 100 pts with zero hints.",
      presentation: "sample-open",
    },
    {
      id: "spark",
      title: "7-Day Spark",
      detail: "Play a daily case 7 days straight.",
      presentation: "sample-open",
    },
    {
      id: "hopper",
      title: "Zone Hopper",
      detail: "Score in all 5 BrainArena zones.",
      presentation: "locked",
    },
    {
      id: "india",
      title: "Top 100 India",
      detail: "The artboard's sample rank is #212 in India. That rank was not updated.",
      presentation: "locked",
    },
  ],
} as const;
