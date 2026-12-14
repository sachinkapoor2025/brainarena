import { colors, radius, spacing } from "@brainarena/ui-tokens";
import { useId } from "react";
import { Modal, View } from "react-native";
import type { DialogTone } from "../styles";
import { dialogChrome } from "../styles";
import { usePrefersReducedMotion } from "../use-reduced-motion";
import { Button } from "./Button";
import { TypeText } from "./TypeText";

export interface ConfirmationDialogProps {
  visible: boolean;
  tone: DialogTone;
  eyebrow: string;
  title: string;
  body: string;
  cancelLabel: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmationDialog({
  visible,
  tone,
  eyebrow,
  title,
  body,
  cancelLabel,
  confirmLabel,
  onCancel,
  onConfirm,
}: ConfirmationDialogProps) {
  const chrome = dialogChrome(tone);
  const reducedMotion = usePrefersReducedMotion();
  const titleId = useId();
  return (
    <Modal
      visible={visible}
      transparent
      animationType={reducedMotion ? "none" : "fade"}
      onRequestClose={onCancel}
    >
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          padding: spacing.xl,
          backgroundColor: "rgba(33, 27, 56, 0.45)",
        }}
      >
        <View
          role="dialog"
          accessibilityLabelledBy={titleId}
          accessibilityViewIsModal
          style={{
            alignSelf: "center",
            width: "100%",
            maxWidth: 480,
            borderRadius: radius["2xl"],
            backgroundColor: colors.surfaceContainerLowest,
            borderWidth: chrome.borderWidth,
            borderColor: chrome.borderColor,
            padding: spacing.xl,
            gap: spacing.md,
          }}
        >
          <TypeText role="labelSm" uppercase color={chrome.eyebrowColor}>
            {eyebrow}
          </TypeText>
          <TypeText nativeID={titleId} role="titleLg" color={chrome.titleColor}>
            {title}
          </TypeText>
          <TypeText role="bodySm" color={colors.onSurfaceVariant}>
            {body}
          </TypeText>
          <View style={{ flexDirection: "row", gap: spacing.sm, paddingTop: spacing.sm }}>
            <Button variant="tertiary" fill onPress={onCancel}>
              {cancelLabel}
            </Button>
            <Button
              variant={tone === "destructive" ? "danger" : "secondary"}
              fill
              onPress={onConfirm}
            >
              {confirmLabel}
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  );
}
