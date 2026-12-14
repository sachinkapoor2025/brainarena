import { colors, layout, radius, spacing } from "@brainarena/ui-tokens";
import type { NavigationPattern } from "@brainarena/ui-tokens";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Button } from "../../components/Button";
import { FeedbackState } from "../../components/FeedbackState";
import { Quirk } from "../../components/Quirk";
import { TypeText } from "../../components/TypeText";
import { focusRing } from "../../styles";
import type { QuirkPose } from "../../styles";
import { useFocusState } from "../../use-focus-state";
import { PreviewNotice } from "../PreviewNotice";
import { challengeArrangement } from "../screen-layout";
import { previewChallengeLibrary } from "./preview-challenge";
import type { PreviewChallenge, PreviewSuspect } from "./preview-challenge";
import { completionNavigation, previewScore } from "./scoring-preview";
import type { ScorePreview } from "./scoring-preview";
import { useChallengeSession } from "./session";
import type { GameplayState } from "./gameplay-state";

export function ChallengeExperience({
  pattern,
  onNavigate,
}: {
  pattern: NavigationPattern;
  onNavigate: (path: string) => void;
}) {
  const session = useChallengeSession();
  if (session === null || session.challenge === null) {
    return (
      <FeedbackState
        kind="error"
        eyebrow="Development preview"
        title="Case not in this preview"
        message="This development library only includes The Missing Mango Cake. It is not the live challenge catalogue."
        onRetry={() => {
          onNavigate(completionNavigation("zones").path);
        }}
        retryLabel="Back to zones"
      />
    );
  }
  const arrangement = challengeArrangement(pattern);
  const score = visibleScore(session.state);
  const showPhoneHints =
    arrangement === "phone" &&
    session.state.hintsOpen &&
    session.state.phase !== "completed" &&
    session.state.phase !== "revealed";
  return (
    <View style={{ gap: spacing.lg, maxWidth: "100%" }}>
      <PreviewNotice message={previewChallengeLibrary.notice} />
      <View
        style={{
          flexDirection: arrangement === "tablet" ? "row" : "column",
          flexWrap: "wrap",
          gap: spacing.lg,
          maxWidth: "100%",
        }}
      >
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 280, minWidth: 0, gap: spacing.lg }}>
          {showPhoneHints ? (
            <HintLedger showCaseBack />
          ) : (
            <CaseColumn
              challenge={session.challenge}
              state={session.state}
              score={score}
              arrangement={arrangement}
              onNavigate={onNavigate}
            />
          )}
        </View>
        {arrangement === "tablet" && session.state.phase !== "completed" ? (
          <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 240, minWidth: 0 }}>
            <HintLedger showCaseBack={false} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function ChallengeDesktopPanel() {
  const session = useChallengeSession();
  if (session === null || session.challenge === null || session.state.phase === "completed") {
    return null;
  }
  const pose = panelPose(session.state);
  return (
    <View
      style={{
        width: 320,
        maxWidth: "34%",
        flexShrink: 1,
        minWidth: 0,
        borderLeftWidth: 1,
        borderLeftColor: colors.outlineVariant,
        padding: spacing["2xl"],
        gap: spacing.lg,
        backgroundColor: colors.surfaceContainerLow,
      }}
    >
      <Quirk pose={pose.pose} placement="stage" size={120} accessibilityLabel={pose.label} />
      <HintLedger showCaseBack={false} />
    </View>
  );
}

function CaseColumn({
  challenge,
  state,
  score,
  arrangement,
  onNavigate,
}: {
  challenge: PreviewChallenge;
  state: GameplayState;
  score: ScorePreview;
  arrangement: "phone" | "tablet" | "desktop";
  onNavigate: (path: string) => void;
}) {
  if (state.phase === "completed") {
    return <CompletionView score={score} challenge={challenge} onNavigate={onNavigate} />;
  }
  if (state.phase === "revealed") {
    return <RevealView challenge={challenge} arrangement={arrangement} onNavigate={onNavigate} />;
  }
  if (state.phase === "incorrect") {
    return (
      <IncorrectView challenge={challenge} state={state} score={score} arrangement={arrangement} />
    );
  }
  return <PlayView challenge={challenge} state={state} score={score} arrangement={arrangement} />;
}

