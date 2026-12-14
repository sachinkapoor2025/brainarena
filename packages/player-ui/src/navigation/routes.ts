import { layout, navigationPattern } from "@brainarena/ui-tokens";
import type { NavigationPattern } from "@brainarena/ui-tokens";
import type { QuirkPose } from "../styles";

export type PlayerPlatform = "native" | "web";

export type PlayerRouteGroup =
  "entry" | "public" | "root" | "drill" | "challenge" | "account" | "unknown";

export interface ResolvedPlayerRoute {
  id: string;
  title: string;
  group: PlayerRouteGroup;
  pattern: string;
  params: Readonly<Record<string, string>>;
  section: string | null;
  panel: string | null;
  preview: string | null;
}

export interface ShellDestination {
  id: string;
  label: string;
  path: string;
}

export interface ShellChrome {
  pattern: NavigationPattern;
  showBottomNav: boolean;
  showRail: boolean;
  showSidebar: boolean;
  showBackHeader: boolean;
  showLoggedOutHeader: boolean;
  showQuirkPanel: boolean;
  quirkPose: QuirkPose | null;
  quirkPlacement: "inline" | "stage" | "panel";
  activeDestination: string | null;
  backTarget: string | null;
  contentInset: number;
  contentMaxWidth: number | null;
}

const zoneSlugs = ["mystery", "funny", "idea-lab", "puzzle", "what-if"] as const;

const zoneTitles: Record<(typeof zoneSlugs)[number], string> = {
  mystery: "Mystery Zone",
  funny: "Funny Zone",
  "idea-lab": "Idea Lab",
  puzzle: "Puzzle Zone",
  "what-if": "What If?",
};

const exactRoutes: readonly Omit<
  ResolvedPlayerRoute,
  "params" | "section" | "panel" | "preview"
>[] = [
  { id: "enter", title: "Guest entry", group: "entry", pattern: "/enter" },
  { id: "transfer", title: "Guest progress transfer", group: "entry", pattern: "/guest/transfer" },
  { id: "home", title: "Home", group: "root", pattern: "/home" },
  { id: "zones", title: "Game zones", group: "root", pattern: "/zones" },
  { id: "leaderboards", title: "Leaderboards", group: "root", pattern: "/leaderboards" },
  {
    id: "country-leaderboard",
    title: "Country leaderboard",
    group: "root",
    pattern: "/leaderboards/country",
  },
  { id: "achievements", title: "Achievements", group: "root", pattern: "/achievements" },
  { id: "profile", title: "Profile", group: "root", pattern: "/profile" },
  { id: "privacy", title: "Privacy", group: "account", pattern: "/settings/privacy" },
  { id: "ai", title: "AI helper", group: "account", pattern: "/settings/ai" },
  { id: "notifications", title: "Notifications", group: "account", pattern: "/notifications" },
  { id: "security", title: "Security", group: "account", pattern: "/security" },
  { id: "deletion", title: "Account deletion", group: "account", pattern: "/account/deletion" },
  { id: "reports", title: "Reports", group: "account", pattern: "/reports" },
];

const phoneRootIds = new Set([
  "home",
  "zones",
  "leaderboards",
  "country-leaderboard",
  "achievements",
  "profile",
]);

const tabletCoreIds = new Set([...phoneRootIds, "zone", "challenge", "privacy", "ai"]);

const appShellIds = new Set([
  ...tabletCoreIds,
  "notifications",
  "security",
  "deletion",
  "reports",
  "not-found",
]);

export const challengePanelWidth = 320;

export interface PlayerQuery {
  section: string | null;
  panel: string | null;
  preview: string | null;
}

const emptyQuery: PlayerQuery = { section: null, panel: null, preview: null };

export function parsePlayerPath(input: string): { pathname: string } & PlayerQuery {
  const url = new URL(input, "https://brainarena.local");
  let pathname = decodeURIComponent(url.pathname);
  if (pathname.length > 1 && pathname.endsWith("/")) {
    pathname = pathname.slice(0, -1);
  }
  return { pathname, ...readQuery(url) };
}

