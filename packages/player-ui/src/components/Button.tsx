import { spacing } from "@brainarena/ui-tokens";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";
import type { ButtonVariant } from "../styles";
import { buttonChrome, canActivate, focusRing, pressOffset } from "../styles";
import { useFocusState } from "../use-focus-state";
import { usePrefersReducedMotion } from "../use-reduced-motion";
import { TypeText } from "./TypeText";

interface ButtonBase {
  children: ReactNode;
  onPress: () => void;
  disabled?: boolean;
  fill?: boolean;
}

type ButtonProps = ButtonBase &
  (
    | { variant: "icon"; accessibilityLabel: string }
    | { variant: Exclude<ButtonVariant, "icon">; accessibilityLabel?: string }
  );

export function Button({
  variant,
  children,
  onPress,
  disabled = false,
  fill = false,
  accessibilityLabel,
}: ButtonProps) {
  const reducedMotion = usePrefersReducedMotion();
  const focus = useFocusState();
  const ring = focusRing(focus.focused && !disabled);
  const label = accessibilityLabel ?? (typeof children === "string" ? children : undefined);
  const chrome = buttonChrome(variant, { disabled });
  return (
    <View
      style={{
        alignSelf: fill ? "stretch" : "flex-start",
        flexGrow: fill ? 1 : 0,
        flexShrink: fill ? 1 : 0,
        minWidth: fill ? 0 : undefined,
        borderRadius: 9999,
        borderWidth: ring.borderWidth,
        borderColor: ring.borderColor,
      }}
    >
      <Pressable
        role="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onPress={() => {
          if (canActivate(disabled)) {
            onPress();
          }
        }}
        onFocus={focus.onFocus}
        onBlur={focus.onBlur}
        style={({ pressed }) => {
          const chrome = buttonChrome(variant, { disabled, pressed, reducedMotion });
          return {
            minHeight: chrome.minHeight,
            minWidth: chrome.minWidth,
            paddingHorizontal: chrome.paddingHorizontal,
            paddingVertical: chrome.paddingVertical,
            borderRadius: chrome.borderRadius,
            backgroundColor: chrome.backgroundColor,
            borderWidth: chrome.borderWidth,
            borderColor: chrome.borderColor,
            borderBottomWidth: chrome.borderBottomWidth,
            borderBottomColor: chrome.borderBottomColor,
            opacity: chrome.opacity,
            alignItems: "center",
            justifyContent: "center",
            flexDirection: "row",
            gap: spacing.sm,
            transform: [{ translateY: pressOffset(pressed, disabled, reducedMotion) }],
          };
        }}
      >
        <TypeText
          role={variant === "icon" ? "titleLg" : "labelLg"}
          accessible={false}
          color={chrome.color}
        >
          {children}
        </TypeText>
      </Pressable>
    </View>
  );
}
