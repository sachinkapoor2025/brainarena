import {
  colors,
  layout,
  listLayoutForWidth,
  navigationPattern,
  spacing,
} from "@brainarena/ui-tokens";
import { useState } from "react";
import type { ReactNode } from "react";
import { ScrollView, View, useWindowDimensions } from "react-native";
import type { DataColumn } from "./DataList";
import type { PlayerDestinationId, QuirkPose } from "../styles";
import { playerDestinations, quirkPoses, unavailableGlyphFont, validationMessage } from "../styles";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { Card } from "./Card";
import { ConfirmationDialog } from "./ConfirmationDialog";
import { DataList } from "./DataList";
import { FeedbackState } from "./FeedbackState";
import { PlayerBottomNav, PlayerNavRail, PlayerSidebar } from "./PlayerNavigation";
import { Quirk } from "./Quirk";
import { StatusIndicator } from "./StatusIndicator";
import { TextField } from "./TextField";
import { Toggle } from "./Toggle";
import { TypeText } from "./TypeText";

interface SampleRow {
  id: string;
  item: string;
  owner: string;
  status: string;
  detail: string;
}

const sampleRows: readonly SampleRow[] = [
  {
    id: "CASE-4091",
    item: "Idea Lab Spam",
    owner: "Marcus Vance",
    status: "REVIEW",
    detail: "Idea Lab Spam · @nova_spark",
  },
  {
    id: "CASE-4092",
    item: "Harassment Report",
    owner: "Unassigned",
    status: "OPEN",
    detail: "Tap to open full-screen case detail",
  },
];

const sampleColumns: readonly DataColumn<SampleRow>[] = [
  { id: "id", header: "ID", flex: 3, font: "mono", render: (row) => row.id },
  { id: "item", header: "Item", flex: 4, render: (row) => row.item },
  { id: "owner", header: "Owner", flex: 3, render: (row) => row.owner },
  {
    id: "status",
    header: "Status",
    flex: 2,
    align: "end",
    font: "mono",
    tone: (row) => (row.status === "OPEN" ? "danger" : "default"),
    render: (row) => row.status,
  },
];

const deleteConfirmation = "DELETE";

