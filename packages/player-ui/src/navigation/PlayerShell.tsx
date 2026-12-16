import { colors } from "@brainarena/ui-tokens";
import { useEffect, useState } from "react";
import { SafeAreaView, ScrollView, useWindowDimensions, View } from "react-native";
import { challengePanelWidth, resolvePlayerRoute, shellChrome, shellDestinations } from "./routes";
import type { PlayerPlatform } from "./routes";
import { BackHeader, LoggedOutHeader, ShellNav } from "./PlayerChrome";
import type { PlayerAuthClient } from "../auth/player-auth-client";
import type { PushRegistrationSource } from "../notifications/push-registration";
import { Quirk } from "../components/Quirk";
import { ChallengeDesktopPanel } from "../screens/challenge/ChallengeExperience";
import { ChallengeSessionProvider } from "../screens/challenge/session";
import { PlayerScreens } from "../screens/PlayerScreens";
import { loadAuthenticatedDisplayName } from "../screens/player-greeting";

export function PlayerShell({
  path,
  platform,
  onNavigate,
  auth,
  pushRegistration,
}: {
  path: string;
  platform: PlayerPlatform;
  onNavigate: (path: string) => void;
  auth?: PlayerAuthClient;
  pushRegistration?: PushRegistrationSource;
}) {
  const route = resolvePlayerRoute(path, platform);
  const [playerName, setPlayerName] = useState<string | null>(null);
  useEffect(() => {
    if (auth === undefined) {
      return;
    }
    void auth.ensureGuest();
  }, [auth]);
  useEffect(() => {
    if (auth === undefined) {
      return;
    }
    let active = true;
    void loadAuthenticatedDisplayName(auth).then((name) => {
      if (active) {
        setPlayerName(name);
      }
    });
    return () => {
      active = false;
    };
  }, [auth, path]);
  const { width } = useWindowDimensions();
  const chrome = shellChrome(route, width, platform);
  const destinations = shellDestinations(chrome.pattern);
  const canvas = route.id === "welcome" ? colors.deepInk : colors.surface;
  return (
    <ChallengeSessionProvider
      challengeId={route.id === "challenge" ? (route.params.id ?? null) : null}
    >
      <SafeAreaView style={{ flex: 1, backgroundColor: canvas }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          {chrome.showLoggedOutHeader ? (
            <LoggedOutHeader
              compact={chrome.pattern === "bottom"}
              section={route.section}
              onNavigate={onNavigate}
            />
          ) : null}
          <View style={{ flex: 1, flexDirection: "row", minWidth: 0 }}>
            {chrome.showRail ? (
              <ShellNav
                label="Player navigation rail"
                items={destinations}
                selectedId={chrome.activeDestination}
                docked="rail"
                onSelect={onNavigate}
              />
            ) : null}
            {chrome.showSidebar ? (
              <ShellNav
                label="Player navigation sidebar"
                items={destinations}
                selectedId={chrome.activeDestination}
                docked="sidebar"
                onSelect={onNavigate}
                playerName={playerName}
              />
            ) : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              {chrome.showBackHeader && chrome.backTarget !== null ? (
                <BackHeader
                  title={route.title}
                  onBack={() => {
                    onNavigate(chrome.backTarget ?? "/");
                  }}
                />
              ) : null}
              <ScrollView
                style={{ flex: 1, backgroundColor: canvas }}
                contentContainerStyle={{
                  padding: chrome.contentInset,
                  gap: chrome.contentInset,
                  width: "100%",
                  maxWidth: chrome.contentMaxWidth ?? undefined,
                  alignSelf: chrome.contentMaxWidth === null ? "stretch" : "center",
                }}
                keyboardShouldPersistTaps="handled"
              >
                <PlayerScreens
                  route={route}
                  platform={platform}
                  pattern={chrome.pattern}
                  quirkPose={chrome.quirkPose}
                  quirkPlacement={chrome.quirkPlacement}
                  onNavigate={onNavigate}
                  auth={auth}
                  pushRegistration={pushRegistration}
                />
              </ScrollView>
            </View>
            {chrome.showQuirkPanel && route.id === "challenge" ? (
              <ChallengeDesktopPanel />
            ) : chrome.showQuirkPanel && chrome.quirkPose !== null ? (
              <View
                style={{
                  width: challengePanelWidth,
                  maxWidth: "34%",
                  flexShrink: 1,
                  minWidth: 0,
                  borderLeftWidth: 1,
                  borderLeftColor: colors.outlineVariant,
                  padding: chrome.contentInset,
                  backgroundColor: colors.surfaceContainerLow,
                }}
              >
                <Quirk
                  pose={chrome.quirkPose}
                  placement="stage"
                  size={160}
                  accessibilityLabel={`Quirk ${chrome.quirkPose}`}
                />
              </View>
            ) : null}
          </View>
          {chrome.showBottomNav ? (
            <ShellNav
              label="Player bottom navigation"
              items={destinations}
              selectedId={chrome.activeDestination}
              docked="bottom"
              onSelect={onNavigate}
            />
          ) : null}
        </View>
      </SafeAreaView>
    </ChallengeSessionProvider>
  );
}
