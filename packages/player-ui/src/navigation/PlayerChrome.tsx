import { colors, layout, radius, spacing, stroke } from "@brainarena/ui-tokens";
import { Pressable, View } from "react-native";
import type { ShellDestination } from "./routes";
import { publicHeaderLinks } from "./routes";
import { focusRing, navItemColor } from "../styles";
import { useFocusState } from "../use-focus-state";
import { Button } from "../components/Button";
import { TypeText } from "../components/TypeText";

export function BrandMark({
  compact = false,
  onPress,
}: {
  compact?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      role="link"
      accessibilityLabel="BrainArena"
      tabIndex={0}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        minHeight: layout.touchTarget,
      }}
    >
      <View
        style={{
          width: compact ? 32 : 40,
          height: compact ? 32 : 40,
          borderRadius: radius.md,
          backgroundColor: colors.electricViolet,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <TypeText role="titleMd" color={colors.onElectricViolet} accessible={false}>
          B
        </TypeText>
      </View>
      <TypeText role={compact ? "titleMd" : "titleLg"} accessible={false}>
        {compact ? "BrainArena.play" : "BrainArena"}
      </TypeText>
    </Pressable>
  );
}

export function LoggedOutHeader({
  compact,
  section,
  onNavigate,
}: {
  compact: boolean;
  section: string | null;
  onNavigate: (path: string) => void;
}) {
  return (
    <View
      role="navigation"
      accessibilityLabel="Web navigation"
      style={{
        backgroundColor: colors.surfaceContainerLowest,
        borderBottomWidth: stroke.hairline,
        borderBottomColor: colors.outlineVariant,
        paddingHorizontal: compact ? layout.phoneMargin : spacing["3xl"],
        paddingVertical: spacing.md,
        gap: spacing.md,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: spacing.md,
          maxWidth: "100%",
        }}
      >
        <BrandMark
          compact={compact}
          onPress={() => {
            onNavigate("/");
          }}
        />
        {compact ? (
          <Button
            variant="tertiary"
            accessibilityLabel="Sign In"
            onPress={() => {
              onNavigate("/enter?panel=sign-in");
            }}
          >
            Sign In
          </Button>
        ) : (
          <View
            style={{ flexDirection: "row", alignItems: "center", gap: spacing.md, flexShrink: 1 }}
          >
            <Button
              variant="tertiary"
              onPress={() => {
                onNavigate("/enter?panel=sign-in");
              }}
            >
              Sign In
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                onNavigate("/home");
              }}
            >
              Play Free
            </Button>
          </View>
        )}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.lg }}>
        {publicHeaderLinks().map((item) => (
          <HeaderLink
            key={item.id}
            item={item}
            selected={item.id === "scoring" && section === "scoring"}
            onPress={() => {
              onNavigate(item.path);
            }}
          />
        ))}
      </View>
    </View>
  );
}

export function BackHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <View
      style={{
        minHeight: layout.touchTarget,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        paddingHorizontal: layout.phoneMargin,
        paddingVertical: spacing.sm,
        borderBottomWidth: stroke.hairline,
        borderBottomColor: colors.outlineVariant,
        backgroundColor: colors.surface,
      }}
    >
      <Button variant="icon" accessibilityLabel="Go back" onPress={onBack}>
        ←
      </Button>
      <TypeText role="titleLg">{title}</TypeText>
    </View>
  );
}

