import { colors, spacing } from "@brainarena/ui-tokens";
import { useState } from "react";
import { View } from "react-native";
import { Button } from "../../components/Button";
import { TextField } from "../../components/TextField";
import { TypeText } from "../../components/TypeText";
import { PreviewNotice } from "../PreviewNotice";
import { SegmentTabs } from "../SegmentTabs";
import {
  reportReasons,
  reportTargets,
  sampleReportStatus,
  submitAppealPreview,
  submitReportPreview,
} from "./report-preview";
import type { PreviewAttachment, ReportReason, ReportTarget } from "./report-preview";

type ReportStep = "report" | "decision" | "appeal";

export function ReportsScreen() {
  const [step, setStep] = useState<ReportStep>("report");
  const [target, setTarget] = useState<ReportTarget | null>(null);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [explanation, setExplanation] = useState("");
  const [reportMessage, setReportMessage] = useState<string | null>(null);
  const [reportErrors, setReportErrors] = useState<readonly string[]>([]);
  const [appealText, setAppealText] = useState("");
  const [attachment, setAttachment] = useState<PreviewAttachment | null>(null);
  const [appealMessage, setAppealMessage] = useState<string | null>(null);
  const [appealErrors, setAppealErrors] = useState<readonly string[]>([]);
  return (
    <View style={{ gap: spacing.xl, maxWidth: "100%" }}>
      <PreviewNotice message="Report and appeal previews. Nothing is sent to moderation, and no outcome is promised." />
      <View style={{ gap: spacing.sm }}>
        <TypeText role="labelSm" uppercase color={colors.primary}>
          72-hour review note · sample only
        </TypeText>
        <TypeText role="headlineLg" responsive>
          Report & Appeal
        </TypeText>
      </View>
      <SegmentTabs
        label="Report steps"
        tabs={[
          { id: "report", label: "1. Report" },
          { id: "decision", label: "2. Decision" },
          { id: "appeal", label: "3. Appeal" },
        ]}
        selected={step}
        onSelect={setStep}
      />
      {step === "report" ? (
        <View style={{ gap: spacing.md, maxWidth: 640 }}>
          <SegmentTabs
            label="What to report"
            tabs={reportTargets}
            selected={target ?? "unset"}
            onSelect={(id) => {
              if (id !== "unset") {
                setTarget(id);
              }
            }}
          />
          <TypeText role="bodySm" color={colors.onSurfaceVariant}>
            {target === null
              ? "Choose a target before submitting."
              : "Target selected for this preview."}
          </TypeText>
          <SegmentTabs
            label="Report reason"
            tabs={reportReasons}
            selected={reason ?? "unset"}
            onSelect={(id) => {
              if (id !== "unset") {
                setReason(id);
              }
            }}
          />
          <TextField
            label="Optional explanation"
            value={explanation}
            onChangeText={setExplanation}
            hint="Optional. A sample line in the artboard mentions spam links in Idea Lab."
          />
          <Button
            variant="primary"
            onPress={() => {
              const result = submitReportPreview({ target, reason, explanation });
              setReportErrors(result.errors);
              setReportMessage(result.ok ? result.message : null);
            }}
          >
            Review & Submit Report
          </Button>
          {reportErrors.map((error) => (
            <TypeText key={error} role="bodySm" color={colors.error}>
              {error}
            </TypeText>
          ))}
          {reportMessage !== null ? <TypeText role="bodyMd">{reportMessage}</TypeText> : null}
        </View>
      ) : null}
      {step === "decision" ? (
        <View style={{ gap: spacing.sm, maxWidth: 640 }}>
          <TypeText role="titleLg">{sampleReportStatus.reference}</TypeText>
          <TypeText role="bodyMd">
            Sample status: OPEN. {sampleReportStatus.caseReference}: 24h restriction sample,
            eligible for one appeal.
          </TypeText>
          <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
            {sampleReportStatus.notice}
          </TypeText>
        </View>
      ) : null}
      {step === "appeal" ? (
        <View style={{ gap: spacing.md, maxWidth: 640 }}>
          <TextField
            label="Appeal explanation"
            value={appealText}
            onChangeText={setAppealText}
            hint="One appeal in the design. A different moderator would review it. No review starts here."
          />
          <TypeText role="bodySm" color={colors.onSurfaceVariant}>
            Attachments: max 3 · 5 MB each · JPEG, PNG, WebP, PDF.
          </TypeText>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
            <Button
              variant="tertiary"
              onPress={() => {
                setAttachment({ name: "note.pdf", type: "application/pdf", bytes: 120_000 });
              }}
            >
              Add sample PDF
            </Button>
            <Button
              variant="tertiary"
              onPress={() => {
                setAttachment({
                  name: "huge.pdf",
                  type: "application/pdf",
                  bytes: 6 * 1024 * 1024,
                });
              }}
            >
              Add oversize file
            </Button>
            <Button
              variant="tertiary"
              onPress={() => {
                setAttachment({ name: "clip.gif", type: "image/gif", bytes: 20_000 });
              }}
            >
              Add unsupported type
            </Button>
          </View>
          {attachment !== null ? (
            <TypeText role="bodySm">
              {attachment.name} · {String(attachment.bytes)} bytes
            </TypeText>
          ) : null}
          <Button
            variant="primary"
            onPress={() => {
              const result = submitAppealPreview({
                explanation: appealText,
                attachments: attachment === null ? [] : [attachment],
              });
              setAppealErrors(result.errors);
              setAppealMessage(result.ok ? result.message : null);
            }}
          >
            Submit Appeal
          </Button>
          {appealErrors.map((error) => (
            <TypeText key={error} role="bodySm" color={colors.error}>
              {error}
            </TypeText>
          ))}
          {appealMessage !== null ? <TypeText role="bodyMd">{appealMessage}</TypeText> : null}
        </View>
      ) : null}
    </View>
  );
}