function PlayView({
  challenge,
  state,
  score,
  arrangement,
}: {
  challenge: PreviewChallenge;
  state: GameplayState;
  score: ScorePreview;
  arrangement: "phone" | "tablet" | "desktop";
}) {
  const session = useChallengeSession();
  const selected = challenge.suspects.find((suspect) => suspect.id === state.selectedId);
  return (
    <View style={{ gap: spacing.lg, maxWidth: "100%" }}>
      <PlayHeader challenge={challenge} state={state} score={score} arrangement={arrangement} />
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {arrangement === "phone" ? challenge.brief : challenge.wideBrief}
      </TypeText>
      <TypeText role="labelSm" uppercase color={colors.primary}>
        Choose a suspect
      </TypeText>
      {challenge.suspects.map((suspect) => (
        <SuspectChoice
          key={suspect.id}
          suspect={suspect}
          state={state}
          onSelect={() => {
            session?.dispatch({ type: "select", suspectId: suspect.id });
          }}
        />
      ))}
      {arrangement !== "phone" && selected !== undefined ? (
        <TypeText role="bodySm" color={colors.onSurfaceVariant}>
          Press Enter to Accuse
        </TypeText>
      ) : null}
      <Button
        variant="primary"
        fill
        disabled={selected === undefined || state.submissionLocked}
        onPress={() => {
          session?.dispatch({ type: "accuse" });
        }}
      >
        {selected === undefined ? "Choose a suspect" : `Accuse ${selected.name}`}
      </Button>
      {arrangement === "phone" ? (
        <Button
          variant="tertiary"
          fill
          onPress={() => {
            session?.dispatch({ type: "open-hints" });
          }}
        >
          Check a Hint (−15)
        </Button>
      ) : null}
    </View>
  );
}

function IncorrectView({
  challenge,
  state,
  score,
  arrangement,
}: {
  challenge: PreviewChallenge;
  state: GameplayState;
  score: ScorePreview;
  arrangement: "phone" | "tablet" | "desktop";
}) {
  const session = useChallengeSession();
  const missedId = state.missedIds[state.missedIds.length - 1];
  const suspect = challenge.suspects.find((item) => item.id === missedId);
  const firstMiss = state.incorrectCount === 1;
  return (
    <View style={{ gap: spacing.lg, maxWidth: "100%" }}>
      <TypeText role="labelSm" uppercase color={colors.error}>
        {firstMiss ? "Not quite · try 1" : `Not quite · try ${String(state.incorrectCount)}`}
      </TypeText>
      <TypeText role="headlineMd">
        {firstMiss ? "First miss is free · 0 pts deducted" : "Additional miss · −5 bonus"}
      </TypeText>
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        Bonus left {String(score.bonus)} / 40.{" "}
        {firstMiss ? "The next miss deducts 5 bonus points." : "The bonus cannot fall below zero."}
      </TypeText>
      <TypeText role="titleLg">{suspect?.feedbackTitle}</TypeText>
      <TypeText role="bodyMd">{suspect?.feedback}</TypeText>
      {arrangement === "phone" ? (
        <Quirk
          pose="encouraging"
          placement="inline"
          size={96}
          accessibilityLabel="Quirk encouraging you to try again"
        />
      ) : null}
      <Button
        variant="primary"
        fill
        onPress={() => {
          session?.dispatch({ type: "retry" });
        }}
      >
        Try Again
      </Button>
      {arrangement === "phone" && state.hintsUsed < 2 ? (
        <Button
          variant="tertiary"
          fill
          onPress={() => {
            session?.dispatch({ type: "open-hints" });
          }}
        >
          Check a Hint (−15)
        </Button>
      ) : null}
    </View>
  );
}

function RevealView({
  challenge,
  arrangement,
  onNavigate,
}: {
  challenge: PreviewChallenge;
  arrangement: "phone" | "tablet" | "desktop";
  onNavigate: (path: string) => void;
}) {
  const next = completionNavigation("next");
  return (
    <View style={{ gap: spacing.lg, maxWidth: "100%" }}>
      <TypeText role="labelSm" uppercase color={colors.error}>
        Solution revealed · 0 pts
      </TypeText>
      <TypeText role="headlineLg" responsive>
        {challenge.solutionTitle}
      </TypeText>
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {challenge.zone} · {challenge.title}
      </TypeText>
      {arrangement === "phone" ? (
        <Quirk
          pose="thinking"
          placement="inline"
          size={96}
          accessibilityLabel="Quirk walking through the solution"
        />
      ) : null}
      <TypeText role="bodyLg">{challenge.solution}</TypeText>
      <TypeText role="bodySm" color={colors.onSurfaceVariant}>
        Revealing the solution logs +0 ranking points. This preview was not written to a ledger.
      </TypeText>
      <Button
        variant="secondary"
        fill
        onPress={() => {
          onNavigate(next.path);
        }}
      >
        Next Mystery Case
      </Button>
    </View>
  );
}

