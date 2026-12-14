import { colors, spacing } from "@brainarena/ui-tokens";
import { View } from "react-native";
import type { PlayerPlatform, ResolvedPlayerRoute } from "./routes";
import { Button } from "../components/Button";
import { Quirk } from "../components/Quirk";
import { TypeText } from "../components/TypeText";
import type { QuirkPose } from "../styles";

export function RoutePlaceholder({
  route,
  platform,
  quirkPose,
  quirkPlacement,
  onNavigate,
}: {
  route: ResolvedPlayerRoute;
  platform: PlayerPlatform;
  quirkPose: QuirkPose | null;
  quirkPlacement: "inline" | "stage" | "panel";
  onNavigate: (path: string) => void;
}) {
  const showInlineQuirk = quirkPose !== null && quirkPlacement !== "panel";
  return (
    <View style={{ gap: spacing.lg, maxWidth: "100%" }}>
      <TypeText role="labelSm" uppercase color={colors.primary}>
        Not implemented
      </TypeText>
      <TypeText role="headlineLg" responsive>
        {route.title}
      </TypeText>
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {placeholderCopy(route.id)}
      </TypeText>
      <TypeText role="monoSm" color={colors.onSurfaceVariant}>
        {route.pattern}
      </TypeText>
      {route.params.zone === undefined ? null : (
        <TypeText role="monoSm">zone {route.params.zone}</TypeText>
      )}
      {route.params.id === undefined ? null : (
        <TypeText role="monoSm">challenge {route.params.id}</TypeText>
      )}
      {route.section === null ? null : <TypeText role="monoSm">section {route.section}</TypeText>}
      {showInlineQuirk && quirkPose !== null ? (
        <Quirk
          pose={quirkPose}
          placement={quirkPlacement === "stage" ? "stage" : "inline"}
          size={quirkPlacement === "stage" ? 144 : 96}
          accessibilityLabel={`Quirk ${quirkPose}`}
        />
      ) : null}
      {route.id === "welcome" ? (
        <View style={{ gap: spacing.sm }}>
          <Button
            variant="primary"
            onPress={() => {
              onNavigate("/enter");
            }}
          >
            Enter
          </Button>
          <Button
            variant="tertiary"
            onPress={() => {
              onNavigate("/enter?panel=sign-in");
            }}
          >
            I already have a profile
          </Button>
        </View>
      ) : null}
      {route.id === "web-home" ? (
        <Button
          variant="primary"
          onPress={() => {
            onNavigate("/home");
          }}
        >
          Play Now
        </Button>
      ) : null}
      {route.id === "leaderboards" || route.id === "country-leaderboard" ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
          <Button
            variant={route.id === "leaderboards" ? "secondary" : "tertiary"}
            onPress={() => {
              onNavigate("/leaderboards");
            }}
          >
            World
          </Button>
          <Button
            variant={route.id === "country-leaderboard" ? "secondary" : "tertiary"}
            onPress={() => {
              onNavigate("/leaderboards/country");
            }}
          >
            Country
          </Button>
        </View>
      ) : null}
      {route.id === "privacy" || route.id === "ai" ? (
        <Button
          variant="tertiary"
          onPress={() => {
            onNavigate(route.id === "privacy" ? "/settings/ai" : "/settings/privacy");
          }}
        >
          {route.id === "privacy" ? "AI helper" : "Privacy"}
        </Button>
      ) : null}
      {route.id === "not-found" ? (
        <Button
          variant="secondary"
          onPress={() => {
            onNavigate(platform === "web" ? "/" : "/home");
          }}
        >
          {platform === "web" ? "Back to browser home" : "Back to home"}
        </Button>
      ) : null}
    </View>
  );
}

function placeholderCopy(id: string): string {
  if (id === "welcome") {
    return "THINK. PLAY. EXPLORE. The welcome screen is not built yet. Enter opens the entry route and does not create a session.";
  }
  if (id === "web-home") {
    return "THINK. PLAY. EXPLORE. This is the logged-out browser shell. Play and sign-in open other routes. They do not start a game or sign anyone in.";
  }
  if (id === "enter") {
    return "Guest entry, sign-in, and registration belong to a later phase. Nothing on this route submits credentials.";
  }
  if (id === "transfer") {
    return "Guest progress transfer belongs to a later phase. This route does not merge points.";
  }
  if (id === "challenge") {
    return "Challenge play, hints, and scoring belong to a later phase. This route only holds the shell.";
  }
  if (id === "not-found") {
    return "That address is not a BrainArena player route.";
  }
  return "This screen belongs to a later phase. The shell and the route are in place.";
}
