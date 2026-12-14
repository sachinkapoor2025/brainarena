export const developmentPreviewKind = "development-preview" as const;

export const homePreview = {
  kind: developmentPreviewKind,
  notice: "Sample artboard figures. Not a player record, score, streak, or rank.",
  greeting: "Hey Ananya!",
  tabletGreeting: "Welcome back, Ananya!",
  desktopGreeting: "Hey Ananya, ready to play?",
  level: "LEVEL 14 · PATTERN SEEKER",
  dailyAssigned: false,
  dailyTitle: "Daily challenge",
  dailyEyebrow: "ONE GLOBAL CASE",
  dailyBody:
    "No daily challenge is assigned. Reset is 00:00 UTC. No other challenge is substituted.",
  seasonActive: false,
  seasonTitle: "Season",
  seasonBody: "No season is active. Season points, ranks, rewards, and countdowns are not shown.",
} as const;

export const transferPreview = {
  kind: developmentPreviewKind,
  notice: "Sample guest ledger from the artboard. Confirm does not merge progress.",
  eyebrow: "GUEST PROFILE · +185 PTS",
  ready: "2 Challenges Ready",
  explanation:
    "Idempotent merge prevents duplicate points. This screen only previews that explanation.",
  challenges: [
    { title: "The Missing Mango Cake", points: "+85 pts" },
    { title: "Neon Bridge Riddle", points: "+100 pts" },
  ],
  blocked: "Duplicate Challenge Rewards",
  states: [
    {
      id: "pending",
      group: "states",
      title: "Transfer Pending",
      body: "Queued after email verification.",
      label: "PENDING",
    },
    {
      id: "processing",
      group: "states",
      title: "Processing Merge",
      body: "Deduplicating challenge versions.",
      label: "PROCESSING",
    },
    {
      id: "completed",
      group: "states",
      title: "Transfer Completed",
      body: "Design state only. Points were not credited to a ledger.",
      label: "PREVIEW",
    },
    {
      id: "failed",
      group: "edge",
      title: "Transfer Failed",
      body: "Temporary sync error. No points were lost or duplicated.",
      label: "PREVIEW",
    },
    {
      id: "already",
      group: "edge",
      title: "Already Transferred",
      body: "This sample says a guest session was already merged. Nothing was merged here.",
      label: "BLOCKED",
    },
    {
      id: "expired",
      group: "edge",
      title: "Guest Session Expired",
      body: "30-day inactivity limit, shown as a design state. No session expired.",
      label: "EXPIRED",
    },
  ],
} as const;

export const loggedOutPreview = {
  kind: developmentPreviewKind,
  notice:
    "No daily challenge is assigned, and no season is active. Sample greeting copy is not a player record.",
  desktopLead:
    "Today's daily challenge is not assigned. Sign in when you have an account. Season points are not stored for this browser.",
  phoneLead: "Today's daily challenge is not assigned in this browser.",
  guestLine: "Sign in does not create a season or assign a daily challenge.",
} as const;
