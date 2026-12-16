import { colors, radius, spacing } from "@brainarena/ui-tokens";
import { useState } from "react";
import { Pressable, View } from "react-native";
import type { CatalogueChoice, PlayerAuthClient } from "../../auth/player-auth-client";
import { Button } from "../../components/Button";
import { FeedbackState } from "../../components/FeedbackState";
import { TypeText } from "../../components/TypeText";
import { readPlaySnapshot, type PlaySnapshot } from "./play-progress";

export function ChoicePlay({
  challengeId,
  title,
  choice,
  auth,
  initial,
  onNavigate,
}: {
  challengeId: string;
  title: string;
  choice: CatalogueChoice;
  auth: PlayerAuthClient;
  initial: PlaySnapshot;
  onNavigate: (path: string) => void;
}) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [mode, setMode] = useState<"ranked" | "replay">("ranked");
  const [phase, setPhase] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [wrongId, setWrongId] = useState<string | null>(null);
  const [hintsUsed, setHintsUsed] = useState(0);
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
    setSessionId(started.data.sessionId);
    setMode(nextMode);
    setPhase(started.data.phase);
    setSelectedId(null);
    setWrongId(null);
    setHintsUsed(started.data.hintsUsed);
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
      setWrongId(null);
      setNotice("The server accepted that option.");
      return;
    }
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
    setHintsUsed(hinted.data.hintsUsed);
    setHintText(hinted.data.hintText);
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
      }
      await refreshPoints();
      return;
    }
    setPhase(finished.data.phase);
    setAwarded(finished.data.points);
    setExplanation(finished.data.explanation);
    setNotice("The server calculated these points.");
    await refreshPoints();
    setBusy(false);
  }

  return (
    <View style={{ gap: spacing.lg, width: "100%", maxWidth: 640 }}>
      <TypeText role="labelSm" uppercase color={colors.puzzleBlue}>
        Puzzle
      </TypeText>
      <TypeText role="headlineLg" responsive>
        {title}
      </TypeText>
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {choice.prompt}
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
      {sessionId !== null && !solved && !revealed ? (
        <View style={{ gap: spacing.sm }}>
          {choice.options.map((option) => {
            const selected = option.id === selectedId;
            const wrong = option.id === wrongId;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="button"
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
                  borderColor: wrong ? colors.error : selected ? colors.puzzleBlue : colors.outline,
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
          {choice.hintCount > hintsUsed ? (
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
        <Button variant="primary" disabled={busy} onPress={() => void complete()}>
          Complete challenge
        </Button>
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
          onNavigate("/zones/puzzle");
        }}
      >
        Back to puzzles
      </Button>
    </View>
  );
}
