import { layout } from "./layout.js";

export const fontFamily = {
  display: "BricolageGrotesque-800",
  displayBold: "BricolageGrotesque-700",
  body: "PlusJakartaSans-500",
  bodyBold: "PlusJakartaSans-700",
  bodyExtraBold: "PlusJakartaSans-800",
  mono: "JetBrainsMono-500",
} as const;

export type FontFamilyToken = (typeof fontFamily)[keyof typeof fontFamily];

export interface TypeStyle {
  fontFamily: FontFamilyToken;
  fontSize: number;
  lineHeight: number;
  fontWeight: 500 | 700 | 800;
  letterSpacing: number;
  textTransform: "none" | "uppercase";
  tabularFigures: boolean;
}

export const typeScale = {
  displayLg: {
    fontFamily: fontFamily.display,
    fontSize: 64,
    lineHeight: 68,
    fontWeight: 800,
    letterSpacing: -1.28,
    textTransform: "none",
    tabularFigures: false,
  },
  displayLgMobile: {
    fontFamily: fontFamily.display,
    fontSize: 32,
    lineHeight: 36,
    fontWeight: 800,
    letterSpacing: -0.64,
    textTransform: "none",
    tabularFigures: false,
  },
  headlineLg: {
    fontFamily: fontFamily.display,
    fontSize: 36,
    lineHeight: 42,
    fontWeight: 800,
    letterSpacing: -0.36,
    textTransform: "none",
    tabularFigures: false,
  },
  headlineLgMobile: {
    fontFamily: fontFamily.display,
    fontSize: 28,
    lineHeight: 32,
    fontWeight: 800,
    letterSpacing: -0.28,
    textTransform: "none",
    tabularFigures: false,
  },
  headlineMd: {
    fontFamily: fontFamily.display,
    fontSize: 24,
    lineHeight: 28,
    fontWeight: 800,
    letterSpacing: -0.24,
    textTransform: "none",
    tabularFigures: false,
  },
  titleLg: {
    fontFamily: fontFamily.display,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: 800,
    letterSpacing: 0,
    textTransform: "none",
    tabularFigures: false,
  },
  titleMd: {
    fontFamily: fontFamily.bodyExtraBold,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: 800,
    letterSpacing: 0,
    textTransform: "none",
    tabularFigures: false,
  },
  bodyLg: {
    fontFamily: fontFamily.body,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: 500,
    letterSpacing: 0,
    textTransform: "none",
    tabularFigures: false,
  },
  bodyMd: {
    fontFamily: fontFamily.body,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: 500,
    letterSpacing: 0,
    textTransform: "none",
    tabularFigures: false,
  },
  bodySm: {
    fontFamily: fontFamily.body,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: 500,
    letterSpacing: 0,
    textTransform: "none",
    tabularFigures: false,
  },
  labelLg: {
    fontFamily: fontFamily.bodyExtraBold,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: 800,
    letterSpacing: 0,
    textTransform: "none",
    tabularFigures: false,
  },
  labelMd: {
    fontFamily: fontFamily.bodyExtraBold,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: 800,
    letterSpacing: 0.72,
    textTransform: "none",
    tabularFigures: false,
  },
  labelSm: {
    fontFamily: fontFamily.bodyBold,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: 700,
    letterSpacing: 0,
    textTransform: "none",
    tabularFigures: false,
  },
  monoSm: {
    fontFamily: fontFamily.mono,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: 500,
    letterSpacing: 0,
    textTransform: "none",
    tabularFigures: true,
  },
} as const satisfies Record<string, TypeStyle>;

export type TypeRole = keyof typeof typeScale;

const mobileRole: Partial<Record<TypeRole, TypeRole>> = {
  displayLg: "displayLgMobile",
  headlineLg: "headlineLgMobile",
};

export function resolveTypeRole(role: TypeRole, width: number, responsive: boolean): TypeRole {
  if (!responsive || width >= layout.tabletMin) {
    return role;
  }
  return mobileRole[role] ?? role;
}
