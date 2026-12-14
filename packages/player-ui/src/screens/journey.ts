export const playerJourney = {
  guestEntry: "/enter",
  signIn: "/enter?panel=sign-in",
  registration: "/enter?panel=register",
  verification: "/enter?panel=verify",
  forgotPassword: "/enter?panel=forgot",
  entryErrors: "/enter?panel=errors",
  guestHome: "/home?preview=guest",
  home: "/home",
  transfer: "/guest/transfer",
  zones: "/zones",
  leaderboards: "/leaderboards",
  countryLeaderboard: "/leaderboards/country",
  achievements: "/achievements",
  profile: "/profile",
  privacy: "/settings/privacy",
  ai: "/settings/ai",
  notifications: "/notifications",
  security: "/security",
  reports: "/reports",
  deletion: "/account/deletion",
  dailyCase: "/challenges/the-missing-mango-cake",
  scoring: "/?section=scoring",
} as const;

export function zonePath(slug: string): string {
  return `/zones/${slug}`;
}

const implementedPlayerScreens = new Set([
  "welcome",
  "web-home",
  "enter",
  "transfer",
  "home",
  "zones",
  "zone",
  "challenge",
  "leaderboards",
  "country-leaderboard",
  "achievements",
  "profile",
  "privacy",
  "ai",
  "notifications",
  "security",
  "reports",
  "deletion",
]);

export function isImplementedPlayerScreen(routeId: string): boolean {
  return implementedPlayerScreens.has(routeId);
}

export const enterPanels = ["guest", "sign-in", "register", "verify", "forgot", "errors"] as const;

export type EnterPanel = (typeof enterPanels)[number];

export function resolveEnterPanel(panel: string | null): EnterPanel {
  if (
    panel === "sign-in" ||
    panel === "register" ||
    panel === "verify" ||
    panel === "forgot" ||
    panel === "errors"
  ) {
    return panel;
  }
  return "guest";
}

export function phoneEntryTab(
  panel: EnterPanel,
): "entry" | "register" | "verify" | "errors" | "forgot" {
  if (panel === "guest" || panel === "sign-in") {
    return "entry";
  }
  return panel;
}
