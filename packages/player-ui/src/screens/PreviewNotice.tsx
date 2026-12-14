import { colors, radius, spacing } from "@brainarena/ui-tokens";
import { View } from "react-native";
import { TypeText } from "../components/TypeText";

export function PreviewNotice({ message }: { message: string }) {
  return (
    <View
      accessible
      accessibilityRole="text"
      style={{
        alignSelf: "stretch",
        maxWidth: "100%",
        gap: spacing.xs,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.outline,
        backgroundColor: colors.secondaryContainer,
        padding: spacing.lg,
      }}
    >
      <TypeText role="labelSm" uppercase color={colors.onSecondaryContainer}>
        Development preview
      </TypeText>
      <TypeText role="bodySm" color={colors.onSecondaryContainer}>
        {message}
      </TypeText>
    </View>
  );
}
