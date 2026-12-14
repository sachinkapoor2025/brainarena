import { colors, elevation, layout, radius, spacing } from "@brainarena/ui-tokens";
import { Pressable, View } from "react-native";
import { focusRing, toggleChrome } from "../styles";
import { useFocusState } from "../use-focus-state";
import { TypeText } from "./TypeText";

interface ToggleBase {
  value: boolean;
  onValueChange: (value: boolean) => void;
  accessibilityLabel: string;
}

type ToggleProps = ToggleBase &
  (
    | { variant: "standard" }
    | { variant: "label"; label: string }
    | { variant: "description"; label: string; description: string }
  );

export function Toggle(props: ToggleProps) {
  const chrome = toggleChrome(props.value);
  const focus = useFocusState();
  const ring = focusRing(focus.focused);
  const control = (
    <Pressable
      role="switch"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ checked: props.value }}
      accessibilityHint={props.variant === "description" ? props.description : undefined}
      tabIndex={0}
      hitSlop={props.variant === "standard" ? { top: 8, bottom: 8 } : undefined}
      onPress={() => {
        props.onValueChange(!props.value);
      }}
      onFocus={focus.onFocus}
      onBlur={focus.onBlur}
      style={{
        width: chrome.trackWidth,
        height: chrome.trackHeight,
        borderRadius: radius.full,
        backgroundColor: chrome.trackColor,
        borderWidth: ring.borderWidth,
        borderColor: ring.borderColor,
        padding: spacing.xs,
        justifyContent: "center",
      }}
    >
      <View
        style={{
          width: chrome.knobSize,
          height: chrome.knobSize,
          borderRadius: radius.full,
          backgroundColor: chrome.knobColor,
          transform: [{ translateX: chrome.knobTravel }],
          boxShadow: elevation.card.boxShadow,
        }}
      />
    </Pressable>
  );
  if (props.variant === "standard") {
    return control;
  }
  return (
    <View
      style={{
        alignSelf: "stretch",
        maxWidth: "100%",
        minHeight: layout.touchTarget,
        borderRadius: radius.xl,
        backgroundColor: colors.surfaceContainerLowest,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        padding: spacing.lg,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: spacing.lg,
      }}
    >
      <View style={{ flex: 1, gap: spacing.xs }}>
        <TypeText role="titleMd">{props.label}</TypeText>
        {props.variant === "description" ? (
          <TypeText role="bodySm" color={colors.onSurfaceVariant}>
            {props.description}
          </TypeText>
        ) : null}
      </View>
      {control}
    </View>
  );
}