export function ComponentShowcase({ fontsReady = true }: { fontsReady?: boolean }) {
  const { width } = useWindowDimensions();
  const [lastPress, setLastPress] = useState("None");
  const [email, setEmail] = useState("ananya@example.com");
  const [confirmation, setConfirmation] = useState("WRONG");
  const [helper, setHelper] = useState(true);
  const [leaderboard, setLeaderboard] = useState(true);
  const [nudge, setNudge] = useState(false);
  const [selectedCard, setSelectedCard] = useState<"mystery" | "mei">("mei");
  const [destination, setDestination] = useState<PlayerDestinationId>("home");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [destructiveOpen, setDestructiveOpen] = useState(false);
  const [retries, setRetries] = useState(0);
  const [pose, setPose] = useState<QuirkPose>("thinking");
  const [placement, setPlacement] = useState<"inline" | "trailing" | "stage">("stage");
  const [selectedRow, setSelectedRow] = useState("CASE-4091");
  const confirmationError = validationMessage(
    confirmation === deleteConfirmation,
    "Please type DELETE exactly to confirm.",
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.surface }}
      contentContainerStyle={{
        padding: layout.phoneMargin,
        gap: spacing["3xl"],
        maxWidth: layout.desktopReference,
        width: "100%",
        alignSelf: "center",
      }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ gap: spacing.sm }}>
        <TypeText role="labelSm" uppercase color={colors.primary}>
          Development preview
        </TypeText>
        <TypeText role="headlineLg" responsive>
          Component showcase
        </TypeText>
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          Shared player components for BrainArena 2.0. This is not a product screen.
        </TypeText>
        {fontsReady ? null : (
          <TypeText role="bodySm" color={colors.error}>
            Design fonts did not load. Text is using the platform fallback.
          </TypeText>
        )}
      </View>

      <Section title="Typography" caption="Display, body, label, and mono roles.">
        <TypeText role="displayLg" responsive>
          THINK. PLAY. EXPLORE.
        </TypeText>
        <TypeText role="bodyLg">
          Bricolage Grotesque for headings, Plus Jakarta Sans for reading, JetBrains Mono for codes.
        </TypeText>
        <TypeText role="labelMd" color={colors.onSurfaceVariant}>
          Daily case · try 2
        </TypeText>
        <TypeText role="monoSm" tabular color={colors.primary}>
          +85
        </TypeText>
      </Section>

      <Section
        title="Buttons"
        caption={`Last press: ${lastPress}. Orange is the single game-key action.`}
      >
        <Button
          variant="primary"
          onPress={() => {
            setLastPress("Play Daily Case");
          }}
        >
          Play Daily Case
        </Button>
        <Button
          variant="primary"
          disabled
          onPress={() => {
            setLastPress("Select Suspect");
          }}
        >
          Select Suspect
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            setLastPress("Explore Zones");
          }}
        >
          Explore Zones
        </Button>
        <Button
          variant="tertiary"
          onPress={() => {
            setLastPress("Replay for Practice");
          }}
        >
          Replay for Practice
        </Button>
        <Button
          variant="icon"
          accessibilityLabel="Go back"
          onPress={() => {
            setLastPress("Go back");
          }}
        >
          ←
        </Button>
        <Button
          variant="withIcon"
          onPress={() => {
            setLastPress("Use Hint");
          }}
        >
          Use Hint (−15)
        </Button>
      </Section>

      <Section title="Badges" caption="Points stay on deep ink. The dot announces new daily cases.">
        <View
          style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.lg, alignItems: "center" }}
        >
          <Badge variant="numeric">+85 PTS</Badge>
          <Badge variant="status">RANKED PLAY</Badge>
          <Badge variant="success">SOLVED</Badge>
          <Badge variant="hint">HINT</Badge>
          <Badge variant="dot" accessibilityLabel="New daily case available" />
        </View>
      </Section>

      <Section title="Cards" caption="Elevated, dark stage, and selectable cards.">
        <Card variant="elevated">
          <TypeText role="titleLg">The Missing Mango Cake</TypeText>
          <TypeText role="bodySm" color={colors.onSurfaceVariant}>
            Mystery Zone · Daily Case
          </TypeText>
          <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
            The bakery&apos;s prize cake vanished at 9:05 pm while rain poured outside.
          </TypeText>
        </Card>
        <Card variant="action">
          <TypeText role="headlineMd" color={colors.onDeepInk}>
            Daily Case #42
          </TypeText>
          <TypeText role="bodySm" color={colors.deepInkMuted}>
            Up to 100 ranking points
          </TypeText>
          <TypeText role="bodyMd" color={colors.deepInkMuted}>
            60 base points + 40 bonus. First wrong answer is free.
          </TypeText>
          <Button
            variant="primary"
            onPress={() => {
              setLastPress("Play Case");
            }}
          >
            Play Case
          </Button>
        </Card>
        <Card
          variant={selectedCard === "mystery" ? "selected" : "interactive"}
          accessibilityLabel="Mystery Zone"
          onPress={() => {
            setSelectedCard("mystery");
          }}
        >
          <TypeText
            role="titleLg"
            color={selectedCard === "mystery" ? colors.onPrimaryContainer : colors.onSurface}
          >
            Mystery Zone
          </TypeText>
          <TypeText role="bodySm" color={colors.primary}>
            12 active cases
          </TypeText>
        </Card>
        <Card
          variant={selectedCard === "mei" ? "selected" : "interactive"}
          accessibilityLabel="Mei Lin"
          onPress={() => {
            setSelectedCard("mei");
          }}
        >
          <TypeText
            role="titleLg"
            color={selectedCard === "mei" ? colors.onPrimaryContainer : colors.onSurface}
          >
            Mei Lin
          </TypeText>
          <TypeText role="bodySm" color={colors.primary}>
            Selected suspect
          </TypeText>
        </Card>
      </Section>

      <Section
        title="Inputs"
        caption="The confirmation field shows an error until the value matches."
      >
        <TextField
          label="Email (Always Private)"
          value={email}
          onChangeText={setEmail}
          hint="Used for sign-in and mandatory verification only."
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <TextField
          label="Confirmation Input (Error)"
          value={confirmation}
          onChangeText={setConfirmation}
          error={confirmationError}
          technical
        />
      </Section>

      <Section title="Toggles" caption="Profile and helper switches. They do not change gameplay.">
        <Toggle
          variant="standard"
          value={helper}
          onValueChange={setHelper}
          accessibilityLabel="Enable AI helper"
        />
        <Toggle
          variant="label"
          value={leaderboard}
          onValueChange={setLeaderboard}
          accessibilityLabel="Show on World Leaderboard"
          label="Show on World Leaderboard"
        />
        <Toggle
          variant="description"
          value={nudge}
          onValueChange={setNudge}
          accessibilityLabel="Quirk Nudge Mode"
          label="Quirk Nudge Mode"
          description="Asks guiding questions without revealing answers or costing bonus points."
        />
      </Section>

      <Section
        title="Dialogs"
        caption="Sample copy from the component sheet. These buttons only close the dialog."
      >
        <Button
          variant="secondary"
          onPress={() => {
            setConfirmOpen(true);
          }}
        >
          Open confirm dialog
        </Button>
        <Button
          variant="danger"
          onPress={() => {
            setDestructiveOpen(true);
          }}
        >
          Open destructive dialog
        </Button>
        <ConfirmationDialog
          visible={confirmOpen}
          tone="confirm"
          eyebrow="Confirm action"
          title="Transfer Guest Progress?"
          body="Eligible guest points (+185) will merge once into your verified account. Duplicate rewards are prevented."
          cancelLabel="Cancel"
          confirmLabel="Confirm Transfer"
          onCancel={() => {
            setConfirmOpen(false);
          }}
          onConfirm={() => {
            setConfirmOpen(false);
            setLastPress("Confirm dialog closed");
          }}
        />
        <ConfirmationDialog
          visible={destructiveOpen}
          tone="destructive"
          eyebrow="Destructive action"
          title="Revoke Selected Device?"
          body="Desktop Web · Chrome will be signed out immediately. Your current device stays active."
          cancelLabel="Keep Session"
          confirmLabel="Confirm Revoke"
          onCancel={() => {
            setDestructiveOpen(false);
          }}
          onConfirm={() => {
            setDestructiveOpen(false);
            setLastPress("Destructive dialog closed");
          }}
        />
      </Section>

      <Section
        title="Feedback"
        caption="Empty, loading, success, and error. Retry only updates this preview."
      >
        <FeedbackState
          kind="empty"
          eyebrow="Empty state"
          title="You're All Caught Up"
          message="No unread notifications or pending items right now."
        />
        <FeedbackState
          kind="loading"
          eyebrow="Loading state"
          title="Syncing Ledger..."
          message="Fetching latest records safely."
        />
        <FeedbackState
          kind="success"
          eyebrow="Success state"
          title="Action Completed"
          message="Changes saved and recorded in the ledger."
        />
        <FeedbackState
          kind="error"
          eyebrow="Error state"
          title="Request Failed"
          message={`Temporary error. Safe to retry. Retries: ${String(retries)}.`}
          onRetry={() => {
            setRetries((count) => count + 1);
          }}
        />
      </Section>

      <Section title="Status" caption="Semantic chips from the status sticker.">
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.md }}>
          <StatusIndicator tone="healthy" label="HEALTHY / COMPLETED / PUBLISHED" />
          <StatusIndicator tone="active" label="APPROVED / PROCESSING / UNDER_REVIEW" />
          <StatusIndicator tone="pending" label="PENDING / SLA AT RISK" />
          <StatusIndicator tone="failed" label="FAILED / BLOCKED / PERMANENT" />
          <StatusIndicator tone="closed" label="ARCHIVED / CLOSED / EXPIRED" />
        </View>
      </Section>

      <Section
        title="Lists"
        caption={`This width uses ${listLayoutForWidth(width)}. Both layouts are shown so the variants stay visible.`}
      >
        <TypeText role="labelSm" uppercase color={colors.onSurfaceVariant}>
          Table
        </TypeText>
        <DataList
          accessibilityLabel="Sample case table"
          layout="table"
          columns={sampleColumns}
          rows={sampleRows}
          getRowId={(row) => row.id}
          title={(row) => row.detail}
          supporting={() => "Sample row from the component sheet"}
          selectedId={selectedRow}
          onPressRow={(row) => {
            setSelectedRow(row.id);
          }}
        />
        <TypeText role="labelSm" uppercase color={colors.onSurfaceVariant}>
          Cards
        </TypeText>
        <DataList
          accessibilityLabel="Sample case cards"
          layout="cards"
          columns={sampleColumns}
          rows={sampleRows}
          getRowId={(row) => row.id}
          title={(row) => row.detail}
          supporting={() => "Sample row from the component sheet"}
          selectedId={selectedRow}
          onPressRow={(row) => {
            setSelectedRow(row.id);
          }}
        />
      </Section>

      <Section
        title="Navigation"
        caption={`This width selects ${navigationPattern(width)}. These controls only change the preview selection: ${destinationLabel(destination)}. ${unavailableGlyphFont.reason}`}
      >
        <PlayerBottomNav selectedId={destination} onSelect={setDestination} />
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.lg, maxWidth: "100%" }}>
          <PlayerNavRail selectedId={destination} onSelect={setDestination} />
          <PlayerSidebar selectedId={destination} onSelect={setDestination} />
        </View>
      </Section>

      <Section
        title="Quirk"
        caption="Owned drawings extracted from the export. Celebrating and cheering poses were not available as image files."
      >
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
          {quirkPoses.map((item) => (
            <Button
              key={item}
              variant={pose === item ? "secondary" : "tertiary"}
              onPress={() => {
                setPose(item);
              }}
            >
              {item}
            </Button>
          ))}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
          {(["inline", "trailing", "stage"] as const).map((item) => (
            <Button
              key={item}
              variant={placement === item ? "secondary" : "tertiary"}
              onPress={() => {
                setPlacement(item);
              }}
            >
              {item}
            </Button>
          ))}
        </View>
        <Quirk pose={pose} placement={placement} size={160} accessibilityLabel={`Quirk ${pose}`} />
      </Section>
    </ScrollView>
  );
}

function Section({
  title,
  caption,
  children,
}: {
  title: string;
  caption: string;
  children: ReactNode;
}) {
  return (
    <View style={{ gap: spacing.md, maxWidth: "100%" }}>
      <TypeText role="headlineMd">{title}</TypeText>
      <TypeText role="bodySm" color={colors.onSurfaceVariant}>
        {caption}
      </TypeText>
      {children}
    </View>
  );
}

function destinationLabel(id: PlayerDestinationId): string {
  return playerDestinations.find((item) => item.id === id)?.label ?? id;
}
