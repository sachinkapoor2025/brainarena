import { colors, radius, spacing } from "@brainarena/ui-tokens";
import type { NavigationPattern } from "@brainarena/ui-tokens";
import { Pressable, View } from "react-native";
import { Quirk } from "../components/Quirk";
import { TypeText } from "../components/TypeText";
import { focusRing } from "../styles";
import { useFocusState } from "../use-focus-state";
import { zonePath } from "./journey";
import { zoneArrangement } from "./screen-layout";
import type { PlayerAuthClient } from "../auth/player-auth-client";
import { zoneCatalogue } from "./zone-catalogue";
import type { ZoneSlug } from "./zone-catalogue";
import { ZoneMark } from "./ZoneMark";

export function ZoneDiscovery({
  pattern,
  onNavigate,
  auth,
}: {
  pattern: NavigationPattern;
  onNavigate: (path: string) => void;
  auth?: PlayerAuthClient;
}) {
  const arrangement = zoneArrangement(pattern);
  const featured = zoneCatalogue[0];
  const rest = zoneCatalogue.slice(1);
  if (featured === undefined) {
    return null;
  }
  return (
    <View style={{ gap: spacing["2xl"], maxWidth: "100%" }}>
      <View style={{ gap: spacing.sm }}>
        <TypeText role="labelSm" uppercase color={colors.primary}>
          {arrangement === "tablet" ? "Color Burst Universe · 5 worlds" : "Color Burst Universe"}
        </TypeText>
        <TypeText role="headlineLg" responsive>
          {arrangement === "desktop" ? "Game Zone Discovery" : "Explore Zones"}
        </TypeText>
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          {auth === undefined
            ? "Five zones. No challenges are published. A published challenge is not assigned as the daily case."
            : "Five zones. Open a zone to see its published challenges. A published challenge is not assigned as the daily case."}
        </TypeText>
      </View>
      {arrangement === "desktop" ? null : (
        <Quirk
          pose="thinking"
          placement="inline"
          size={arrangement === "tablet" ? 120 : 96}
          accessibilityLabel="Quirk exploring zones"
        />
      )}
      {arrangement === "phone" ? (
        <View style={{ gap: spacing.md }}>
          {zoneCatalogue.map((zone) => (
            <ZoneRow
              key={zone.slug}
              slug={zone.slug}
              eyebrow={zone.phoneEyebrow}
              title={zone.title}
              summary={zone.phoneSummary}
              featured={false}
              onPress={() => {
                onNavigate(zonePath(zone.slug));
              }}
            />
          ))}
        </View>
      ) : (
        <View style={{ gap: spacing.lg }}>
          <ZoneRow
            slug={featured.slug}
            eyebrow={arrangement === "tablet" ? featured.tabletEyebrow : featured.desktopEyebrow}
            title={arrangement === "desktop" ? featured.desktopTitle : featured.title}
            summary={arrangement === "tablet" ? featured.tabletSummary : featured.desktopSummary}
            featured
            onPress={() => {
              onNavigate(zonePath(featured.slug));
            }}
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.md }}>
            {rest.map((zone) => (
              <View
                key={zone.slug}
                style={{ flexGrow: 1, flexShrink: 1, flexBasis: 220, minWidth: 0 }}
              >
                <ZoneRow
                  slug={zone.slug}
                  eyebrow={arrangement === "tablet" ? zone.tabletEyebrow : zone.desktopEyebrow}
                  title={zone.title}
                  summary={arrangement === "tablet" ? zone.tabletSummary : zone.desktopSummary}
                  featured={false}
                  onPress={() => {
                    onNavigate(zonePath(zone.slug));
                  }}
                />
              </View>
            ))}
          </View>
        </View>
      )}
    </View>
  );
}

function ZoneRow({
  slug,
  eyebrow,
  title,
  summary,
  featured,
  onPress,
}: {
  slug: ZoneSlug;
  eyebrow: string;
  title: string;
  summary: string;
  featured: boolean;
  onPress: () => void;
}) {
  const focus = useFocusState();
  const ring = focusRing(focus.focused);
  return (
    <View
      style={{
        borderRadius: radius.xl,
        borderWidth: ring.borderWidth,
        borderColor: ring.borderColor,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${summary}`}
        tabIndex={0}
        onPress={onPress}
        onFocus={focus.onFocus}
        onBlur={focus.onBlur}
        style={{
          minHeight: 44,
          flexDirection: "row",
          alignItems: "center",
          gap: spacing.md,
          borderRadius: radius.xl,
          backgroundColor: featured ? colors.deepInk : colors.surfaceContainerLowest,
          borderWidth: featured ? 0 : 1,
          borderColor: colors.outlineVariant,
          padding: spacing.lg,
        }}
      >
        <ZoneMark slug={slug} size={featured ? 72 : 56} />
        <View style={{ flex: 1, minWidth: 0, gap: spacing.xs }}>
          <TypeText role="labelSm" uppercase color={featured ? colors.lime : colors.primary}>
            {eyebrow}
          </TypeText>
          <TypeText role="titleLg" color={featured ? colors.onDeepInk : colors.onSurface}>
            {title}
          </TypeText>
          <TypeText role="bodySm" color={featured ? colors.deepInkMuted : colors.onSurfaceVariant}>
            {summary}
          </TypeText>
        </View>
      </Pressable>
    </View>
  );
}
