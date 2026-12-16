import {
  PlayerShell,
  createBrowserPushPermissionSource,
  createPlayerAuthClient,
  playerFontSources,
} from "@brainarena/player-ui";
import type { PushRegistrationSource } from "@brainarena/player-ui";
import { adminRoles } from "@brainarena/shared-types";
import { createBrowserAccountSessionStore } from "./account-session-store";
import { createBrowserGuestSessionStore } from "./guest-session-store";
import { createBrowserOpenAttemptStore } from "./open-attempt-store";
import { adminRoleSchema } from "@brainarena/shared-validation";
import { colors, uiTokensStatus } from "@brainarena/ui-tokens";
import { useFonts } from "expo-font";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";

function assertWorkspaceLinked(): void {
  const parsed = adminRoleSchema.safeParse(adminRoles[0]);
  if (uiTokensStatus !== "ready" || colors.surface !== "#FFF8F0" || !parsed.success) {
    throw new Error("Player workspace packages are not linked.");
  }
}

assertWorkspaceLinked();

function currentLocation(): string {
  return `${window.location.pathname}${window.location.search}`;
}

function playerAuthClient() {
  const base = process.env.EXPO_PUBLIC_BRAINARENA_API_BASE_URL;
  if (base === undefined || base.trim().length === 0) {
    return undefined;
  }
  return createPlayerAuthClient(
    base.trim(),
    fetch,
    createBrowserGuestSessionStore(),
    createBrowserAccountSessionStore(),
    createBrowserOpenAttemptStore(),
  );
}

function playerPushSource(): PushRegistrationSource {
  return createBrowserPushPermissionSource(
    {
      notification: typeof window.Notification === "function" ? window.Notification : undefined,
      serviceWorker: "serviceWorker" in navigator ? navigator.serviceWorker : undefined,
      pushSupported:
        "Notification" in window && "serviceWorker" in navigator && "PushManager" in window,
    },
    process.env.EXPO_PUBLIC_BRAINARENA_PUSH_WEB_PUBLIC_KEY ?? null,
  );
}

export function App() {
  const [loaded, error] = useFonts(playerFontSources);
  const [path, setPath] = useState(currentLocation);
  const auth = useMemo(() => playerAuthClient(), []);
  const pushRegistration = useMemo(() => playerPushSource(), []);
  useEffect(() => {
    const onPop = () => {
      setPath(currentLocation());
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
    };
  }, []);
  if (!loaded && error === null) {
    return <View style={{ flex: 1, backgroundColor: colors.surface }} />;
  }
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <PlayerShell
        path={path}
        platform="web"
        auth={auth}
        pushRegistration={pushRegistration}
        onNavigate={(next) => {
          const url = new URL(next, window.location.origin);
          const target = `${url.pathname}${url.search}`;
          if (target !== currentLocation()) {
            window.history.pushState(null, "", target);
          }
          setPath(target);
        }}
      />
    </View>
  );
}
