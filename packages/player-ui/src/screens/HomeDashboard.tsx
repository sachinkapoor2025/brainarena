import { colors, radius, spacing } from "@brainarena/ui-tokens";
import type { NavigationPattern } from "@brainarena/ui-tokens";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import type { PlayerAuthClient } from "../auth/player-auth-client";
import { Button } from "../components/Button";
import { Quirk } from "../components/Quirk";
import { TypeText } from "../components/TypeText";
import { focusRing } from "../styles";
import { useFocusState } from "../use-focus-state";
import { PlayerProgress } from "./AccountProgressCard";
import { playerJourney, zonePath } from "./journey";
import { loadAuthenticatedDisplayName, playerGreeting } from "./player-greeting";
import { homePreview } from "./preview-content";
import { PreviewNotice } from "./PreviewNotice";
import { homeArrangement } from "./screen-layout";
import { zonesForHome } from "./zone-catalogue";
import { ZoneMark } from "./ZoneMark";

export function HomeDashboard({
  pattern,
  preview,
  onNavigate,
  auth,
}: {
  pattern: NavigationPattern;
  preview: string | null;
  onNavigate: (path: string) => void;
  auth?: PlayerAuthClient;
}) {
  const arrangement = homeArrangement(pattern);
  const [displayName, setDisplayName] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadAuthenticatedDisplayName(auth).then((name) => {
      if (!cancelled) {
        setDisplayName(name);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [auth]);
  const greeting = playerGreeting(displayName);
  const zones = zonesForHome(arrangement);
  return (
    <View style={{ gap: spacing["2xl"], maxWidth: "100%" }}>
      {auth === undefined ? <PreviewNotice message={homePreview.notice} /> : null}
      {preview === "guest" && auth === undefined ? (
        <PreviewNotice message="Development-only guest preview. No server-issued guest session exists." />
      ) : null}
      <View
        style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.lg, alignItems: "center" }}
      >
        <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: spacing.sm }}>
          <TypeText role="labelSm" uppercase color={colors.primary}>
            {arrangement === "phone" ? "Home" : "Think. Play. Explore."}
          </TypeText>
          <TypeText role="headlineLg" responsive>
            {greeting}
          </TypeText>
        </View>
        {arrangement === "tablet" ? (
          <Quirk pose="welcome" placement="inline" size={120} accessibilityLabel="Quirk mascot" />
        ) : null}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.lg }}>
        <View
          style={{
            flexGrow: 1,
            flexShrink: 1,
            flexBasis: 280,
            minWidth: 0,
            gap: spacing.md,
            borderRadius: radius["2xl"],
            backgroundColor: colors.deepInk,
            padding: spacing["2xl"],
          }}
        >
          <TypeText role="labelSm" uppercase color={colors.tertiary}>
            {auth === undefined ? homePreview.dailyEyebrow : "Ready to play"}
          </TypeText>
          <TypeText role="headlineMd" color={colors.onDeepInk}>
            {auth === undefined ? homePreview.dailyTitle : "Open a zone"}
          </TypeText>
          <TypeText role="bodyMd" color={colors.deepInkMuted}>
            {auth === undefined
              ? homePreview.dailyBody
              : "Pick a zone and start a game. Your points stay with this visit."}
          </TypeText>
        </View>
        <View
          style={{
            flexGrow: 1,
            flexShrink: 1,
            flexBasis: 240,
            minWidth: 0,
            gap: spacing.md,
            borderRadius: radius["2xl"],
            backgroundColor: colors.surfaceContainerLowest,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            padding: spacing["2xl"],
          }}
        >
          <TypeText role="labelSm" uppercase color={colors.primary}>
            {homePreview.seasonTitle}
          </TypeText>
          {auth === undefined ? (
            <TypeText role="titleLg">
              {homePreview.seasonActive ? "Active" : "Not configured"}
            </TypeText>
          ) : null}
          {auth === undefined ? (
            <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
              {homePreview.seasonBody}
            </TypeText>
          ) : (
            <PlayerProgress auth={auth} />
          )}
        </View>
      </View>
      <View style={{ gap: spacing.md }}>
        <View
          style={{
            flexDirection: arrangement === "phone" ? "column" : "row",
            flexWrap: "wrap",
            justifyContent: "space-between",
            alignItems: arrangement === "phone" ? "flex-start" : "center",
            gap: spacing.sm,
            maxWidth: "100%",
          }}
        >
          <TypeText role="titleLg">
            {arrangement === "phone" ? "Jump Into a Zone" : "Game Zones"}
          </TypeText>
          <Button
            variant="tertiary"
            onPress={() => {
              onNavigate(playerJourney.zones);
            }}
          >
            {arrangement === "desktop" ? "Explore All 5 Zones" : "All 5 Zones"}
          </Button>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.md }}>
          {zones.map((zone) => (
            <ZoneChip
              key={zone.slug}
              title={zone.title}
              detail={
                arrangement === "tablet"
                  ? (zone.homeTablet ?? "")
                  : arrangement === "desktop"
                    ? (zone.homeDesktop ?? "")
                    : (zone.homePhone ?? "")
              }
              slug={zone.slug}
              onPress={() => {
                onNavigate(zonePath(zone.slug));
              }}
            />
          ))}
        </View>
      </View>
    </View>
  );
}

function ZoneChip({
  title,
  detail,
  slug,
  onPress,
}: {
  title: string;
  detail: string;
  slug: "mystery" | "funny" | "idea-lab" | "puzzle" | "what-if";
  onPress: () => void;
}) {
  const focus = useFocusState();
  const ring = focusRing(focus.focused);
  return (
    <View
      style={{
        flexGrow: 1,
        flexBasis: 150,
        minWidth: 0,
        borderRadius: radius.xl,
        borderWidth: ring.borderWidth,
        borderColor: ring.borderColor,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${detail}`}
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
          backgroundColor: colors.surfaceContainerLowest,
          borderWidth: 1,
          borderColor: colors.outlineVariant,
          padding: spacing.md,
        }}
      >
        <ZoneMark slug={slug} />
        <View style={{ flexShrink: 1, minWidth: 0 }}>
          <TypeText role="titleMd">{title}</TypeText>
          <TypeText role="bodySm" color={colors.onSurfaceVariant}>
            {detail}
          </TypeText>
        </View>
      </Pressable>
    </View>
  );
}
