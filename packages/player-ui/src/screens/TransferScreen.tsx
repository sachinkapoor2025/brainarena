import { colors, radius, spacing } from "@brainarena/ui-tokens";
import type { NavigationPattern } from "@brainarena/ui-tokens";
import type { ReactNode } from "react";
import { useState } from "react";
import { View } from "react-native";
import type {
  GuestMergeData,
  PlayerAuthClient,
  PlayerAuthResult,
} from "../auth/player-auth-client";
import { Button } from "../components/Button";
import { Quirk } from "../components/Quirk";
import { TypeText } from "../components/TypeText";
import { guestMergeSentence, transferConfirmResult } from "./entry-validation";
import { playerJourney } from "./journey";
import { transferPreview } from "./preview-content";
import { PreviewNotice } from "./PreviewNotice";
import { transferArrangement } from "./screen-layout";
import { SegmentTabs } from "./SegmentTabs";

const transferTabs = [
  { id: "confirm", label: "Confirm" },
  { id: "states", label: "States" },
  { id: "edge", label: "Edge cases" },
] as const;

type TransferTab = (typeof transferTabs)[number]["id"];

export function TransferScreen({
  pattern,
  onNavigate,
  auth,
}: {
  pattern: NavigationPattern;
  onNavigate: (path: string) => void;
  auth?: PlayerAuthClient;
}) {
  const arrangement = transferArrangement(pattern);
  const [tab, setTab] = useState<TransferTab>("confirm");
  const prior = auth?.lastMerge() ?? null;
  const [notice, setNotice] = useState<string | null>(prior === null ? null : mergeNotice(prior));
  const [tone, setTone] = useState<"preview" | "success" | "error">(
    prior === null ? "preview" : prior.ok ? "success" : "error",
  );
  const [pending, setPending] = useState(false);
  const showConfirm = arrangement === "stack" || tab === "confirm";
  async function submitTransfer(): Promise<void> {
    if (auth === undefined) {
      return;
    }
    setPending(true);
    const merged = await auth.mergeGuest();
    setPending(false);
    setTone(merged.ok ? "success" : "error");
    setNotice(mergeNotice(merged));
  }
  const showStates = arrangement === "stack" || tab === "states";
  const showEdge = arrangement === "stack" || tab === "edge";
  return (
    <View style={{ gap: spacing["2xl"], maxWidth: "100%" }}>
      <View style={{ gap: spacing.sm }}>
        <TypeText role="labelSm" uppercase color={colors.primary}>
          Idempotent server merge
        </TypeText>
        <TypeText role="headlineLg" responsive>
          Guest Progress Transfer
        </TypeText>
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          {auth === undefined
            ? transferPreview.explanation
            : "Idempotent merge prevents duplicate points. Confirming again does not add them a second time."}
        </TypeText>
      </View>
      {auth === undefined ? (
        <PreviewNotice message={transferPreview.notice} />
      ) : (
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          Guest progress merges once into the signed-in player. The server assigns that player.
        </TypeText>
      )}
      <Quirk
        pose="welcome"
        placement="inline"
        size={96}
        accessibilityLabel="Quirk saving guest progress"
      />
      {arrangement === "tabs" ? (
        <SegmentTabs
          label="Transfer sections"
          tabs={transferTabs}
          selected={tab}
          onSelect={setTab}
        />
      ) : null}
      <View
        style={{
          flexDirection: arrangement === "stack" ? "row" : "column",
          flexWrap: "wrap",
          alignItems: "flex-start",
          gap: spacing.lg,
          maxWidth: "100%",
        }}
      >
        {showConfirm ? (
          <Panel>
            <TypeText role="labelSm" uppercase color={colors.primary}>
              {transferPreview.eyebrow}
            </TypeText>
            <TypeText role="titleLg">
              {auth === undefined ? transferPreview.ready : "Server merge"}
            </TypeText>
            {auth === undefined
              ? transferPreview.challenges.map((challenge) => (
                  <View key={challenge.title} style={{ gap: spacing.xs }}>
                    <TypeText role="titleMd">{challenge.title}</TypeText>
                    <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
                      {challenge.points}
                    </TypeText>
                  </View>
                ))
              : null}
            {auth !== undefined && prior !== null && prior.ok ? (
              <View style={{ gap: spacing.xs }}>
                <TypeText role="bodyMd">{`Points added ${String(prior.data.pointsApplied)}`}</TypeText>
                <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
                  {`Guest points ${String(prior.data.points)}`}
                </TypeText>
                <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
                  {prior.data.achievementIds.length === 0
                    ? "No achievements."
                    : prior.data.achievementIds.join(", ")}
                </TypeText>
              </View>
            ) : null}
            {auth === undefined ? (
              <TypeText role="bodySm" color={colors.onSurfaceVariant}>
                {transferPreview.blocked} — blocked in the sample ledger.
              </TypeText>
            ) : null}
            {notice === null ? null : tone === "preview" ? (
              <PreviewNotice message={notice} />
            ) : (
              <TypeText role="bodySm" color={tone === "error" ? colors.error : colors.primary}>
                {notice}
              </TypeText>
            )}
            <Button
              variant="primary"
              fill
              disabled={pending}
              onPress={() => {
                if (auth === undefined) {
                  const result = transferConfirmResult();
                  setTone("preview");
                  setNotice(result.notice);
                  return;
                }
                void submitTransfer();
              }}
            >
              {pending ? "Transferring" : "Confirm and Transfer Progress"}
            </Button>
            <Button
              variant="tertiary"
              onPress={() => {
                onNavigate(auth === undefined ? playerJourney.guestEntry : playerJourney.home);
              }}
            >
              {auth === undefined ? "Back to guest entry" : "View account progress"}
            </Button>
          </Panel>
        ) : null}
        {auth === undefined && (showStates || showEdge) ? (
          <View
            style={{ flexGrow: 1, flexShrink: 1, flexBasis: 260, minWidth: 0, gap: spacing.md }}
          >
            {(showStates
              ? transferPreview.states.filter((state) => state.group === "states")
              : []
            ).map((state) => (
              <StateCard key={state.id} title={state.title} body={state.body} label={state.label} />
            ))}
            {(showEdge ? transferPreview.states.filter((state) => state.group === "edge") : []).map(
              (state) => (
                <StateCard
                  key={state.id}
                  title={state.title}
                  body={state.body}
                  label={state.label}
                />
              ),
            )}
          </View>
        ) : null}
      </View>
    </View>
  );
}

function mergeNotice(result: PlayerAuthResult<GuestMergeData>): string {
  if (!result.ok) {
    return result.message;
  }
  return guestMergeSentence(result.data);
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <View
      style={{
        flexGrow: 1,
        flexShrink: 1,
        flexBasis: 280,
        minWidth: 0,
        gap: spacing.md,
        borderRadius: radius.xl,
        backgroundColor: colors.surfaceContainerLowest,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        padding: spacing.lg,
      }}
    >
      {children}
    </View>
  );
}

function StateCard({ title, body, label }: { title: string; body: string; label: string }) {
  return (
    <View
      style={{
        gap: spacing.xs,
        borderRadius: radius.lg,
        backgroundColor: colors.surfaceContainerLow,
        padding: spacing.lg,
      }}
    >
      <TypeText role="labelSm" uppercase color={colors.primary}>
        Preview state · {label}
      </TypeText>
      <TypeText role="titleMd">{title}</TypeText>
      <TypeText role="bodySm" color={colors.onSurfaceVariant}>
        {body}
      </TypeText>
    </View>
  );
}
