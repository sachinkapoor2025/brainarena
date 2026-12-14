import { colors, radius, spacing } from "@brainarena/ui-tokens";
import { View } from "react-native";
import type { FeedbackKind } from "../styles";
import { feedbackChrome } from "../styles";
import { Button } from "./Button";
import { TypeText } from "./TypeText";

export interface FeedbackStateProps {
  kind: FeedbackKind;
  eyebrow: string;
  title: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export function FeedbackState({
  kind,
  eyebrow,
  title,
  message,
  onRetry,
  retryLabel = "Retry",
}: FeedbackStateProps) {
  const chrome = feedbackChrome(kind);
  return (
    <View
      role={kind === "error" ? "alert" : "status"}
      style={{
        alignSelf: "stretch",
        maxWidth: "100%",
        borderRadius: radius.xl,
        backgroundColor: chrome.backgroundColor,
        borderWidth: chrome.borderWidth,
        borderColor: chrome.borderColor,
        padding: spacing.lg,
        gap: spacing.xs,
        flexDirection: kind === "error" ? "row" : "column",
        alignItems: kind === "error" ? "center" : "flex-start",
        justifyContent: "space-between",
      }}
    >
      <View style={{ flex: 1, gap: spacing.xs }}>
        <TypeText role="labelSm" uppercase color={chrome.eyebrowColor}>
          {eyebrow}
        </TypeText>
        <TypeText role="titleMd" color={chrome.titleColor}>
          {title}
        </TypeText>
        <TypeText
          role="bodySm"
          color={kind === "error" ? colors.onSurface : colors.onSurfaceVariant}
        >
          {message}
        </TypeText>
      </View>
      {kind === "error" && onRetry !== undefined ? (
        <Button variant="danger" onPress={onRetry} accessibilityLabel={retryLabel}>
          {retryLabel}
        </Button>
      ) : null}
    </View>
  );
}
