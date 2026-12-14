export const colors = {
  primary: "#5A32E6",
  onPrimary: "#FFFFFF",
  primaryContainer: "#EAE3FF",
  onPrimaryContainer: "#211B38",
  secondary: "#FF7043",
  onSecondary: "#211B38",
  secondaryContainer: "#FFE4DA",
  onSecondaryContainer: "#211B38",
  tertiary: "#00C9D8",
  onTertiary: "#211B38",
  tertiaryContainer: "#E6FAFB",
  onTertiaryContainer: "#211B38",
  surface: "#FFF8F0",
  onSurface: "#211B38",
  surfaceContainerLowest: "#FFFFFF",
  surfaceContainerLow: "#F6EFE6",
  surfaceContainer: "#EFE6DA",
  surfaceContainerHigh: "#E6DCCD",
  onSurfaceVariant: "#4A435E",
  outline: "#DCD1C0",
  outlineVariant: "#EFE6DA",
  electricViolet: "#7047FF",
  onElectricViolet: "#FFFFFF",
  deepInk: "#211B38",
  onDeepInk: "#FFFFFF",
  deepInkMuted: "#DCD6EE",
  lime: "#C6F36B",
  onLime: "#211B38",
  funnyYellow: "#FFD23F",
  ideaPink: "#FF5FA2",
  puzzleBlue: "#2F6BFF",
  success: "#0F6B4F",
  onSuccess: "#FFFFFF",
  error: "#B3400F",
  onError: "#FFFFFF",
} as const;

export type ColorToken = keyof typeof colors;

export const semanticColors = {
  canvas: colors.surface,
  ink: colors.onSurface,
  brand: colors.electricViolet,
  brandLabel: colors.onElectricViolet,
  action: colors.secondary,
  actionLabel: colors.onSecondary,
  hint: colors.tertiary,
  hintLabel: colors.onTertiary,
  points: colors.lime,
  pointsLabel: colors.onLime,
  success: colors.success,
  successLabel: colors.onSuccess,
  danger: colors.error,
  dangerLabel: colors.onError,
} as const;

export const lightText = "#FFFFFF" as const;

export const brightSurfaces = {
  lime: colors.lime,
  cyan: colors.tertiary,
  orange: colors.secondary,
} as const;

export const foregroundOnBright = {
  lime: colors.onLime,
  cyan: colors.onTertiary,
  orange: colors.onSecondary,
} as const;
