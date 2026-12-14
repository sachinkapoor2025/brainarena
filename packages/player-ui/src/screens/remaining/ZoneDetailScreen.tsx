import { colors, radius, spacing } from "@brainarena/ui-tokens";
import { View } from "react-native";
import { TypeText } from "../../components/TypeText";
import { ZoneMark } from "../ZoneMark";
import type { ZoneSlug } from "../zone-catalogue";
import { zoneDetail } from "./zone-detail";

export function ZoneDetailScreen({ slug }: { slug: ZoneSlug; onNavigate: (path: string) => void }) {
  const detail = zoneDetail(slug);
  return (
    <View style={{ gap: spacing.xl, maxWidth: "100%" }}>
      <View
        style={{ flexDirection: "row", gap: spacing.lg, alignItems: "center", maxWidth: "100%" }}
      >
        <ZoneMark slug={slug} size={72} />
        <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, gap: spacing.xs }}>
          <TypeText role="labelSm" uppercase color={colors.primary}>
            {detail.eyebrow}
          </TypeText>
          <TypeText role="headlineLg" responsive>
            No published challenges
          </TypeText>
        </View>
      </View>
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {detail.summary}
      </TypeText>
      <View
        style={{
          gap: spacing.sm,
          maxWidth: "100%",
          borderRadius: radius.xl,
          backgroundColor: colors.surfaceContainerLow,
          padding: spacing.lg,
        }}
      >
        <TypeText role="labelSm" uppercase color={colors.primary}>
          Empty
        </TypeText>
        <TypeText role="bodyMd">
          Drafts, rejected versions, and unpublished changes are not listed. A published challenge
          does not become the daily case.
        </TypeText>
      </View>
    </View>
  );
}
