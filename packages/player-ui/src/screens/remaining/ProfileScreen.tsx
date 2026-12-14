import { colors, radius, spacing } from "@brainarena/ui-tokens";
import type { NavigationPattern } from "@brainarena/ui-tokens";
import { useState } from "react";
import { View } from "react-native";
import { Button } from "../../components/Button";
import { Toggle } from "../../components/Toggle";
import { TypeText } from "../../components/TypeText";
import { playerJourney } from "../journey";
import { homeArrangement } from "../screen-layout";
import { PreviewNotice } from "../PreviewNotice";
import { achievementShelf } from "./achievement-preview";
import {
  initialAiPreview,
  initialPrivacyPreview,
  nudgesVisible,
  toggleAi,
  togglePrivacy,
} from "./settings-preview";

const plays = [
  { title: "The Missing Mango Cake", meta: "Mystery Zone · Solved sample", points: "+85" },
  { title: "Gravity Takes a Nap", meta: "What If? Zone · Solved sample", points: "+95" },
  { title: "Pun Detective #12", meta: "Funny Zone · Solution revealed sample", points: "+0" },
] as const;

export function ProfileScreen({
  pattern,
  onNavigate,
}: {
  pattern: NavigationPattern;
  onNavigate: (path: string) => void;
}) {
  const arrangement = homeArrangement(pattern);
  const [privacy, setPrivacy] = useState(initialPrivacyPreview);
  const [ai, setAi] = useState(initialAiPreview);
  return (
    <View style={{ gap: spacing.xl, maxWidth: "100%" }}>
      <PreviewNotice message="Sample profile from the artboard. Not a signed-in account, and nothing on this screen is stored." />
      <View style={{ gap: spacing.xs }}>
        <TypeText role="labelSm" uppercase color={colors.primary}>
          Level 14 · Pattern Seeker
        </TypeText>
        <TypeText role="headlineLg" responsive>
          Ananya Rao
        </TypeText>
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          @ananya.thinks · Bengaluru, India. The artboard says synced. This preview is not signed
          in.
        </TypeText>
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.md }}>
        <Stat label="Season" value="Not configured" detail="No active season" />
        <Stat
          label="All time pts"
          value="Not configured"
          detail="Lifetime ranking is not configured"
        />
      </View>
      <View style={{ gap: spacing.sm }}>
        <TypeText role="titleLg">Recent plays</TypeText>
        {plays.map((play) => (
          <View
            key={play.title}
            style={{
              maxWidth: "100%",
              borderRadius: radius.lg,
              borderWidth: 1,
              borderColor: colors.outlineVariant,
              backgroundColor: colors.surfaceContainerLowest,
              padding: spacing.lg,
              gap: spacing.xs,
            }}
          >
            <TypeText role="labelMd">{play.title}</TypeText>
            <TypeText role="bodySm" color={colors.onSurfaceVariant}>
              {play.meta} · {play.points}
            </TypeText>
          </View>
        ))}
      </View>
      {arrangement === "desktop" ? (
        <Button
          variant="secondary"
          onPress={() => {
            onNavigate("/achievements");
          }}
        >
          {`Achievements (${achievementShelf.shelfLabel})`}
        </Button>
      ) : (
        <Button
          variant="secondary"
          onPress={() => {
            onNavigate("/achievements");
          }}
        >
          Achievements
        </Button>
      )}
      {arrangement === "tablet" ? (
        <View style={{ gap: spacing.sm, maxWidth: "100%" }}>
          <Toggle
            variant="description"
            label="World Leaderboard Visibility"
            description="Show handle on global rankings. Not saved."
            accessibilityLabel="World leaderboard visibility"
            value={privacy.worldVisibility}
            onValueChange={() => {
              setPrivacy(togglePrivacy(privacy, "worldVisibility"));
            }}
          />
          <Toggle
            variant="description"
            label="Quirk AI Nudges"
            description={
              nudgesVisible(ai)
                ? "Guiding questions without spoilers. Not saved and not sent."
                : "Hidden while Strict Solo is on, or nudges are off. Not saved."
            }
            accessibilityLabel="Quirk AI nudges"
            value={nudgesVisible(ai)}
            onValueChange={() => {
              setAi(toggleAi(ai, "nudges"));
            }}
          />
          <TypeText role="bodySm" color={colors.onSurfaceVariant}>
            These switches stay on this screen. The server was not updated.
          </TypeText>
        </View>
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        <Button
          variant="tertiary"
          onPress={() => {
            onNavigate("/settings/privacy");
          }}
        >
          Privacy
        </Button>
        <Button
          variant="tertiary"
          onPress={() => {
            onNavigate("/settings/ai");
          }}
        >
          AI Helper
        </Button>
        <Button
          variant="tertiary"
          onPress={() => {
            onNavigate("/notifications");
          }}
        >
          Notifications
        </Button>
        <Button
          variant="tertiary"
          onPress={() => {
            onNavigate("/security");
          }}
        >
          Security
        </Button>
        <Button
          variant="tertiary"
          onPress={() => {
            onNavigate("/reports");
          }}
        >
          Reports
        </Button>
        <Button
          variant="tertiary"
          onPress={() => {
            onNavigate("/account/deletion");
          }}
        >
          Account deletion
        </Button>
        <Button
          variant="tertiary"
          onPress={() => {
            onNavigate(playerJourney.leaderboards);
          }}
        >
          Leaderboards
        </Button>
      </View>
    </View>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <View
      style={{
        flexGrow: 1,
        flexShrink: 1,
        flexBasis: 160,
        minWidth: 0,
        gap: spacing.xs,
        borderRadius: radius.xl,
        backgroundColor: colors.surfaceContainerLow,
        padding: spacing.lg,
      }}
    >
      <TypeText role="labelSm" uppercase color={colors.onSurfaceVariant}>
        {label}
      </TypeText>
      <TypeText role="headlineMd">{value}</TypeText>
      <TypeText role="bodySm" color={colors.onSurfaceVariant}>
        {detail}
      </TypeText>
    </View>
  );
}
