import { colors, spacing } from "@brainarena/ui-tokens";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import { guestProgressSummary, type PlayerAuthClient } from "../auth/player-auth-client";
import { FeedbackState } from "../components/FeedbackState";
import { TypeText } from "../components/TypeText";

export function GuestProgressCard({ auth }: { auth?: PlayerAuthClient }) {
  const [view, setView] = useState<
    | { readonly kind: "loading" }
    | { readonly kind: "error"; readonly message: string }
    | {
        readonly kind: "ready";
        readonly summary: ReturnType<typeof guestProgressSummary>;
      }
  >({ kind: "loading" });
  const load = useCallback(async () => {
    if (auth === undefined) {
      return;
    }
    setView({ kind: "loading" });
    const result = await auth.readGuestProgress();
    if (!result.ok) {
      setView({ kind: "error", message: result.message });
      return;
    }
    setView({ kind: "ready", summary: guestProgressSummary(result.data) });
  }, [auth]);
  useEffect(() => {
    void load();
  }, [load]);
  if (auth === undefined) {
    return null;
  }
  if (view.kind === "loading") {
    return (
      <FeedbackState
        kind="loading"
        eyebrow="Guest progress"
        title="Loading progress"
        message="Season points and completed challenges are loading from the server."
      />
    );
  }
  if (view.kind === "error") {
    return (
      <FeedbackState
        kind="error"
        eyebrow="Guest progress"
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
        Guest progress
      </TypeText>
      <TypeText role="titleLg">{`Season points ${view.summary.points}`}</TypeText>
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {view.summary.completed}
      </TypeText>
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {view.summary.achievements}
      </TypeText>
    </View>
  );
}
