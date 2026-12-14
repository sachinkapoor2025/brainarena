import { colors, layout, radius, spacing, typeScale } from "@brainarena/ui-tokens";
import { useId } from "react";
import { TextInput, View } from "react-native";
import type { TextInputProps } from "react-native";
import { fieldChrome } from "../styles";
import { useFocusState } from "../use-focus-state";
import { TypeText } from "./TypeText";

export interface TextFieldProps {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  hint?: string;
  error?: string;
  technical?: boolean;
  keyboardType?: TextInputProps["keyboardType"];
  autoCapitalize?: TextInputProps["autoCapitalize"];
  autoCorrect?: boolean;
  secureTextEntry?: boolean;
}

export function TextField({
  label,
  value,
  onChangeText,
  hint,
  error,
  technical = false,
  keyboardType = "default",
  autoCapitalize = "sentences",
  autoCorrect = true,
  secureTextEntry = false,
}: TextFieldProps) {
  const invalid = error !== undefined && error.length > 0;
  const chrome = fieldChrome(invalid, technical || invalid);
  const focus = useFocusState();
  const labelId = useId();
  const messageId = useId();
  const message = invalid ? error : hint;
  const inputRole = typeScale[technical || invalid ? "monoSm" : "bodyMd"];
  return (
    <View style={{ gap: spacing.xs, alignSelf: "stretch", maxWidth: "100%" }}>
      <TypeText
        nativeID={labelId}
        role="labelSm"
        uppercase
        color={invalid ? colors.error : colors.onSurfaceVariant}
      >
        {label}
      </TypeText>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType}
        autoCapitalize={technical ? "characters" : autoCapitalize}
        autoCorrect={technical ? false : autoCorrect}
        secureTextEntry={secureTextEntry}
        accessibilityLabel={label}
        accessibilityLabelledBy={labelId}
        accessibilityHint={message}
        onFocus={focus.onFocus}
        onBlur={focus.onBlur}
        style={{
          minHeight: layout.touchTarget,
          borderRadius: radius.xl,
          borderWidth: focus.focused ? 2 : chrome.borderWidth,
          borderColor: focus.focused && !invalid ? colors.tertiary : chrome.borderColor,
          backgroundColor: chrome.backgroundColor,
          paddingHorizontal: spacing.md,
          color: colors.onSurface,
          fontFamily: inputRole.fontFamily,
          fontSize: inputRole.fontSize,
          lineHeight: inputRole.lineHeight,
        }}
      />
      {message === undefined ? null : (
        <View accessibilityLiveRegion={invalid ? "polite" : "none"}>
          <TypeText nativeID={messageId} role="bodySm" color={chrome.messageColor}>
            {message}
          </TypeText>
        </View>
      )}
    </View>
  );
}
