import { colors, radius, spacing } from "@brainarena/ui-tokens";
import type { NavigationPattern } from "@brainarena/ui-tokens";
import { useState } from "react";
import { View } from "react-native";
import { Button } from "../components/Button";
import { Quirk } from "../components/Quirk";
import { TextField } from "../components/TextField";
import { TypeText } from "../components/TypeText";
import { playerJourney } from "./journey";
import { welcomeArrangement } from "./screen-layout";

const welcomeStats = [
  {
    value: "5",
    label: "Game Zones",
    surface: colors.primaryContainer,
    ink: colors.onPrimaryContainer,
  },
  { value: "100", label: "Max Points", surface: colors.lime, ink: colors.onLime },
  {
    value: "1 Free",
    label: "First Miss",
    surface: colors.tertiaryContainer,
    ink: colors.onTertiaryContainer,
  },
] as const;

export function WelcomeScreen({
  pattern,
  onNavigate,
}: {
  pattern: NavigationPattern;
  onNavigate: (path: string) => void;
}) {
  const arrangement = welcomeArrangement(pattern);
  if (arrangement === "phone") {
    return <PhoneWelcome onNavigate={onNavigate} />;
  }
  return <WideWelcome onNavigate={onNavigate} />;
}

function PhoneWelcome({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <View style={{ gap: spacing["2xl"], maxWidth: "100%" }}>
      <WelcomeCopy />
      <Quirk
        pose="welcome"
        placement="stage"
        size={160}
        accessibilityLabel="Quirk mascot waving hello"
      />
      <StatRow wideLabels={false} />
      <View style={{ gap: spacing.sm }}>
        <Button
          variant="primary"
          fill
          onPress={() => {
            onNavigate(playerJourney.guestEntry);
          }}
        >
          Enter BrainArena
        </Button>
        <Button
          variant="tertiary"
          fill
          onPress={() => {
            onNavigate(playerJourney.signIn);
          }}
        >
          I Already Have a Profile
        </Button>
      </View>
    </View>
  );
}

function WideWelcome({ onNavigate }: { onNavigate: (path: string) => void }) {
  const [handle, setHandle] = useState("");
  const [country, setCountry] = useState("");
  return (
    <View style={{ gap: spacing["2xl"], maxWidth: "100%" }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing["2xl"] }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 280, gap: spacing.lg, minWidth: 0 }}>
          <TypeText role="labelSm" uppercase color={colors.lime}>
            Cross-Device Sync
          </TypeText>
          <WelcomeCopy />
          <TypeText role="bodyMd" color={colors.deepInkMuted}>
            Play on phone, tablet, or desktop—one ledger everywhere. Crack daily mysteries, bend
            logic in What If?, and carry Season and All Time points across every screen once an
            account exists.
          </TypeText>
          <Quirk
            pose="welcome"
            placement="inline"
            size={96}
            accessibilityLabel="Quirk welcoming you"
          />
          <StatRow wideLabels />
        </View>
        <View
          style={{
            flexGrow: 1,
            flexShrink: 1,
            flexBasis: 280,
            minWidth: 0,
            gap: spacing.lg,
            borderRadius: radius["2xl"],
            backgroundColor: colors.surface,
            padding: spacing["2xl"],
          }}
        >
          <TypeText role="headlineMd" color={colors.onSurface}>
            Sign In or Join
          </TypeText>
          <TypeText role="bodySm" color={colors.onSurfaceVariant}>
            Continue your mobile streak on desktop. These fields stay on this screen. Enter opens
            guest entry and does not sign anyone in.
          </TypeText>
          <TextField
            label="Handle or Email"
            value={handle}
            onChangeText={setHandle}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <TextField label="Registered Country" value={country} onChangeText={setCountry} />
          <Button
            variant="primary"
            fill
            onPress={() => {
              onNavigate(playerJourney.guestEntry);
            }}
          >
            Enter BrainArena
          </Button>
          <Button
            variant="tertiary"
            fill
            onPress={() => {
              onNavigate(playerJourney.signIn);
            }}
          >
            I Already Have a Profile
          </Button>
        </View>
      </View>
      <TypeText role="bodySm" color={colors.deepInkMuted}>
        BrainArena 2.0 · Mobile, Tablet, Desktop & Web · Keyboard and screen-reader ready
      </TypeText>
    </View>
  );
}

function WelcomeCopy() {
  return (
    <View style={{ gap: spacing.sm, maxWidth: "100%" }}>
      <TypeText role="labelMd" uppercase color={colors.lime}>
        BrainArena
      </TypeText>
      <TypeText role="labelSm" uppercase color={colors.tertiary}>
        Season 12 · Color Burst Universe
      </TypeText>
      <TypeText role="displayLg" responsive color={colors.onDeepInk}>
        THINK. PLAY. EXPLORE.
      </TypeText>
      <TypeText role="headlineMd" color={colors.onDeepInk}>
        Welcome to the Color Burst Universe
      </TypeText>
      <TypeText role="bodyMd" color={colors.deepInkMuted}>
        Crack 3-minute mysteries, bend logic in What If?, and climb the World and Country
        leaderboards with Quirk.
      </TypeText>
    </View>
  );
}

function StatRow({ wideLabels }: { wideLabels: boolean }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, maxWidth: "100%" }}>
      {welcomeStats.map((stat) => (
        <View
          key={stat.label}
          style={{
            flexGrow: 1,
            flexBasis: 96,
            minWidth: 96,
            minHeight: 72,
            borderRadius: radius.xl,
            backgroundColor: stat.surface,
            padding: spacing.md,
            gap: spacing.xs,
          }}
        >
          <TypeText role="headlineMd" color={stat.ink}>
            {stat.value}
          </TypeText>
          <TypeText role="labelSm" color={stat.ink}>
            {wideLabels && stat.label === "Max Points" ? "Max Challenge Pts" : stat.label}
          </TypeText>
        </View>
      ))}
    </View>
  );
}
