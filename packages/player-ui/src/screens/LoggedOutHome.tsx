import { colors, radius, spacing } from "@brainarena/ui-tokens";
import type { NavigationPattern } from "@brainarena/ui-tokens";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Button } from "../components/Button";
import { Quirk } from "../components/Quirk";
import { TypeText } from "../components/TypeText";
import type { PlayerAuthClient } from "../auth/player-auth-client";
import { PlayerProgress } from "./AccountProgressCard";
import { playerJourney } from "./journey";
import { guestGreeting, loadAuthenticatedDisplayName, playerGreeting } from "./player-greeting";
import { loggedOutPreview } from "./preview-content";
import { PreviewNotice } from "./PreviewNotice";
import { loggedOutArrangement } from "./screen-layout";

export function LoggedOutHome({
  pattern,
  section,
  onNavigate,
  auth,
}: {
  pattern: NavigationPattern;
  section: string | null;
  onNavigate: (path: string) => void;
  auth?: PlayerAuthClient;
}) {
  const arrangement = loggedOutArrangement(pattern);
  const scoringFirst = section === "scoring";
  const signedIn = auth !== undefined && auth.accessToken() !== null;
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
    <View style={{ gap: spacing["2xl"], maxWidth: "100%" }}>
      {auth === undefined ? <PreviewNotice message={loggedOutPreview.notice} /> : null}
      {scoringFirst ? <ScoringCard /> : null}
      <View style={{ gap: spacing.sm }}>
        <TypeText role="headlineLg" responsive>
          {signedIn ? playerGreeting(displayName) : guestGreeting}
        </TypeText>
        <TypeText role="labelSm" uppercase color={colors.primary}>
          Play in the browser
        </TypeText>
        <TypeText role="displayLg" responsive>
          THINK. PLAY. EXPLORE.
        </TypeText>
        <TypeText role="bodyLg" color={colors.onSurfaceVariant}>
          {auth === undefined
            ? arrangement === "phone"
              ? loggedOutPreview.phoneLead
              : loggedOutPreview.desktopLead
            : signedIn
              ? "Choose a zone and keep playing. Recorded points stay with this account."
              : "Choose a zone and start playing. Season points stay with this guest session."}
        </TypeText>
        <PlayerProgress auth={auth} />
      </View>
      <Quirk
        pose="welcome"
        placement={arrangement === "phone" ? "inline" : "stage"}
        size={arrangement === "phone" ? 96 : 160}
        accessibilityLabel={arrangement === "phone" ? "Quirk mascot" : "Quirk in browser edition"}
      />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        <Button
          variant="primary"
          onPress={() => {
            onNavigate(playerJourney.zones);
          }}
        >
          Browse zones
        </Button>
        {signedIn ? null : (
          <Button
            variant="tertiary"
            onPress={() => {
              onNavigate(playerJourney.signIn);
            }}
          >
            Sign In
          </Button>
        )}
      </View>
      {arrangement === "phone" ? (
        <View style={{ gap: spacing.sm }}>
          <TypeText role="titleMd">Guest Progress</TypeText>
          <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
            {auth === undefined
              ? loggedOutPreview.guestLine
              : "Season points stay on this guest session until you create an account."}
          </TypeText>
          <Button
            variant="secondary"
            onPress={() => {
              onNavigate(playerJourney.signIn);
            }}
          >
            Sync
          </Button>
        </View>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.lg }}>
          <InfoCard
            eyebrow="Cross-device sync"
            title="Start on Phone, Finish on Web"
            body="One common ledger tracks Season and All Time points everywhere, once an account exists."
          />
          {scoringFirst ? null : <ScoringCard />}
          <InfoCard
            eyebrow="World & Country"
            title="Browse Any Country"
            body="Country and world boards are separate. Rankings appear when a season is active."
            actionLabel="Leaderboards"
            onAction={() => {
              onNavigate(playerJourney.leaderboards);
            }}
          />
        </View>
      )}
    </View>
  );
}

function ScoringCard() {
  return (
    <InfoCard
      eyebrow="Fair scoring"
      title="60 Base + 40 Bonus"
      body="The first wrong answer is free. Each hint deducts 15 bonus points, and a puzzle accepts at most two hints."
    />
  );
}

function InfoCard({
  eyebrow,
  title,
  body,
  actionLabel,
  onAction,
}: {
  eyebrow: string;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View
      style={{
        flexGrow: 1,
        flexShrink: 1,
        flexBasis: 220,
        minWidth: 0,
        gap: spacing.sm,
        borderRadius: radius.xl,
        backgroundColor: colors.surfaceContainerLowest,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        padding: spacing.lg,
      }}
    >
      <TypeText role="labelSm" uppercase color={colors.primary}>
        {eyebrow}
      </TypeText>
      <TypeText role="titleLg">{title}</TypeText>
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {body}
      </TypeText>
      {actionLabel === undefined || onAction === undefined ? null : (
        <Button variant="tertiary" onPress={onAction}>
          {actionLabel}
        </Button>
      )}
    </View>
  );
}
