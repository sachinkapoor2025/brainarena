import { radius, spacing } from "@brainarena/ui-tokens";
import { View } from "react-native";
import type { StatusTone } from "../styles";
import { statusChrome } from "../styles";
import { TypeText } from "./TypeText";

export interface StatusIndicatorProps {
  tone: StatusTone;
  label: string;
}

export function StatusIndicator({ tone, label }: StatusIndicatorProps) {
  const chrome = statusChrome(tone);
  return (
    <View
      role="status"
      style={{
        alignSelf: "flex-start",
        borderRadius: radius.sm,
        backgroundColor: chrome.backgroundColor,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.xs,
      }}
    >
      <TypeText role="monoSm" color={chrome.color}>
        {label}
      </TypeText>
    </View>
  );
}
