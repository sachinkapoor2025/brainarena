import { colors, radius, stroke } from "@brainarena/ui-tokens";
import { Image, View } from "react-native";
import { quirkAssets } from "../quirk-assets";
import type { QuirkPose } from "../styles";

export interface QuirkProps {
  pose?: QuirkPose;
  placement?: "inline" | "trailing" | "stage";
  size?: number;
  accessibilityLabel: string;
}

export function Quirk({
  pose = "thinking",
  placement = "inline",
  size = 96,
  accessibilityLabel,
}: QuirkProps) {
  const alignSelf =
    placement === "trailing" ? "flex-end" : placement === "stage" ? "center" : "flex-start";
  return (
    <View
      style={{
        alignSelf,
        width: size,
        height: size,
        borderRadius: radius.xl,
        borderWidth: stroke.strong,
        borderColor: pose === "encouraging" ? colors.lime : colors.electricViolet,
        overflow: "hidden",
        backgroundColor: colors.surfaceContainerLowest,
      }}
    >
      <Image
        source={quirkAssets[pose]}
        accessibilityLabel={accessibilityLabel}
        role="img"
        resizeMode="cover"
        style={{ width: size, height: size }}
      />
    </View>
  );
}
