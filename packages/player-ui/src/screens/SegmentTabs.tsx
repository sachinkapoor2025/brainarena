import { colors, layout, radius, spacing } from "@brainarena/ui-tokens";
import { Pressable, View } from "react-native";
import { focusRing } from "../styles";
import { useFocusState } from "../use-focus-state";
import { TypeText } from "../components/TypeText";

export function SegmentTabs<T extends string>({
  label,
  tabs,
  selected,
  onSelect,
}: {
  label: string;
  tabs: readonly { id: T; label: string }[];
  selected: T;
  onSelect: (id: T) => void;
}) {
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, maxWidth: "100%" }}
    >
      {tabs.map((tab) => (
        <SegmentTab
          key={tab.id}
          label={tab.label}
          selected={tab.id === selected}
          onPress={() => {
            onSelect(tab.id);
          }}
        />
      ))}
    </View>
  );
}

function SegmentTab({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const focus = useFocusState();
  const ring = focusRing(focus.focused);
  return (
    <View
      style={{
        borderRadius: radius.full,
        borderWidth: ring.borderWidth,
        borderColor: ring.borderColor,
      }}
    >
      <Pressable
        role="tab"
        accessibilityLabel={label}
        accessibilityState={{ selected }}
        aria-selected={selected}
        tabIndex={0}
        onPress={onPress}
        onFocus={focus.onFocus}
        onBlur={focus.onBlur}
        style={{
          minHeight: layout.touchTarget,
          minWidth: layout.touchTarget,
          paddingHorizontal: spacing.lg,
          borderRadius: radius.full,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: selected ? colors.primaryContainer : colors.surfaceContainerLowest,
        }}
      >
        <TypeText role="labelMd" color={selected ? colors.primary : colors.onSurface}>
          {label}
        </TypeText>
      </Pressable>
    </View>
  );
}
