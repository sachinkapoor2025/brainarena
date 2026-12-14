import { colors, layout, radius, spacing, stroke } from "@brainarena/ui-tokens";
import { Pressable, View } from "react-native";
import type { PlayerDestinationId } from "../styles";
import { focusRing, navItemColor, playerDestinations } from "../styles";
import { useFocusState } from "../use-focus-state";
import { TypeText } from "./TypeText";

export interface PlayerNavigationProps {
  selectedId: PlayerDestinationId;
  onSelect: (id: PlayerDestinationId) => void;
}

export function PlayerBottomNav({ selectedId, onSelect }: PlayerNavigationProps) {
  return (
    <View
      role="navigation"
      accessibilityLabel="Player bottom navigation"
      style={{
        alignSelf: "flex-start",
        width: "100%",
        maxWidth: layout.phoneReference,
        minHeight: layout.touchTarget,
        borderRadius: radius["2xl"],
        backgroundColor: colors.surfaceContainerLowest,
        borderWidth: stroke.hairline,
        borderColor: colors.outline,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        flexDirection: "row",
      }}
    >
      {playerDestinations.map((item) => (
        <DestinationControl
          key={item.id}
          label={item.label}
          selected={item.id === selectedId}
          onPress={() => {
            onSelect(item.id);
          }}
          grow
        />
      ))}
    </View>
  );
}

export function PlayerNavRail({ selectedId, onSelect }: PlayerNavigationProps) {
  return (
    <View
      role="navigation"
      accessibilityLabel="Player navigation rail"
      style={{
        width: layout.playerRailWidth,
        borderRadius: radius.xl,
        backgroundColor: colors.surfaceContainerLowest,
        borderWidth: stroke.hairline,
        borderColor: colors.outline,
        paddingVertical: spacing.sm,
        gap: spacing.xs,
      }}
    >
      {playerDestinations.map((item) => (
        <DestinationControl
          key={item.id}
          label={item.label}
          selected={item.id === selectedId}
          onPress={() => {
            onSelect(item.id);
          }}
        />
      ))}
    </View>
  );
}

export function PlayerSidebar({ selectedId, onSelect }: PlayerNavigationProps) {
  return (
    <View
      role="navigation"
      accessibilityLabel="Player navigation sidebar"
      style={{
        width: layout.playerSidebarWidth,
        maxWidth: "100%",
        borderRadius: radius.xl,
        backgroundColor: colors.surfaceContainerLowest,
        borderWidth: stroke.hairline,
        borderColor: colors.outline,
        padding: spacing.lg,
        gap: spacing.xs,
      }}
    >
      {playerDestinations.map((item) => (
        <DestinationControl
          key={item.id}
          label={item.label}
          selected={item.id === selectedId}
          onPress={() => {
            onSelect(item.id);
          }}
          wide
        />
      ))}
    </View>
  );
}

function DestinationControl({
  label,
  selected,
  onPress,
  grow = false,
  wide = false,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  grow?: boolean;
  wide?: boolean;
}) {
  const focus = useFocusState();
  const ring = focusRing(focus.focused);
  return (
    <Pressable
      role="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      tabIndex={0}
      onPress={onPress}
      onFocus={focus.onFocus}
      onBlur={focus.onBlur}
      style={{
        flexGrow: grow ? 1 : 0,
        flexBasis: grow ? 0 : undefined,
        minHeight: layout.touchTarget,
        minWidth: layout.touchTarget,
        borderRadius: radius.md,
        borderWidth: ring.borderWidth,
        borderColor: ring.borderColor,
        backgroundColor: wide && selected ? colors.primaryContainer : "transparent",
        alignItems: wide ? "flex-start" : "center",
        justifyContent: "center",
        paddingHorizontal: wide ? spacing.md : spacing.xs,
        paddingVertical: spacing.sm,
      }}
    >
      <TypeText role="labelSm" color={wide && selected ? colors.primary : navItemColor(selected)}>
        {label}
      </TypeText>
    </Pressable>
  );
}