function CompletionView({
  score,
  challenge,
  onNavigate,
}: {
  score: ScorePreview;
  challenge: PreviewChallenge;
  onNavigate: (path: string) => void;
}) {
  const session = useChallengeSession();
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const zones = completionNavigation("zones");
  const modeLabel =
    session?.state.mode === "replay"
      ? "Replay"
      : session?.state.mode === "practice"
        ? "Practice"
        : "Ranked";
  return (
    <View style={{ gap: spacing.lg, maxWidth: "100%" }}>
      <TypeText role="labelSm" uppercase color={colors.primary}>
        {`Case cracked · ${modeLabel}`}
      </TypeText>
      <TypeText role="headlineLg" responsive>
        {challenge.title}
      </TypeText>
      <TypeText role="displayLg" responsive>
        {score.total > 0 ? `+${String(score.total)} pts` : "+0 pts"}
      </TypeText>
      <PreviewNotice message={score.reason} />
      <MissingCelebration />
      <TypeText role="labelSm" uppercase color={colors.primary}>
        Score breakdown
      </TypeText>
      <BreakdownRow label="Base points" value={score.base === 0 ? "+0" : "+60"} />
      <BreakdownRow
        label={`Bonus (40 − ${String(score.hintPenalty)} for ${String(score.hintsUsed)} hint${score.hintsUsed === 1 ? "" : "s"} − ${String(score.missPenalty)} for extra misses)`}
        value={`+${String(score.bonus)}`}
      />
      <BreakdownRow
        label={score.incorrectCount > 0 ? "1st wrong answer (free)" : "Wrong answers"}
        value="0"
      />
      {shareNotice === null ? null : <PreviewNotice message={shareNotice} />}
      <Button
        variant="secondary"
        fill
        onPress={() => {
          setShareNotice("Share preview. Nothing was posted and no score was stored.");
        }}
      >
        Share Result
      </Button>
      <Button
        variant="tertiary"
        fill
        onPress={() => {
          session?.dispatch({ type: "replay" });
        }}
      >
        Replay for Practice (0 pts)
      </Button>
      <Button
        variant="tertiary"
        fill
        onPress={() => {
          onNavigate(zones.path);
        }}
      >
        Return to zones
      </Button>
    </View>
  );
}

function HintLedger({ showCaseBack }: { showCaseBack: boolean }) {
  const session = useChallengeSession();
  if (session === null || session.challenge === null) {
    return null;
  }
  const { state, challenge, dispatch } = session;
  const score = visibleScore(state);
  return (
    <View style={{ gap: spacing.md, maxWidth: "100%" }}>
      <TypeText role="labelSm" uppercase color={colors.primary}>
        {`Case hints (${String(state.hintsUsed)} / 2 used)`}
      </TypeText>
      <TypeText role="bodySm" color={colors.onSurfaceVariant}>
        {`Wrong answers: ${String(state.incorrectCount)} · Bonus left: ${String(score.bonus)} / 40`}
      </TypeText>
      {challenge.hints.map((hint, index) => {
        const used = index < state.hintsUsed;
        return (
          <View key={hint.id} style={{ gap: spacing.xs }}>
            <TypeText role="labelMd" color={used ? colors.primary : colors.onSurfaceVariant}>
              {used
                ? `Hint ${String(index + 1)} of 2 · used (−15 bonus)`
                : `Hint ${String(index + 1)} of 2 · locked · −15 bonus`}
            </TypeText>
            <TypeText role="bodyMd">
              {used
                ? hint.text
                : "Narrows the alibi without naming the solution. Using it drops the bonus by 15."}
            </TypeText>
          </View>
        );
      })}
      {state.hintsUsed < 2 && state.phase !== "revealed" && state.phase !== "completed" ? (
        <Button
          variant="primary"
          fill
          onPress={() => {
            dispatch({ type: "use-hint" });
          }}
        >
          {`Use Hint ${String(state.hintsUsed + 1)} (−15)`}
        </Button>
      ) : null}
      {state.phase !== "revealed" && state.phase !== "completed" ? (
        <Button
          variant="tertiary"
          fill
          onPress={() => {
            dispatch({ type: "reveal" });
          }}
        >
          Reveal (0 pts)
        </Button>
      ) : null}
      {showCaseBack && state.hintsOpen ? (
        <Button
          variant="tertiary"
          fill
          onPress={() => {
            dispatch({ type: "close-hints" });
          }}
        >
          Back to case
        </Button>
      ) : null}
    </View>
  );
}

