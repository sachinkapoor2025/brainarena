export const zoneCatalogue = [
  {
    slug: "mystery",
    title: "Mystery Zone",
    phoneEyebrow: "No published challenges",
    phoneSummary: "No challenges are published in this zone.",
    tabletEyebrow: "No published challenges",
    tabletSummary: "No challenges are published in this zone.",
    desktopEyebrow: "Mystery Zone",
    desktopTitle: "Mystery Zone",
    desktopSummary: "No challenges are published in this zone.",
    homePhone: "No published challenges",
    homeTablet: "No published challenges",
    homeDesktop: "No published challenges",
    onHomePhone: true,
    onHomeTablet: true,
    onHomeDesktop: true,
  },
  {
    slug: "funny",
    title: "Funny Zone",
    phoneEyebrow: "No published challenges",
    phoneSummary: "No challenges are published in this zone.",
    tabletEyebrow: "No published challenges",
    tabletSummary: "No challenges are published in this zone.",
    desktopEyebrow: "Funny Zone",
    desktopTitle: "Funny Zone",
    desktopSummary: "No challenges are published in this zone.",
    homePhone: "No published challenges",
    homeTablet: "No published challenges",
    homeDesktop: "No published challenges",
    onHomePhone: true,
    onHomeTablet: true,
    onHomeDesktop: true,
  },
  {
    slug: "idea-lab",
    title: "Idea Lab",
    phoneEyebrow: "No published challenges",
    phoneSummary: "No challenges are published in this zone.",
    tabletEyebrow: "No published challenges",
    tabletSummary: "No challenges are published in this zone.",
    desktopEyebrow: "Idea Lab",
    desktopTitle: "Idea Lab",
    desktopSummary: "No challenges are published in this zone.",
    homePhone: "No published challenges",
    homeTablet: "No published challenges",
    homeDesktop: "No published challenges",
    onHomePhone: true,
    onHomeTablet: true,
    onHomeDesktop: true,
  },
  {
    slug: "puzzle",
    title: "Puzzle Zone",
    phoneEyebrow: "No published challenges",
    phoneSummary: "No challenges are published in this zone.",
    tabletEyebrow: "No published challenges",
    tabletSummary: "No challenges are published in this zone.",
    desktopEyebrow: "Puzzle Zone",
    desktopTitle: "Puzzle Zone",
    desktopSummary: "No challenges are published in this zone.",
    homePhone: "No published challenges",
    homeTablet: "No published challenges",
    homeDesktop: null,
    onHomePhone: true,
    onHomeTablet: true,
    onHomeDesktop: false,
  },
  {
    slug: "what-if",
    title: "What If? Zone",
    phoneEyebrow: "No published challenges",
    phoneSummary: "No challenges are published in this zone.",
    tabletEyebrow: "No published challenges",
    tabletSummary: "No challenges are published in this zone.",
    desktopEyebrow: "What If? Zone",
    desktopTitle: "What If? Zone",
    desktopSummary: "No challenges are published in this zone.",
    homePhone: null,
    homeTablet: null,
    homeDesktop: null,
    onHomePhone: false,
    onHomeTablet: false,
    onHomeDesktop: false,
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
