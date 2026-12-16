export const zoneCatalogue = [
  {
    slug: "mystery",
    title: "Mystery Zone",
    phoneEyebrow: "Mystery",
    phoneSummary: "Spot the contradiction and name who is lying.",
    tabletEyebrow: "Mystery",
    tabletSummary: "Spot the contradiction and name who is lying.",
    desktopEyebrow: "Mystery Zone",
    desktopTitle: "Mystery Zone",
    desktopSummary: "Spot the contradiction and name who is lying.",
    homePhone: "Follow the contradiction",
    homeTablet: "Follow the contradiction",
    homeDesktop: "Follow the contradiction",
    onHomePhone: true,
    onHomeTablet: true,
    onHomeDesktop: true,
  },
  {
    slug: "funny",
    title: "Funny Zone",
    phoneEyebrow: "Funny",
    phoneSummary: "Wordplay, puns, and jokes that take a sideways turn.",
    tabletEyebrow: "Funny",
    tabletSummary: "Wordplay, puns, and jokes that take a sideways turn.",
    desktopEyebrow: "Funny Zone",
    desktopTitle: "Funny Zone",
    desktopSummary: "Wordplay, puns, and jokes that take a sideways turn.",
    homePhone: "Jokes with a twist",
    homeTablet: "Jokes with a twist",
    homeDesktop: "Jokes with a twist",
    onHomePhone: true,
    onHomeTablet: true,
    onHomeDesktop: true,
  },
  {
    slug: "idea-lab",
    title: "Idea Lab",
    phoneEyebrow: "Idea Lab",
    phoneSummary: "Shape an idea, then see whether it holds.",
    tabletEyebrow: "Idea Lab",
    tabletSummary: "Shape an idea, then see whether it holds.",
    desktopEyebrow: "Idea Lab",
    desktopTitle: "Idea Lab",
    desktopSummary: "Shape an idea, then see whether it holds.",
    homePhone: "Test an idea",
    homeTablet: "Test an idea",
    homeDesktop: "Test an idea",
    onHomePhone: true,
    onHomeTablet: true,
    onHomeDesktop: true,
  },
  {
    slug: "puzzle",
    title: "Puzzle Zone",
    phoneEyebrow: "Puzzle",
    phoneSummary: "Patterns, locks, and logic that open one step at a time.",
    tabletEyebrow: "Puzzle",
    tabletSummary: "Patterns, locks, and logic that open one step at a time.",
    desktopEyebrow: "Puzzle Zone",
    desktopTitle: "Puzzle Zone",
    desktopSummary: "Patterns, locks, and logic that open one step at a time.",
    homePhone: "Locks and patterns",
    homeTablet: "Locks and patterns",
    homeDesktop: "Locks and patterns",
    onHomePhone: true,
    onHomeTablet: true,
    onHomeDesktop: true,
  },
  {
    slug: "what-if",
    title: "What If? Zone",
    phoneEyebrow: "What If?",
    phoneSummary: "Change one rule and follow what happens next.",
    tabletEyebrow: "What If?",
    tabletSummary: "Change one rule and follow what happens next.",
    desktopEyebrow: "What If? Zone",
    desktopTitle: "What If? Zone",
    desktopSummary: "Change one rule and follow what happens next.",
    homePhone: "Change one rule",
    homeTablet: "Change one rule",
    homeDesktop: "Change one rule",
    onHomePhone: true,
    onHomeTablet: true,
    onHomeDesktop: true,
  },
] as const;

export type ZoneSlug = (typeof zoneCatalogue)[number]["slug"];

export function zonesForHome(arrangement: "phone" | "tablet" | "desktop") {
  if (arrangement === "phone") {
    return zoneCatalogue.filter((zone) => zone.onHomePhone);
  }
  if (arrangement === "tablet") {
    return zoneCatalogue.filter((zone) => zone.onHomeTablet);
  }
  return zoneCatalogue.filter((zone) => zone.onHomeDesktop);
}