function PlayHeader({
  challenge,
  state,
  score,
  arrangement,
}: {
  challenge: PreviewChallenge;
  state: GameplayState;
  score: ScorePreview;
  arrangement: "phone" | "tablet" | "desktop";
}) {
  const mode =
    state.mode === "ranked"
      ? "Ranked play"
      : state.mode === "replay"
        ? "Replay · 0 ranking points"
        : "Practice · 0 ranking points";
  return (
    <View style={{ gap: spacing.xs, maxWidth: "100%" }}>
      <TypeText role="labelSm" uppercase color={colors.primary}>
        {`${challenge.zone} · ${mode}`}
      </TypeText>
      <TypeText role="headlineLg" responsive>
        {challenge.title}
      </TypeText>
      <TypeText role="labelMd" color={colors.onSurfaceVariant}>
        {`Try ${String(state.incorrectCount + 1)} · ${String(state.hintsUsed)} hint${state.hintsUsed === 1 ? "" : "s"} used · Max ${String(score.total)} pts`}
      </TypeText>
      {arrangement === "phone" ? null : (
        <TypeText role="bodySm" color={colors.onSurfaceVariant}>
          {`60 base + ${String(score.bonus)} bonus in this development preview.`}
        </TypeText>
      )}
    </View>
  );
}

function SuspectChoice({
  suspect,
  state,
  onSelect,
}: {
  suspect: PreviewSuspect;
  state: GameplayState;
  onSelect: () => void;
}) {
  const missedIndex = state.missedIds.indexOf(suspect.id);
  const missed = missedIndex >= 0;
  const selected = state.selectedId === suspect.id;
  const focus = useFocusState();
  const ring = focusRing(focus.focused);
  const note = missed ? (missedIndex === 0 ? "Tried · free first miss" : "Tried · −5 bonus") : null;
  return (
    <View
      style={{
        borderRadius: radius.xl,
        borderWidth: ring.borderWidth,
        borderColor: ring.borderColor,
        maxWidth: "100%",
      }}
    >
      <Pressable
        accessibilityRole="radio"
        accessibilityLabel={`${suspect.name}. ${suspect.detail}`}
        accessibilityState={{ selected, disabled: missed }}
        disabled={missed}
        tabIndex={missed ? -1 : 0}
        onPress={onSelect}
        onFocus={focus.onFocus}
        onBlur={focus.onBlur}
        style={{
          minHeight: layout.touchTarget,
          gap: spacing.xs,
          borderRadius: radius.xl,
          borderWidth: 1,
          borderColor: selected ? colors.primary : colors.outlineVariant,
          backgroundColor: selected ? colors.primaryContainer : colors.surfaceContainerLowest,
          padding: spacing.lg,
          opacity: missed ? 0.7 : 1,
        }}
      >
        <TypeText role="titleMd">{suspect.name}</TypeText>
        <TypeText role="bodySm" color={colors.onSurfaceVariant}>
          {suspect.detail}
        </TypeText>
        {note === null ? null : (
          <TypeText role="labelSm" uppercase color={colors.primary}>
            {note}
          </TypeText>
        )}
      </Pressable>
    </View>
  );
}

function BreakdownRow({ label, value }: { label: string; value: string }) {
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        gap: spacing.md,
        maxWidth: "100%",
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <TypeText role="bodyMd">{label}</TypeText>
      </View>
      <TypeText role="labelMd">{value}</TypeText>
    </View>
  );
}

function MissingCelebration() {
  return (
    <View
      style={{
        minHeight: 72,
        borderRadius: radius.xl,
        borderWidth: 1,
        borderColor: colors.outline,
        padding: spacing.lg,
        maxWidth: "100%",
      }}
    >
      <TypeText role="labelSm" uppercase color={colors.primary}>
        Celebration artwork
      </TypeText>
      <TypeText role="bodySm" color={colors.onSurfaceVariant}>
        The completion artboard uses Quirk celebrating. That pose is not in the local set, so this
        frame stays empty.
      </TypeText>
    </View>
  );
}

function panelPose(state: GameplayState): { pose: QuirkPose; label: string } {
  if (state.phase === "revealed") {
    return { pose: "thinking", label: "Quirk walking through the solution" };
  }
  if (state.phase === "incorrect" || state.hintsUsed > 0) {
    return { pose: "encouraging", label: "Quirk encouraging" };
  }
  return { pose: "thinking", label: "Quirk thinking" };
}

function visibleScore(state: GameplayState): ScorePreview {
  const outcome = state.phase === "revealed" ? "revealed" : "solved";
  const scored = previewScore({
    hintsUsed: state.hintsUsed,
    incorrectCount: state.incorrectCount,
    outcome: state.phase === "playing" || state.phase === "incorrect" ? "solved" : outcome,
    mode: state.mode,
  });
  return scored;
}
