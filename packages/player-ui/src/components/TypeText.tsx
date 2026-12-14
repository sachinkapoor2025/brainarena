import { colors, resolveTypeRole, typeScale } from "@brainarena/ui-tokens";
import type { TypeRole } from "@brainarena/ui-tokens";
import type { ReactNode } from "react";
import { Text, useWindowDimensions } from "react-native";
import type { AccessibilityRole, TextStyle } from "react-native";

export interface TypeTextProps {
  role: TypeRole;
  children: ReactNode;
  color?: string;
  tabular?: boolean;
  uppercase?: boolean;
  responsive?: boolean;
  accessible?: boolean;
  accessibilityRole?: AccessibilityRole;
  nativeID?: string;
}

export function TypeText({
  role,
  children,
  color = colors.onSurface,
  tabular = false,
  uppercase = false,
  responsive = false,
  accessible = true,
  accessibilityRole,
  nativeID,
}: TypeTextProps) {
  const { width } = useWindowDimensions();
  const resolved = resolveTypeRole(role, width, responsive);
  const token = typeScale[resolved];
  const style: TextStyle = {
    fontFamily: token.fontFamily,
    fontSize: token.fontSize,
    lineHeight: token.lineHeight,
    letterSpacing: token.letterSpacing,
    color,
    textTransform: uppercase ? "uppercase" : token.textTransform,
    fontVariant: tabular || token.tabularFigures ? ["tabular-nums"] : undefined,
  };
  const heading =
    accessibilityRole ??
    (resolved.startsWith("display") || resolved.startsWith("headline") ? "header" : undefined);
  return (
    <Text
      nativeID={nativeID}
      accessible={accessible}
      accessibilityRole={heading}
      importantForAccessibility={accessible ? "auto" : "no"}
      style={style}
    >
      {children}
    </Text>
  );
}
