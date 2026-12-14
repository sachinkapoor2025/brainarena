import { colors, radius, spacing } from "@brainarena/ui-tokens";
import type { NavigationPattern } from "@brainarena/ui-tokens";
import { useState } from "react";
import { View } from "react-native";
import { TypeText } from "../../components/TypeText";
import { homeArrangement } from "../screen-layout";
import { PreviewNotice } from "../PreviewNotice";
import { SegmentTabs } from "../SegmentTabs";
import {
  leaderboardPath,
  leaderboardScoringReminder,
  selectLeaderboard,
} from "./leaderboard-preview";
import type { LeaderboardPeriod, LeaderboardScope } from "./leaderboard-preview";

export function LeaderboardScreen({
  pattern,
  scope,
  onNavigate,
}: {
  pattern: NavigationPattern;
  scope: LeaderboardScope;
  onNavigate: (path: string) => void;
}) {
  const arrangement = homeArrangement(pattern);
  const [period, setPeriod] = useState<LeaderboardPeriod>("season");
  const board = selectLeaderboard({ scope, period });
  return (
    <View style={{ gap: spacing.xl, maxWidth: "100%" }}>
      <PreviewNotice message={board.notice} />
      <View style={{ gap: spacing.sm }}>
        <TypeText role="labelSm" uppercase color={colors.primary}>
          {scope === "country" ? "Country board" : "World board"}
        </TypeText>
        <TypeText role="headlineLg" responsive>
          {scope === "country" ? "Country Ranks" : "World Ranks"}
        </TypeText>
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          {board.reason}
        </TypeText>
      </View>
      <SegmentTabs
        label="Leaderboard scope"
        tabs={[
          { id: "world", label: "World" },
          { id: "country", label: "Country" },
        ]}
        selected={scope}
        onSelect={(next) => {
          onNavigate(leaderboardPath(next));
        }}
      />
      <SegmentTabs
        label="Points period"
        tabs={[
          { id: "season", label: "Season" },
          { id: "all-time", label: "All Time" },
        ]}
        selected={period}
        onSelect={setPeriod}
      />
      {scope === "country" ? (
        <TypeText role="bodySm" color={colors.onSurfaceVariant}>
          Browsing a country board does not change a registered country.
        </TypeText>
      ) : null}
      <View
        style={{
          gap: spacing.xs,
          borderRadius: radius.xl,
          backgroundColor: colors.surfaceContainerLow,
          padding: spacing.lg,
          maxWidth: "100%",
        }}
      >
        <TypeText role="labelSm" uppercase color={colors.primary}>
          Not configured
        </TypeText>
        <TypeText role="bodyMd">No players are listed.</TypeText>
      </View>
      {arrangement === "desktop" ? (
        <View
          style={{
            gap: spacing.xs,
            borderRadius: radius.xl,
            backgroundColor: colors.surfaceContainerLow,
            padding: spacing.lg,
            maxWidth: "100%",
          }}
        >
          <TypeText role="labelSm" uppercase color={colors.primary}>
            Scoring rules
          </TypeText>
          <TypeText role="bodySm">{leaderboardScoringReminder}</TypeText>
        </View>
      ) : null}
    </View>
  );
}
