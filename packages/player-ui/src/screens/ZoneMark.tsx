import { colors, radius } from "@brainarena/ui-tokens";
import { Image, View } from "react-native";
import { zoneArtwork } from "./zone-assets";
import type { ZoneSlug } from "./zone-catalogue";

const markColor: Record<ZoneSlug, string> = {
  mystery: colors.electricViolet,
  funny: colors.funnyYellow,
  "idea-lab": colors.ideaPink,
  puzzle: colors.puzzleBlue,
  "what-if": colors.tertiary,
};

export function ZoneMark({ slug, size = 48 }: { slug: ZoneSlug; size?: number }) {
  const artwork = slug === "idea-lab" ? zoneArtwork["idea-lab"] : null;
  if (artwork !== null) {
    return (
      <Image
        source={artwork}
        accessibilityLabel="Idea Lab"
        role="img"
        resizeMode="cover"
        style={{ width: size, height: size, borderRadius: radius.md }}
      />
    );
  }
  return (
    <View
      accessibilityLabel={slug}
      style={{
        width: size,
        height: size,
        borderRadius: radius.md,
        backgroundColor: markColor[slug],
      }}
    />
  );
}
