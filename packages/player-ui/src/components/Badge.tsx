import { radius, spacing } from "@brainarena/ui-tokens";
import { View } from "react-native";
import type { BadgeVariant } from "../styles";
import { badgeChrome } from "../styles";
import { TypeText } from "./TypeText";

interface BadgeProps {
  variant: Exclude<BadgeVariant, "dot">;
  children: string;
}

interface DotBadgeProps {
  variant: "dot";
  accessibilityLabel: string;
}

export function Badge(props: BadgeProps | DotBadgeProps) {
  const chrome = badgeChrome(props.variant);
  if (props.variant === "dot") {
    return (
      <View
        role="status"
        accessibilityLabel={props.accessibilityLabel}
        style={{
          width: 10,
          height: 10,
          borderRadius: radius.full,
          backgroundColor: chrome.backgroundColor,
        }}
      />
    );
  }
  return (
    <View
      role="status"
      style={{
        alignSelf: "flex-start",
        borderRadius: radius.full,
        backgroundColor: chrome.backgroundColor,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.xs,
      }}
    >
      <TypeText role="labelMd" color={chrome.color} tabular={props.variant === "numeric"}>
        {props.children}
      </TypeText>
    </View>
  );
}
