import {
  PlayerShell,
  createExpoPushPermissionSource,
  createPlayerAuthClient,
  createUnsupportedPushPermissionSource,
  playerFontSources,
} from "@brainarena/player-ui";
import type { PushRegistrationSource } from "@brainarena/player-ui";
import { adminRoles } from "@brainarena/shared-types";
import { adminRoleSchema } from "@brainarena/shared-validation";
import { colors, uiTokensStatus } from "@brainarena/ui-tokens";
import { useFonts } from "expo-font";
import * as Notifications from "expo-notifications";
import { StatusBar } from "expo-status-bar";
import { useMemo, useState } from "react";
import { Platform, View } from "react-native";

function assertWorkspaceLinked(): void {
  const parsed = adminRoleSchema.safeParse(adminRoles[0]);
  if (uiTokensStatus !== "ready" || colors.surface !== "#FFF8F0" || !parsed.success) {
    throw new Error("Player workspace packages are not linked.");
  }
}

assertWorkspaceLinked();

function playerAuthClient() {
  const base = process.env.EXPO_PUBLIC_BRAINARENA_API_BASE_URL;
  if (base === undefined || base.trim().length === 0) {
    return undefined;
  }
  return createPlayerAuthClient(base.trim());
}

function playerPushSource(): PushRegistrationSource {
  if (Platform.OS !== "android" && Platform.OS !== "ios") {
    return createUnsupportedPushPermissionSource("android");
  }
  return createExpoPushPermissionSource({
    platform: Platform.OS,
    notifications: Notifications,
    projectId: process.env.EXPO_PUBLIC_BRAINARENA_EAS_PROJECT_ID ?? null,
  });
}

export function App() {
  const [loaded, error] = useFonts(playerFontSources);
  const [path, setPath] = useState("/");
  const auth = useMemo(() => playerAuthClient(), []);
  const pushRegistration = useMemo(() => playerPushSource(), []);
  if (!loaded && error === null) {
    return <View style={{ flex: 1, backgroundColor: colors.surface }} />;
  }
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <PlayerShell
        path={path}
        platform="native"
        auth={auth}
        pushRegistration={pushRegistration}
        onNavigate={setPath}
      />
      <StatusBar style="dark" />
    </View>
  );
}
