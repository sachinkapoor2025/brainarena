import { colors, spacing } from "@brainarena/ui-tokens";
import { useState } from "react";
import { View } from "react-native";
import { Button } from "../../components/Button";
import { TextField } from "../../components/TextField";
import { TypeText } from "../../components/TypeText";
import { PreviewNotice } from "../PreviewNotice";
import { SegmentTabs } from "../SegmentTabs";
import {
  cancelDeletionPreview,
  requestDeletionPreview,
  sampleGraceDate,
  viewDeletionPhase,
} from "./deletion-preview";
import type { DeletionPhase } from "./deletion-preview";

export function DeletionScreen() {
  const [phase, setPhase] = useState<DeletionPhase>("request");
  const [phrase, setPhrase] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const viewed = viewDeletionPhase(phase);
  return (
    <View style={{ gap: spacing.xl, maxWidth: "100%" }}>
      <PreviewNotice message="Deletion confirmation preview. No account or user data is deleted." />
      <View style={{ gap: spacing.sm }}>
        <TypeText role="headlineLg" responsive>
          Account Deletion
        </TypeText>
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          What the design says deletion removes: public profile and leaderboard visibility, active
          sessions when finalized, and eligible data under retention rules.
        </TypeText>
      </View>
      <SegmentTabs
        label="Deletion preview"
        tabs={[
          { id: "request", label: "1. Request" },
          { id: "pending", label: "2. Grace" },
          { id: "cancelled", label: "Cancelled" },
          { id: "expired", label: "Expired" },
          { id: "unavailable", label: "Unavailable" },
        ]}
        selected={phase}
        onSelect={(next) => {
          setPhase(next);
          setMessage(
            viewDeletionPhase(next).deleted
              ? null
              : "Preview state only. The account is still here.",
          );
        }}
      />
      {phase === "request" ? (
        <View style={{ gap: spacing.md, maxWidth: 480 }}>
          <TextField
            label="Type DELETE"
            value={phrase}
            onChangeText={setPhrase}
            technical
            hint="Type DELETE to preview the request."
            error={message !== null && phrase !== "DELETE" ? message : undefined}
          />
          <TextField
            label="Re-authentication password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            hint="Not checked against an account."
          />
          <Button
            variant="danger"
            onPress={() => {
              const result = requestDeletionPreview({ phrase, password });
              setMessage(result.message);
              if (result.ok) {
                setPhase(result.phase);
              }
            }}
          >
            Submit deletion request
          </Button>
        </View>
      ) : null}
      {phase === "pending" ? (
        <View style={{ gap: spacing.md, maxWidth: 640 }}>
          <TypeText role="labelSm" uppercase color={colors.error}>
            Pending deletion · sample grace window
          </TypeText>
          <TypeText role="titleLg">Scheduled final date: {sampleGraceDate}</TypeText>
          <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
            The grace period on the artboard is system-configured. Cancel anytime before it ends.
            This date was not scheduled.
          </TypeText>
          <Button
            variant="secondary"
            onPress={() => {
              const result = cancelDeletionPreview();
              setPhase(result.phase);
              setMessage(result.message);
            }}
          >
            Cancel deletion & keep account
          </Button>
        </View>
      ) : null}
      {phase === "cancelled" ? (
        <TypeText role="bodyMd">
          Cancellation confirmed in this preview. Profile and leaderboard visibility were not
          changed.
        </TypeText>
      ) : null}
      {phase === "expired" ? (
        <TypeText role="bodyMd">
          Sample: grace period expired and final deletion completed. No profile was removed and no
          data was anonymised.
        </TypeText>
      ) : null}
      {phase === "unavailable" ? (
        <TypeText role="bodyMd">
          Sample: this account is no longer available and tokens were revoked. No session was ended.
        </TypeText>
      ) : null}
      {message !== null ? <TypeText role="bodyMd">{message}</TypeText> : null}
      <TypeText role="bodySm" color={colors.onSurfaceVariant}>
        Account removed: {viewed.accountRemoved ? "yes" : "no"}.
      </TypeText>
    </View>
  );
}
