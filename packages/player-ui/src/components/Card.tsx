import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import type { CardVariant } from "../styles";
import { cardChrome, focusRing, pressOffset } from "../styles";
import { useFocusState } from "../use-focus-state";
import { usePrefersReducedMotion } from "../use-reduced-motion";

interface CardProps {
  variant: CardVariant;
  children: ReactNode;
  accessibilityLabel?: string;
  onPress?: () => void;
}

export function Card({ variant, children, accessibilityLabel, onPress }: CardProps) {
  const chrome = cardChrome(variant);
  const interactive = variant === "interactive" || variant === "selected";
  const reducedMotion = usePrefersReducedMotion();
  const focus = useFocusState();
  const ring = focusRing(focus.focused);
  const frame = {
    alignSelf: "flex-start" as const,
    maxWidth: "100%" as const,
    width: variant === "action" ? 384 : 320,
    borderRadius: chrome.borderRadius,
    backgroundColor: chrome.backgroundColor,
    borderWidth: chrome.borderWidth,
    borderColor: chrome.borderColor,
    padding: chrome.padding,
    boxShadow: chrome.boxShadow,
  };
  if (!interactive || onPress === undefined) {
    return <View style={frame}>{children}</View>;
  }
  return (
    <View
      style={{
        alignSelf: "flex-start",
        maxWidth: "100%",
        borderRadius: chrome.borderRadius,
        borderWidth: ring.borderWidth,
        borderColor: ring.borderColor,
      }}
    >
      <Pressable
        role="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ selected: variant === "selected" }}
        tabIndex={0}
        onPress={onPress}
        onFocus={focus.onFocus}
        onBlur={focus.onBlur}
        style={({ pressed }) => ({
          ...frame,
          width: 320,
          transform: [{ translateY: pressOffset(pressed, false, reducedMotion) }],
        })}
      >
        {children}
      </Pressable>
    </View>
  );
}
