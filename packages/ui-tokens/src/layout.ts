export const layout = {
  phoneMin: 360,
  phoneMax: 430,
  phoneReference: 390,
  tabletMin: 768,
  tabletReference: 834,
  tabletMax: 1024,
  desktopMin: 1280,
  desktopReference: 1440,
  desktopMax: 1920,
  phoneMargin: 20,
  tabletGutter: 24,
  touchTarget: 44,
  playerRailWidth: 96,
  playerSidebarWidth: 240,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  "2xl": 24,
  "3xl": 32,
  "4xl": 48,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  "2xl": 28,
  full: 9999,
} as const;

export type NavigationPattern = "bottom" | "rail" | "sidebar";

export function navigationPattern(width: number): NavigationPattern {
  if (width < layout.tabletMin) {
    return "bottom";
  }
  if (width < layout.desktopMin) {
    return "rail";
  }
  return "sidebar";
}

export type DataListLayout = "cards" | "table";

export function listLayoutForWidth(width: number): DataListLayout {
  return width < layout.tabletMin ? "cards" : "table";
}
