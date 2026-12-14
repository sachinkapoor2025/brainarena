import {
  colors,
  elevation,
  fontFamily,
  layout,
  motionDuration,
  radius,
  spacing,
  stroke,
} from "@brainarena/ui-tokens";

export type ButtonVariant = "primary" | "secondary" | "tertiary" | "danger" | "icon" | "withIcon";

export interface ButtonChrome {
  backgroundColor: string;
  color: string;
  borderColor: string;
  borderWidth: number;
  borderBottomWidth: number;
  borderBottomColor: string;
  opacity: number;
  minHeight: number;
  minWidth: number;
  paddingHorizontal: number;
  paddingVertical: number;
  borderRadius: number;
}

export function buttonChrome(
  variant: ButtonVariant,
  options: { disabled?: boolean; pressed?: boolean; reducedMotion?: boolean } = {},
): ButtonChrome {
  const disabled = options.disabled === true;
  const pressed = options.pressed === true;
  const reducedMotion = options.reducedMotion === true;
  const shared = {
    borderRadius: radius.full,
    minHeight: layout.touchTarget,
    minWidth: variant === "icon" ? layout.touchTarget : 0,
    opacity: disabled ? 0.6 : 1,
  };
  if (disabled) {
    return {
      ...shared,
      backgroundColor: colors.surfaceContainer,
      color: colors.onSurfaceVariant,
      borderColor: "transparent",
      borderWidth: 0,
      borderBottomWidth: 0,
      borderBottomColor: "transparent",
      paddingHorizontal: variant === "icon" ? 0 : spacing["2xl"],
      paddingVertical: variant === "icon" ? 0 : spacing.md,
    };
  }
  const gameKey = variant === "primary";
  const depth = gameKey ? (pressed && !reducedMotion ? 2 : elevation.gameKey.offsetY) : 0;
  const paddingHorizontal =
    variant === "icon" ? 0 : variant === "primary" ? spacing["2xl"] : spacing.xl;
  return {
    ...shared,
    backgroundColor:
      variant === "primary"
        ? colors.secondary
        : variant === "secondary"
          ? colors.primary
          : variant === "danger"
            ? colors.error
            : variant === "withIcon"
              ? colors.tertiaryContainer
              : colors.surfaceContainerLowest,
    color:
      variant === "primary"
        ? colors.onSecondary
        : variant === "secondary"
          ? colors.onPrimary
          : variant === "danger"
            ? colors.onError
            : variant === "withIcon"
              ? colors.onTertiaryContainer
              : colors.onSurface,
    borderColor:
      variant === "tertiary"
        ? colors.outline
        : variant === "withIcon"
          ? colors.tertiary
          : variant === "icon"
            ? colors.outline
            : "transparent",
    borderWidth:
      variant === "tertiary" || variant === "withIcon" || variant === "icon" ? stroke.hairline : 0,
    borderBottomWidth: depth,
    borderBottomColor: gameKey ? elevation.gameKey.color : "transparent",
    paddingHorizontal,
    paddingVertical: variant === "icon" ? 0 : spacing.md,
  };
}

export function focusRing(focused: boolean): { borderColor: string; borderWidth: number } {
  return {
    borderColor: focused ? colors.tertiary : "transparent",
    borderWidth: stroke.strong,
  };
}

export function pressOffset(pressed: boolean, disabled: boolean, reducedMotion: boolean): number {
  if (!pressed || disabled || reducedMotion) {
    return 0;
  }
  return 2;
}

export function canActivate(disabled: boolean): boolean {
  return !disabled;
}

export function activationMotion(reducedMotion: boolean): number {
  return motionDuration(120, reducedMotion);
}

export type BadgeVariant = "numeric" | "status" | "success" | "hint" | "dot";

export function badgeChrome(variant: BadgeVariant): {
  backgroundColor: string;
  color: string;
  dot: boolean;
} {
  if (variant === "dot") {
    return { backgroundColor: colors.secondary, color: colors.onSecondary, dot: true };
  }
  if (variant === "numeric") {
    return { backgroundColor: colors.lime, color: colors.onLime, dot: false };
  }
  if (variant === "success") {
    return { backgroundColor: colors.success, color: colors.onSuccess, dot: false };
  }
  if (variant === "hint") {
    return { backgroundColor: colors.tertiary, color: colors.onTertiary, dot: false };
  }
  return {
    backgroundColor: colors.primaryContainer,
    color: colors.onPrimaryContainer,
    dot: false,
  };
}

export function fieldChrome(
  invalid: boolean,
  technical: boolean,
): {
  borderColor: string;
  borderWidth: number;
  backgroundColor: string;
  messageColor: string;
  fontFamily: string;
} {
  return {
    borderColor: invalid ? colors.error : colors.outline,
    borderWidth: invalid ? stroke.strong : stroke.hairline,
    backgroundColor: invalid ? colors.secondaryContainer : colors.surfaceContainerLowest,
    messageColor: invalid ? colors.error : colors.onSurfaceVariant,
    fontFamily: technical ? fontFamily.mono : fontFamily.body,
  };
}

export function validationMessage(matches: boolean, message: string): string | undefined {
  return matches ? undefined : message;
}

