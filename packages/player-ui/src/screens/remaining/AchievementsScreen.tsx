import { colors, radius, spacing } from "@brainarena/ui-tokens";
import type { NavigationPattern } from "@brainarena/ui-tokens";
import { View } from "react-native";
import type { PlayerAuthClient } from "../../auth/player-auth-client";
import { Button } from "../../components/Button";
import { TypeText } from "../../components/TypeText";
import { GuestProgressCard } from "../GuestProgressCard";
import { homeArrangement } from "../screen-layout";
import { PreviewNotice } from "../PreviewNotice";
import { achievementShelf } from "./achievement-preview";

export function AchievementsScreen({
  pattern,
  onNavigate,
  auth,
}: {
  pattern: NavigationPattern;
  onNavigate: (path: string) => void;
  auth?: PlayerAuthClient;
}) {
  const arrangement = homeArrangement(pattern);
  if (auth !== undefined) {
    return (
      <View style={{ gap: spacing.xl, maxWidth: "100%" }}>
        <TypeText role="headlineLg" responsive>
          Achievements
        </TypeText>
        <GuestProgressCard auth={auth} />
        <Button
          variant="tertiary"
          onPress={() => {
            onNavigate("/home");
          }}
        >
          Home
        </Button>
      </View>
    );
  }
  return (
    <View style={{ gap: spacing.xl, maxWidth: "100%" }}>
      <PreviewNotice message={achievementShelf.notice} />
      <View style={{ gap: spacing.sm }}>
        <TypeText role="labelSm" uppercase color={colors.primary}>
          Trophy shelf · {achievementShelf.shelfLabel}
        </TypeText>
        <TypeText role="headlineLg" responsive>
          Pattern Seeker
        </TypeText>
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          Sample artboard line: 41,230 all-time pts · 9-day streak. Not an earned streak.
        </TypeText>
      </View>
      <View style={{ gap: spacing.sm, maxWidth: arrangement === "phone" ? "100%" : 720 }}>
        {achievementShelf.items.map((item) => (
          <View
            key={item.id}
            style={{
              maxWidth: "100%",
              borderRadius: radius.lg,
              padding: spacing.lg,
              gap: spacing.xs,
              backgroundColor: colors.surfaceContainerLowest,
              borderWidth: 1,
              borderColor: colors.outlineVariant,
              opacity: item.presentation === "locked" ? 0.72 : 1,
            }}
          >
            <TypeText role="labelSm" uppercase color={colors.primary}>
              {item.presentation === "locked" ? "Locked sample" : "Open sample · not awarded"}
            </TypeText>
            <TypeText role="titleLg">{item.title}</TypeText>
            <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
              {item.detail}
            </TypeText>
          </View>
        ))}
      </View>
      <Button
        variant="tertiary"
        onPress={() => {
          onNavigate("/profile");
        }}
      >
        Back to profile
      </Button>
    </View>
  );
}
