import { colors, spacing } from "@brainarena/ui-tokens";
import { View } from "react-native";
import { TypeText } from "../components/TypeText";

export function ProductState({ title, message }: { title: string; message: string }) {
  return (
    <View style={{ gap: spacing.sm, maxWidth: 640 }}>
      <TypeText role="headlineLg" responsive>
        {title}
      </TypeText>
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {message}
      </TypeText>
    </View>
  );
}