export function resolvePlayerRoute(input: string, platform: PlayerPlatform): ResolvedPlayerRoute {
  let parsed: { pathname: string } & PlayerQuery;
  try {
    parsed = parsePlayerPath(input);
  } catch {
    return unknownRoute(emptyQuery);
  }
  const { pathname, ...query } = parsed;
  if (pathname === "/") {
    if (platform === "web") {
      return {
        id: "web-home",
        title: "BrainArena",
        group: "public",
        pattern: "/",
        params: {},
        ...query,
      };
    }
    return {
      id: "welcome",
      title: "Welcome",
      group: "entry",
      pattern: "/",
      params: {},
      ...query,
    };
  }
  const exact = exactRoutes.find((route) => route.pattern === pathname);
  if (exact !== undefined) {
    return { ...exact, params: {}, ...query };
  }
  const zoneMatch = /^\/zones\/([^/]+)$/.exec(pathname);
  if (zoneMatch !== null) {
    const slug = zoneMatch[1] ?? "";
    if (!isZoneSlug(slug)) {
      return unknownRoute(query);
    }
    return {
      id: "zone",
      title: zoneTitles[slug],
      group: "drill",
      pattern: "/zones/:zone",
      params: { zone: slug },
      ...query,
    };
  }
  const challengeMatch = /^\/challenges\/([^/]+)$/.exec(pathname);
  if (challengeMatch !== null) {
    const id = challengeMatch[1] ?? "";
    if (id.length === 0) {
      return unknownRoute(query);
    }
    return {
      id: "challenge",
      title: "Challenge",
      group: "challenge",
      pattern: "/challenges/:id",
      params: { id },
      ...query,
    };
  }
  return unknownRoute(query);
}

export function shellDestinations(pattern: NavigationPattern): readonly ShellDestination[] {
  if (pattern === "sidebar") {
    return [
      { id: "home", label: "Home", path: "/home" },
      { id: "zones", label: "Game Zones", path: "/zones" },
      { id: "leaderboards", label: "Leaderboards", path: "/leaderboards" },
      { id: "achievements", label: "Achievements", path: "/achievements" },
      { id: "profile", label: "Profile", path: "/profile" },
      { id: "settings", label: "Settings", path: "/settings/privacy" },
    ];
  }
  if (pattern === "rail") {
    return [
      { id: "home", label: "Home", path: "/home" },
      { id: "zones", label: "Zones", path: "/zones" },
      { id: "ranks", label: "Ranks", path: "/leaderboards" },
      { id: "profile", label: "Profile", path: "/profile" },
    ];
  }
  return [
    { id: "home", label: "Home", path: "/home" },
    { id: "explore", label: "Explore", path: "/zones" },
    { id: "ranks", label: "Ranks", path: "/leaderboards" },
    { id: "profile", label: "Profile", path: "/profile" },
  ];
}

export function activeDestination(routeId: string, pattern: NavigationPattern): string | null {
  if (pattern === "sidebar") {
    if (routeId === "home") return "home";
    if (routeId === "zones" || routeId === "zone") return "zones";
    if (routeId === "leaderboards" || routeId === "country-leaderboard") return "leaderboards";
    if (routeId === "achievements") return "achievements";
    if (
      routeId === "profile" ||
      routeId === "notifications" ||
      routeId === "security" ||
      routeId === "deletion" ||
      routeId === "reports"
    ) {
      return "profile";
    }
    if (routeId === "privacy" || routeId === "ai") return "settings";
    return null;
  }
  if (pattern === "rail") {
    if (routeId === "home") return "home";
    if (routeId === "zones" || routeId === "zone") return "zones";
    if (routeId === "leaderboards" || routeId === "country-leaderboard") return "ranks";
    if (
      routeId === "profile" ||
      routeId === "achievements" ||
      routeId === "privacy" ||
      routeId === "ai"
    ) {
      return "profile";
    }
    return null;
  }
  if (routeId === "home") return "home";
  if (routeId === "zones") return "explore";
  if (routeId === "leaderboards" || routeId === "country-leaderboard") return "ranks";
  if (routeId === "profile") return "profile";
  return null;
}