export function ShellNav({
  label,
  items,
  selectedId,
  docked,
  onSelect,
  playerName = null,
}: {
  label: string;
  items: readonly ShellDestination[];
  selectedId: string | null;
  docked: "bottom" | "rail" | "sidebar";
  onSelect: (path: string) => void;
  playerName?: string | null;
}) {
  const sidebar = docked === "sidebar";
  const rail = docked === "rail";
  return (
    <View
      role="navigation"
      accessibilityLabel={label}
      style={{
        width: sidebar ? layout.playerSidebarWidth : rail ? layout.playerRailWidth : "100%",
        flexShrink: 0,
        backgroundColor: colors.surfaceContainerLowest,
        borderTopWidth: docked === "bottom" ? stroke.hairline : 0,
        borderRightWidth: docked === "bottom" ? 0 : stroke.hairline,
        borderColor: colors.outlineVariant,
        paddingHorizontal: sidebar ? spacing.lg : docked === "bottom" ? spacing.sm : spacing.xs,
        paddingVertical: spacing.sm,
        gap: spacing.xs,
        flexDirection: docked === "bottom" ? "row" : "column",
        justifyContent: sidebar ? "space-between" : "flex-start",
      }}
    >
      <View
        style={{
          gap: spacing.xs,
          flexDirection: docked === "bottom" ? "row" : "column",
          flexGrow: docked === "bottom" ? 1 : 0,
        }}
      >
        {sidebar ? (
          <BrandMark
            onPress={() => {
              onSelect("/home");
            }}
          />
        ) : null}
        {items.map((item) => (
          <NavItem
            key={item.id}
            item={item}
            selected={item.id === selectedId}
            wide={sidebar}
            grow={docked === "bottom"}
            onPress={() => {
              onSelect(item.path);
            }}
          />
        ))}
      </View>
      {sidebar ? (
        <View
          style={{
            borderRadius: radius.xl,
            backgroundColor: colors.surfaceContainerLow,
            padding: spacing.md,
            gap: spacing.xs,
          }}
        >
          <TypeText role="titleMd">{playerName ?? "Guest"}</TypeText>
          <TypeText role="bodySm" color={colors.onSurfaceVariant}>
            {playerName === null ? "Playing as a guest" : "Signed in"}
          </TypeText>
        </View>
      ) : null}
    </View>
  );
}

function HeaderLink({
  item,
  selected,
  onPress,
}: {
  item: ShellDestination;
  selected: boolean;
  onPress: () => void;
}) {
  const focus = useFocusState();
  const ring = focusRing(focus.focused);
  return (
    <Pressable
      role="link"
      accessibilityState={{ selected }}
      tabIndex={0}
      onPress={onPress}
      onFocus={focus.onFocus}
      onBlur={focus.onBlur}
      style={{
        minHeight: layout.touchTarget,
        justifyContent: "center",
        borderRadius: radius.md,
        borderWidth: ring.borderWidth,
        borderColor: ring.borderColor,
        paddingHorizontal: spacing.sm,
      }}
    >
      <TypeText role="labelMd" color={selected ? colors.primary : colors.onSurfaceVariant}>
        {item.label}
      </TypeText>
    </Pressable>
  );
}

function NavItem({
  item,
  selected,
  wide,
  grow,
  onPress,
}: {
  item: ShellDestination;
  selected: boolean;
  wide: boolean;
  grow: boolean;
  onPress: () => void;
}) {
  const focus = useFocusState();
  const ring = focusRing(focus.focused);
  return (
    <Pressable
      role="tab"
      accessibilityLabel={item.label}
      accessibilityState={{ selected }}
      aria-selected={selected}
      tabIndex={0}
      onPress={onPress}
      onFocus={focus.onFocus}
      onBlur={focus.onBlur}
      style={{
        flexGrow: grow ? 1 : 0,
        flexBasis: grow ? 0 : undefined,
        minHeight: layout.touchTarget,
        minWidth: layout.touchTarget,
        borderRadius: radius.xl,
        borderWidth: ring.borderWidth,
        borderColor: ring.borderColor,
        backgroundColor: selected ? colors.primaryContainer : "transparent",
        alignItems: wide ? "flex-start" : "center",
        justifyContent: "center",
        paddingHorizontal: wide ? spacing.lg : spacing.xs,
        paddingVertical: spacing.sm,
      }}
    >
      <TypeText
        role={wide ? "labelLg" : "labelSm"}
        color={selected ? colors.primary : navItemColor(selected)}
      >
        {item.label}
      </TypeText>
    </Pressable>
  );
}
