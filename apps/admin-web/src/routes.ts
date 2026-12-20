import { layout } from "@brainarena/ui-tokens";

export const adminRoutes = [
  { path: "/login", label: "Login", group: "Account" },
  { path: "/", label: "Overview", group: "Overview" },
  { path: "/content", label: "Content Studio", group: "Content" },
  { path: "/games", label: "Game Management", group: "Content" },
  { path: "/achievements", label: "Achievements", group: "Content" },
  { path: "/players", label: "Players", group: "Players" },
  { path: "/moderation", label: "Moderation", group: "Moderation & Appeals" },
  { path: "/appeals", label: "Appeals", group: "Moderation & Appeals" },
  { path: "/operations", label: "Operations", group: "Operations & DLQ" },
  { path: "/dlq", label: "DLQ", group: "Operations & DLQ" },
  { path: "/audit", label: "Audit", group: "Audit & System" },
  { path: "/platform", label: "Platform", group: "Audit & System" },
] as const;

export type AdminRoute = (typeof adminRoutes)[number];

export type ShellMode = "drawer" | "topbar" | "sidebar";

export function shellMode(width: number): ShellMode {
  if (width >= layout.desktopMin) {
    return "sidebar";
  }
  if (width >= layout.tabletMin) {
    return "topbar";
  }
  return "drawer";
}

export function navigationGroups(): readonly {
  readonly group: string;
  readonly routes: readonly AdminRoute[];
}[] {
  return groupRoutes(adminRoutes);
}

export function navigationGroupsForSession(signedIn: boolean): readonly {
  readonly group: string;
  readonly routes: readonly AdminRoute[];
}[] {
  if (!signedIn) {
    return groupRoutes(adminRoutes.filter((route) => route.path === "/login"));
  }
  return groupRoutes(adminRoutes.filter((route) => route.path !== "/login"));
}

function groupRoutes(routes: readonly AdminRoute[]): readonly {
  readonly group: string;
  readonly routes: readonly AdminRoute[];
}[] {
  const groups: { group: string; routes: AdminRoute[] }[] = [];
  for (const route of routes) {
    const existing = groups.find((group) => group.group === route.group);
    if (existing === undefined) {
      groups.push({ group: route.group, routes: [route] });
    } else {
      existing.routes.push(route);
    }
  }
  return groups;
}
