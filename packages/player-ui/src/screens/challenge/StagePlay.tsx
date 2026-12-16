import { colors, radius, spacing } from "@brainarena/ui-tokens";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import type {
  CatalogueStaged,
  PlayableStageView,
  PlayerAuthClient,
} from "../../auth/player-auth-client";
import { Button } from "../../components/Button";
import { FeedbackState } from "../../components/FeedbackState";
import { TypeText } from "../../components/TypeText";
import { readPlaySnapshot, type PlaySnapshot } from "./play-progress";

const zoneLabel: Record<string, string> = {
  mystery: "Mystery",
  funny: "Funny",
  "idea-lab": "Idea Lab",
  puzzle: "Puzzle",
  "what-if": "What If",
};

const zoneColor: Record<string, string> = {
  mystery: colors.electricViolet,
  funny: colors.funnyYellow,
  "idea-lab": colors.ideaPink,
  puzzle: colors.puzzleBlue,
  "what-if": colors.tertiary,
};

export function StagePlay({
  challengeId,
  title,
  zone,
  staged,
  auth,
  initial,
  onNavigate,
}: {
  challengeId: string;
  title: string;
  zone: string;
  staged: CatalogueStaged;
  auth: PlayerAuthClient;
  initial: PlaySnapshot;
  onNavigate: (path: string) => void;
}) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [mode, setMode] = useState<"ranked" | "replay" | "practice">("ranked");
  const [phase, setPhase] = useState<string | null>(null);
  const [stage, setStage] = useState<PlayableStageView | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [wrongId, setWrongId] = useState<string | null>(null);
  const [hintText, setHintText] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [awarded, setAwarded] = useState<number | null>(null);
  const [points, setPoints] = useState(initial.points);
  const [label, setLabel] = useState(initial.label);
  const [cleared, setCleared] = useState(initial.completed);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const resting = cleared && sessionId === null;
  const solved = phase === "solved";
  const revealed = phase === "revealed" || phase === "completed";
  const accent = zoneColor[zone] ?? colors.electricViolet;

  useEffect(() => {
    const saved = auth.readOpenAttempt(challengeId);
    if (saved === null) {
      return;
    }
    let cancelled = false;
    void (async () => {
      const loaded = await auth.readChallengeSession(saved);
      if (cancelled || !loaded.ok) {
        return;
      }
      if (loaded.data.phase === "completed" || loaded.data.phase === "revealed") {
        auth.clearOpenAttempt(challengeId);
        return;
      }
      if (loaded.data.stage === null && loaded.data.phase !== "solved") {
        return;
      }
      setSessionId(loaded.data.sessionId);
      setPhase(loaded.data.phase);
      setStage(loaded.data.stage);
      setMode(loaded.data.mode ?? "ranked");
    })();
    return () => {
      cancelled = true;
    };
  }, [auth, challengeId]);

  async function refreshPoints() {
    const snapshot = await readPlaySnapshot(auth, challengeId);
    if (!snapshot.ok) {
      setError(snapshot.message);
      return;
    }
    setPoints(snapshot.data.points);
    setLabel(snapshot.data.label);
    if (snapshot.data.completed) {
      setCleared(true);
    }
  }

  async function start(nextMode: "ranked" | "replay") {
    setBusy(true);
    setError(null);
    setNotice(null);
    const started = await auth.startChallenge(challengeId, nextMode);
    setBusy(false);
    if (!started.ok) {
      setError(started.message);
      return;
    }
    auth.rememberOpenAttempt(challengeId, started.data.sessionId);
    setSessionId(started.data.sessionId);
    setMode(nextMode);
    setPhase(started.data.phase);
    setStage(started.data.stage);
    setSelectedId(null);
    setWrongId(null);
    setHintText(null);
    setExplanation(null);
    setAwarded(null);
  }

  async function submit() {
    if (sessionId === null || selectedId === null) {
      return;
    }
    setBusy(true);
    setError(null);
    const submitted = await auth.submitChallengeAnswer(sessionId, selectedId);
    setBusy(false);
    if (!submitted.ok) {
      setError(submitted.message);
      return;
    }
    setPhase(submitted.data.phase);
    if (submitted.data.phase === "solved") {
      setStage(submitted.data.stage);
      setWrongId(null);
      setNotice("The server accepted that option.");
      return;
    }
    if (submitted.data.stage !== null && submitted.data.stage.id !== stage?.id) {
      setStage(submitted.data.stage);
      setSelectedId(null);
      setWrongId(null);
      setHintText(null);
      setNotice("The server accepted that option.");
      return;
    }
    setStage(submitted.data.stage);
    setWrongId(selectedId);
    setNotice("That option is not the one. Try another.");
  }

  async function hint() {
    if (sessionId === null) {
      return;
    }
    setBusy(true);
    setError(null);
    const hinted = await auth.useChallengeHint(sessionId);
    setBusy(false);
    if (!hinted.ok) {
      setError(hinted.message);
      return;
    }
    setHintText(hinted.data.hintText);
    setStage(hinted.data.stage);
  }

  async function reveal() {
    if (sessionId === null) {
      return;
    }
    setBusy(true);
    setError(null);
    const revealedAttempt = await auth.revealChallenge(sessionId);
    setBusy(false);
    if (!revealedAttempt.ok) {
      setError(revealedAttempt.message);
      return;
    }
    auth.clearOpenAttempt(challengeId);
    setPhase(revealedAttempt.data.phase);
    setAwarded(revealedAttempt.data.points);
    setExplanation(revealedAttempt.data.explanation);
    setNotice("The solution was revealed. This attempt scores zero.");
    await refreshPoints();
  }

  async function complete() {
    if (sessionId === null) {
      return;
    }
    setBusy(true);
    setError(null);
    const finished = await auth.completeChallenge(sessionId);
    if (!finished.ok) {
      setBusy(false);
      setError(finished.message);
      if (finished.code === "duplicate_award") {
        setCleared(true);
        auth.clearOpenAttempt(challengeId);
      }
      await refreshPoints();
      return;
    }
    auth.clearOpenAttempt(challengeId);
    setPhase(finished.data.phase);
    setAwarded(finished.data.points);
    setExplanation(finished.data.explanation);
    setNotice("The server calculated these points.");
    await refreshPoints();
    setBusy(false);
  }

  return (
    <View style={{ gap: spacing.lg, width: "100%", maxWidth: 640 }}>
      <TypeText role="labelSm" uppercase color={accent}>
        {zoneLabel[zone] ?? "Challenge"}
      </TypeText>
      <TypeText role="headlineLg" responsive>
        {title}
      </TypeText>
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {staged.prompt}
      </TypeText>
      {points === null ? null : (
        <TypeText role="bodyMd" color={colors.onSurface}>
          {`${label} ${String(points)}`}
        </TypeText>
      )}
      {mode === "replay" && sessionId !== null ? (
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          Replay scores zero.
        </TypeText>
      ) : null}
      {mode === "practice" && sessionId !== null ? (
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          Practice scores zero.
        </TypeText>
      ) : null}
      {resting ? (
        <View style={{ gap: spacing.sm }}>
          <TypeText role="titleLg">Puzzle cleared</TypeText>
          <Button
            variant="secondary"
            disabled={busy}
            onPress={() => {
              void start("replay");
            }}
          >
            Replay
          </Button>
        </View>
      ) : null}
      {sessionId === null && !resting ? (
        <Button
          variant="primary"
          disabled={busy}
          onPress={() => {
            void start("ranked");
          }}
        >
          Begin
        </Button>
      ) : null}
      {sessionId !== null && stage !== null && !solved && !revealed ? (
        <View style={{ gap: spacing.sm }}>
          <TypeText role="titleMd">
            {`Stage ${String(stage.index + 1)} of ${String(stage.count)}`}
          </TypeText>
          {Array.from({ length: stage.index }, (_, index) => (
            <TypeText key={index} role="bodyMd" color={colors.onSurfaceVariant}>
              {`Stage ${String(index + 1)} complete`}
            </TypeText>
          ))}
          <TypeText role="bodyMd" color={colors.onSurface}>
            {stage.prompt}
          </TypeText>
          {stage.options.map((option) => {
            const selected = option.id === selectedId;
            const wrong = option.id === wrongId;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="button"
                accessibilityLabel={option.label}
                accessibilityState={{ selected }}
                disabled={busy}
                onPress={() => {
                  setSelectedId(option.id);
                  setWrongId(null);
                }}
                style={{
                  minHeight: 56,
                  borderRadius: radius.lg,
                  borderWidth: selected || wrong ? 2 : 1,
                  borderColor: wrong ? colors.error : selected ? accent : colors.outline,
                  backgroundColor: selected
                    ? colors.primaryContainer
                    : colors.surfaceContainerLowest,
                  padding: spacing.md,
                  justifyContent: "center",
                }}
              >
                <TypeText role="titleMd" color={wrong ? colors.error : colors.onSurface}>
                  {option.label}
                </TypeText>
              </Pressable>
            );
          })}
          <Button
            variant="primary"
            disabled={busy || selectedId === null}
            onPress={() => void submit()}
          >
            Submit answer
          </Button>
          {stage.hintAvailable ? (
            <Button variant="secondary" disabled={busy} onPress={() => void hint()}>
              Use a hint
            </Button>
          ) : null}
          {hintText === null ? null : (
            <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
              {hintText}
            </TypeText>
          )}
          <Button variant="tertiary" disabled={busy} onPress={() => void reveal()}>
            Reveal
          </Button>
        </View>
      ) : null}
      {solved ? (
        <View style={{ gap: spacing.sm }}>
          <TypeText role="titleMd">{`Stage ${String(staged.stageCount)} of ${String(staged.stageCount)}`}</TypeText>
          <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
            Every stage is complete.
          </TypeText>
          <Button variant="primary" disabled={busy} onPress={() => void complete()}>
            Complete challenge
          </Button>
        </View>
      ) : null}
      {revealed ? (
        <View style={{ gap: spacing.sm }}>
          <TypeText role="titleLg">
            {awarded === null ? "Finished" : `Awarded points ${String(awarded)}`}
          </TypeText>
          {explanation === null ? null : (
            <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
              {explanation}
            </TypeText>
          )}
          <Button
            variant="secondary"
            disabled={busy}
            onPress={() => {
              void start("replay");
            }}
          >
            Replay
          </Button>
        </View>
      ) : null}
      {notice === null ? null : (
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          {notice}
        </TypeText>
      )}
      {error === null ? null : (
        <FeedbackState kind="error" eyebrow="Challenge" title="Request failed" message={error} />
      )}
      <Button
        variant="tertiary"
        onPress={() => {
          onNavigate(`/zones/${zone}`);
        }}
      >
        {`Back to ${zoneLabel[zone]?.toLocaleLowerCase() ?? "zones"}`}
      </Button>
    </View>
  );
}
