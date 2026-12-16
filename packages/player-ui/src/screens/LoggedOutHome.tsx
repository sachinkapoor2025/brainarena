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
      <PreviewNotice message={loggedOutPreview.notice} />
      {scoringFirst ? <ScoringCard /> : null}
      <View style={{ gap: spacing.sm }}>
        <TypeText role="labelSm" uppercase color={colors.primary}>
          {signedIn ? playerGreeting(displayName) : guestGreeting}
        </TypeText>
        <TypeText role="labelSm" uppercase color={colors.primary}>
          {arrangement === "phone"
            ? "Mobile web · no download"
            : "Instant browser play · no install"}
        </TypeText>
        <TypeText role="displayLg" responsive>
          THINK. PLAY. EXPLORE.
        </TypeText>
        <TypeText role="bodyLg" color={colors.onSurfaceVariant}>
          {arrangement === "phone"
            ? loggedOutPreview.phoneLead
            : auth === undefined
              ? loggedOutPreview.desktopLead
              : signedIn
                ? "Today's daily challenge is not assigned. Recorded points stay with this account."
                : "Today's daily challenge is not assigned. Season points stay with this guest session."}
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
        <Button
          variant="tertiary"
          onPress={() => {
            onNavigate(playerJourney.signIn);
          }}
        >
          Sign In
        </Button>
      </View>
      {arrangement === "phone" ? (
        <View style={{ gap: spacing.sm }}>
          <TypeText role="titleMd">Guest Progress</TypeText>
          <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
            {loggedOutPreview.guestLine}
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
            body="Explore country rankings without changing a registered country. The boards are a development preview, not a live ranking."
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
      body="The first wrong answer is free. Hints deduct 15 bonus points, with a maximum of 2. This is the scoring explanation. It does not calculate a result."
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
