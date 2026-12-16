import { colors, radius, spacing } from "@brainarena/ui-tokens";
import type { NavigationPattern } from "@brainarena/ui-tokens";
import { useEffect, useState } from "react";
import { View } from "react-native";
import type { PlayerAuthClient } from "../../auth/player-auth-client";
import { Button } from "../../components/Button";
import { Toggle } from "../../components/Toggle";
import { TypeText } from "../../components/TypeText";
import { PlayerProgress } from "../AccountProgressCard";
import { playerJourney } from "../journey";
import { loadAuthenticatedDisplayName, playerGreeting } from "../player-greeting";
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
  auth,
}: {
  pattern: NavigationPattern;
  onNavigate: (path: string) => void;
  auth?: PlayerAuthClient;
}) {
  const arrangement = homeArrangement(pattern);
  const [privacy, setPrivacy] = useState(initialPrivacyPreview);
  const [ai, setAi] = useState(initialAiPreview);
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
  return (
    <View style={{ gap: spacing.xl, maxWidth: "100%" }}>
      {auth === undefined ? (
        <PreviewNotice message="Recent plays below are labelled samples. They are not this visitor's records." />
      ) : null}
      <View style={{ gap: spacing.xs }}>
        {auth === undefined ? (
          <TypeText role="labelSm" uppercase color={colors.primary}>
            No rank loaded
          </TypeText>
        ) : null}
        <TypeText role="headlineLg" responsive>
          {playerGreeting(displayName)}
        </TypeText>
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          {displayName === null
            ? auth === undefined
              ? "No signed-in profile is loaded."
              : "You are playing as a guest."
            : "Your points stay with this account."}
        </TypeText>
      </View>
      {auth === undefined ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.md }}>
          <Stat label="Season" value="Not configured" detail="No active season" />
          <Stat
            label="All time pts"
            value="Not configured"
            detail="Lifetime ranking is not configured"
          />
        </View>
      ) : (
        <PlayerProgress auth={auth} />
      )}
      {auth !== undefined ? null : (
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
      )}
      {arrangement === "desktop" && auth === undefined ? (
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
      {arrangement === "tablet" && auth === undefined ? (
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
