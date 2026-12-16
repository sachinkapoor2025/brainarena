import { colors, spacing } from "@brainarena/ui-tokens";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { accountProgressSummary, type PlayerAuthClient } from "../auth/player-auth-client";
import { FeedbackState } from "../components/FeedbackState";
import { TypeText } from "../components/TypeText";
import { GuestProgressCard } from "./GuestProgressCard";

export function PlayerProgress({ auth }: { auth?: PlayerAuthClient }) {
  if (auth === undefined) {
    return null;
  }
  if (auth.accessToken() === null) {
    return <GuestProgressCard auth={auth} />;
  }
  return <AccountProgressCard auth={auth} />;
}

function AccountProgressCard({ auth }: { auth: PlayerAuthClient }) {
  const [view, setView] = useState<
    | { readonly kind: "loading" }
    | { readonly kind: "error"; readonly message: string }
    | { readonly kind: "ready"; readonly summary: ReturnType<typeof accountProgressSummary> }
  >({ kind: "loading" });
  const load = useCallback(async () => {
    setView({ kind: "loading" });
    const result = await auth.readAccountProgress();
    if (!result.ok) {
      setView({ kind: "error", message: result.message });
      return;
    }
    setView({ kind: "ready", summary: accountProgressSummary(result.data) });
  }, [auth]);
  useEffect(() => {
    void load();
  }, [load]);
  if (view.kind === "loading") {
    return (
      <FeedbackState
        kind="loading"
        eyebrow="Account progress"
        title="Loading progress"
        message="Recorded points and achievements are loading from the server."
      />
    );
  }
  if (view.kind === "error") {
    return (
      <FeedbackState
        kind="error"
        eyebrow="Account progress"
        title="Progress unavailable"
        message={view.message}
        onRetry={() => {
          void load();
        }}
      />
    );
  }
  return (
    <View style={{ gap: spacing.sm, maxWidth: "100%" }}>
      <TypeText role="labelSm" uppercase color={colors.primary}>
        Account progress
      </TypeText>
      <TypeText role="titleLg">{`Recorded points ${view.summary.points}`}</TypeText>
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {view.summary.completed}
      </TypeText>
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {view.summary.achievements}
      </TypeText>
    </View>
  );
}
