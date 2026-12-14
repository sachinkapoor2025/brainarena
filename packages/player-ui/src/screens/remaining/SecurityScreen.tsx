import { colors, spacing } from "@brainarena/ui-tokens";
import type { NavigationPattern } from "@brainarena/ui-tokens";
import { useState } from "react";
import { View } from "react-native";
import { Button } from "../../components/Button";
import { ConfirmationDialog } from "../../components/ConfirmationDialog";
import { TextField } from "../../components/TextField";
import { TypeText } from "../../components/TypeText";
import { homeArrangement } from "../screen-layout";
import { PreviewNotice } from "../PreviewNotice";
import { previewDevices, previewPasswordChange, previewRevoke } from "./security-preview";

export function SecurityScreen({ pattern }: { pattern: NavigationPattern }) {
  const arrangement = homeArrangement(pattern);
  const devices = previewDevices(arrangement);
  const [confirming, setConfirming] = useState<"one" | "others" | null>(null);
  const [revokeMessage, setRevokeMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState(false);
  const [expired, setExpired] = useState(false);
  const [nextPassword, setNextPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const current = devices.find((device) => device.current);
  const other = devices.find((device) => !device.current);
  return (
    <View style={{ gap: spacing.xl, maxWidth: "100%" }}>
      <PreviewNotice message="Development preview devices. Not active sessions. Revoke and password actions do not leave this screen." />
      <View style={{ gap: spacing.sm }}>
        <TypeText role="headlineLg" responsive>
          Security & Devices
        </TypeText>
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          {String(devices.length)} sample sessions. Security mail in the design ignores quiet hours.
          No mail is sent here.
        </TypeText>
      </View>
      <View style={{ gap: spacing.md }}>
        {devices.map((device) => (
          <View key={device.id} style={{ gap: spacing.xs, maxWidth: "100%" }}>
            <TypeText role="labelSm" uppercase color={colors.primary}>
              {device.current ? "Current device" : "Other device"}
            </TypeText>
            <TypeText role="titleLg">{device.name}</TypeText>
            <TypeText role="bodySm" color={colors.onSurfaceVariant}>
              {device.detail}
            </TypeText>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        <Button
          variant="danger"
          onPress={() => {
            setConfirming("one");
          }}
        >
          Revoke selected
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            setConfirming("others");
          }}
        >
          Log out all other devices
        </Button>
      </View>
      <ConfirmationDialog
        visible={confirming !== null}
        tone="destructive"
        eyebrow="Preview only"
        title={
          confirming === "others"
            ? "Log out other preview devices"
            : `Revoke ${other?.name ?? "device"}`
        }
        body={
          confirming === "others"
            ? "This does not end any session."
            : `${current?.name ?? "The current device"} stays listed. No token is revoked.`
        }
        cancelLabel="Cancel"
        confirmLabel="Confirm revoke"
        onCancel={() => {
          setConfirming(null);
        }}
        onConfirm={() => {
          const action = confirming === "others" ? "others" : "one";
          setRevokeMessage(previewRevoke(action).message);
          setFailure(false);
          setConfirming(null);
        }}
      />
      {revokeMessage !== null ? <TypeText role="bodyMd">{revokeMessage}</TypeText> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        <Button
          variant="tertiary"
          onPress={() => {
            setFailure(true);
            setExpired(false);
          }}
        >
          Preview revocation failure
        </Button>
        <Button
          variant="tertiary"
          onPress={() => {
            setExpired(true);
            setFailure(false);
          }}
        >
          Preview session expired
        </Button>
      </View>
      {failure ? (
        <TypeText role="bodyMd" color={colors.error}>
          Sample failure: network timeout while revoking a session. Please retry. No request was
          sent.
        </TypeText>
      ) : null}
      {expired ? (
        <TypeText role="bodyMd" color={colors.error}>
          Sample expiry: 30-day inactivity / 90-day absolute limit. This account was not signed out.
        </TypeText>
      ) : null}
      <View style={{ gap: spacing.sm, maxWidth: 480 }}>
        <TypeText role="titleLg">Change password</TypeText>
        <TextField
          label="New password"
          value={nextPassword}
          onChangeText={setNextPassword}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
        />
        <TextField
          label="Confirm password"
          value={confirmPassword}
          onChangeText={setConfirmPassword}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Button
          variant="primary"
          onPress={() => {
            setPasswordMessage(previewPasswordChange(nextPassword, confirmPassword).message);
          }}
        >
          Update password
        </Button>
        {passwordMessage !== null ? <TypeText role="bodyMd">{passwordMessage}</TypeText> : null}
      </View>
    </View>
  );
}