export function backTargetFor(route: ResolvedPlayerRoute, platform: PlayerPlatform): string | null {
  if (route.id === "zone") return "/zones";
  if (route.id === "challenge") return "/zones";
  if (
    route.id === "privacy" ||
    route.id === "ai" ||
    route.id === "notifications" ||
    route.id === "security" ||
    route.id === "deletion" ||
    route.id === "reports"
  ) {
    return "/profile";
  }
  if (route.id === "transfer") return "/enter";
  if (route.id === "enter" || route.id === "not-found") {
    return platform === "web" ? "/" : "/";
  }
  return null;
}

export function shellChrome(
  route: ResolvedPlayerRoute,
  width: number,
  platform: PlayerPlatform,
): ShellChrome {
  const pattern = navigationPattern(width);
  const showLoggedOutHeader = route.id === "web-home";
  const showBottomNav = pattern === "bottom" && phoneRootIds.has(route.id);
  const showRail = pattern === "rail" && tabletCoreIds.has(route.id);
  const showSidebar = pattern === "sidebar" && appShellIds.has(route.id);
  const showBackHeader =
    !showLoggedOutHeader && !showBottomNav && !showRail && !showSidebar && route.id !== "welcome";
  const quirk = quirkFor(route, pattern);
  const accountColumn = pattern === "rail" && !showRail && !showLoggedOutHeader;
  return {
    pattern,
    showBottomNav,
    showRail,
    showSidebar,
    showBackHeader,
    showLoggedOutHeader,
    showQuirkPanel: quirk?.placement === "panel",
    quirkPose: quirk?.pose ?? null,
    quirkPlacement: quirk?.placement ?? "inline",
    activeDestination: activeDestination(route.id, pattern),
    backTarget: showBackHeader ? backTargetFor(route, platform) : null,
    contentInset: pattern === "bottom" ? layout.phoneMargin : layout.tabletGutter,
    contentMaxWidth: accountColumn ? layout.tabletReference : null,
  };
}

export function publicHeaderLinks(): readonly ShellDestination[] {
  return [
    { id: "play", label: "Play Now", path: "/home" },
    { id: "zones", label: "Zones", path: "/zones" },
    { id: "leaderboards", label: "Leaderboards", path: "/leaderboards" },
    { id: "scoring", label: "Scoring Rules", path: "/?section=scoring" },
  ];
}

function quirkFor(
  route: ResolvedPlayerRoute,
  pattern: NavigationPattern,
): { pose: QuirkPose; placement: "inline" | "stage" | "panel" } | null {
  if (route.id === "welcome" || route.id === "enter" || route.id === "web-home") {
    return { pose: "welcome", placement: "stage" };
  }
  if (route.id === "transfer") {
    return { pose: "welcome", placement: "inline" };
  }
  if (route.id === "home") {
    return pattern === "rail" ? { pose: "welcome", placement: "inline" } : null;
  }
  if (route.id === "zones" || route.id === "zone") {
    return pattern === "sidebar" ? null : { pose: "thinking", placement: "inline" };
  }
  if (route.id === "challenge") {
    return { pose: "thinking", placement: pattern === "sidebar" ? "panel" : "inline" };
  }
  if (route.id === "ai") {
    return { pose: "thinking", placement: "inline" };
  }
  return null;
}

function readQuery(url: URL): PlayerQuery {
  return {
    section: presentQuery(url.searchParams.get("section")),
    panel: presentQuery(url.searchParams.get("panel")),
    preview: presentQuery(url.searchParams.get("preview")),
  };
}

function presentQuery(value: string | null): string | null {
  return value === null || value.length === 0 ? null : value;
}

function unknownRoute(query: PlayerQuery): ResolvedPlayerRoute {
  return {
    id: "not-found",
    title: "Page not found",
    group: "unknown",
    pattern: "*",
    params: {},
    ...query,
  };
}

function isZoneSlug(value: string): value is (typeof zoneSlugs)[number] {
  return zoneSlugs.some((slug) => slug === value);
}