export function toggleChrome(checked: boolean): {
  trackColor: string;
  knobColor: string;
  knobTravel: number;
  trackWidth: number;
  trackHeight: number;
  knobSize: number;
} {
  return {
    trackColor: checked ? colors.electricViolet : colors.surfaceContainerHigh,
    knobColor: colors.surfaceContainerLowest,
    knobTravel: checked ? 20 : 0,
    trackWidth: 48,
    trackHeight: 28,
    knobSize: 20,
  };
}

export type DialogTone = "confirm" | "destructive";

export function dialogChrome(tone: DialogTone): {
  borderColor: string;
  borderWidth: number;
  eyebrowColor: string;
  titleColor: string;
  confirmBackground: string;
  confirmColor: string;
} {
  if (tone === "destructive") {
    return {
      borderColor: colors.error,
      borderWidth: stroke.strong,
      eyebrowColor: colors.error,
      titleColor: colors.error,
      confirmBackground: colors.error,
      confirmColor: colors.onError,
    };
  }
  return {
    borderColor: colors.outlineVariant,
    borderWidth: stroke.hairline,
    eyebrowColor: colors.primary,
    titleColor: colors.onSurface,
    confirmBackground: colors.primary,
    confirmColor: colors.onPrimary,
  };
}

export type StatusTone = "healthy" | "active" | "pending" | "failed" | "closed";

export function statusChrome(tone: StatusTone): { backgroundColor: string; color: string } {
  if (tone === "healthy") {
    return { backgroundColor: colors.success, color: colors.onSuccess };
  }
  if (tone === "active") {
    return { backgroundColor: colors.primaryContainer, color: colors.onPrimaryContainer };
  }
  if (tone === "pending") {
    return { backgroundColor: colors.secondaryContainer, color: colors.onSecondaryContainer };
  }
  if (tone === "failed") {
    return { backgroundColor: colors.error, color: colors.onError };
  }
  return { backgroundColor: colors.surfaceContainer, color: colors.onSurfaceVariant };
}

export type CardVariant = "elevated" | "action" | "interactive" | "selected";

export function cardChrome(variant: CardVariant): {
  backgroundColor: string;
  color: string;
  mutedColor: string;
  borderColor: string;
  borderWidth: number;
  borderRadius: number;
  padding: number;
  boxShadow: string;
} {
  if (variant === "action") {
    return {
      backgroundColor: colors.deepInk,
      color: colors.onDeepInk,
      mutedColor: colors.deepInkMuted,
      borderColor: "transparent",
      borderWidth: 0,
      borderRadius: radius["2xl"],
      padding: spacing["2xl"],
      boxShadow: elevation.stage.boxShadow,
    };
  }
  if (variant === "selected") {
    return {
      backgroundColor: colors.primaryContainer,
      color: colors.onPrimaryContainer,
      mutedColor: colors.primary,
      borderColor: colors.electricViolet,
      borderWidth: stroke.strong,
      borderRadius: radius.xl,
      padding: spacing.lg,
      boxShadow: elevation.card.boxShadow,
    };
  }
  return {
    backgroundColor: colors.surfaceContainerLowest,
    color: colors.onSurface,
    mutedColor: variant === "interactive" ? colors.primary : colors.onSurfaceVariant,
    borderColor: colors.outlineVariant,
    borderWidth: stroke.hairline,
    borderRadius: radius.xl,
    padding: variant === "elevated" ? spacing.xl : spacing.lg,
    boxShadow: elevation.card.boxShadow,
  };
}

export type FeedbackKind = "empty" | "loading" | "success" | "error";

export function feedbackChrome(kind: FeedbackKind): {
  backgroundColor: string;
  borderColor: string;
  borderWidth: number;
  eyebrowColor: string;
  titleColor: string;
} {
  if (kind === "empty") {
    return {
      backgroundColor: colors.surfaceContainerLow,
      borderColor: colors.outline,
      borderWidth: stroke.hairline,
      eyebrowColor: colors.onSurfaceVariant,
      titleColor: colors.onSurface,
    };
  }
  if (kind === "loading") {
    return {
      backgroundColor: colors.surfaceContainerLowest,
      borderColor: colors.outline,
      borderWidth: stroke.hairline,
      eyebrowColor: colors.primary,
      titleColor: colors.onSurface,
    };
  }
  if (kind === "success") {
    return {
      backgroundColor: colors.surfaceContainerLowest,
      borderColor: colors.success,
      borderWidth: stroke.strong,
      eyebrowColor: colors.success,
      titleColor: colors.success,
    };
  }
  return {
    backgroundColor: colors.secondaryContainer,
    borderColor: colors.error,
    borderWidth: stroke.hairline,
    eyebrowColor: colors.error,
    titleColor: colors.error,
  };
}

export function navItemColor(selected: boolean): string {
  return selected ? colors.primary : colors.onSurfaceVariant;
}

export const playerDestinations = [
  { id: "home", label: "Home" },
  { id: "explore", label: "Explore" },
  { id: "ranks", label: "Ranks" },
  { id: "profile", label: "Profile" },
] as const;

export type PlayerDestinationId = (typeof playerDestinations)[number]["id"];

export const quirkPoses = ["thinking", "encouraging", "welcome"] as const;

export type QuirkPose = (typeof quirkPoses)[number];

export const quirkUnavailablePoses = ["celebrating", "cheering"] as const;

export const unavailableGlyphFont = {
  family: "Material Symbols Outlined",
  reason:
    "The sticker sheets request this icon font. React Native does not render its ligatures, so it is not bundled. Controls use the designed text labels and accessibility names.",
} as const;
