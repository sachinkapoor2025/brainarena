import { createSequenceBoard, reduceSequenceBoard } from "@brainarena/game-engine";
import { colors, radius, spacing } from "@brainarena/ui-tokens";
import { useState } from "react";
import { View } from "react-native";
import type { CatalogueSequence, PlayerAuthClient } from "../../auth/player-auth-client";
import { Button } from "../../components/Button";
import { FeedbackState } from "../../components/FeedbackState";
import { TypeText } from "../../components/TypeText";
import { readPlaySnapshot, type PlaySnapshot } from "./play-progress";

export function SequencePlay({
  challengeId,
  title,
  sequence,
  auth,
  initial,
  onNavigate,
}: {
  challengeId: string;
  title: string;
  sequence: CatalogueSequence;
  auth: PlayerAuthClient;
  initial: PlaySnapshot;
  onNavigate: (path: string) => void;
}) {
  const opening = sequence.items.map((item) => item.id);
  const labels = new Map(sequence.items.map((item) => [item.id, item.label]));
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [mode, setMode] = useState<"ranked" | "replay">("ranked");
  const [phase, setPhase] = useState<string | null>(null);
  const [board, setBoard] = useState(() => createSequenceBoard(opening));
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
    setBoard(createSequenceBoard(opening));
    setHintsUsed(started.data.hintsUsed);
    setHintText(null);
    setExplanation(null);
    setAwarded(null);
  }

  function arrange(command: Parameters<typeof reduceSequenceBoard>[1]) {
    const next = reduceSequenceBoard(board, command);
    if (next.ok) {
      setBoard(next.state);
    }
  }

  async function submit() {
    if (sessionId === null) {
      return;
    }
    const ready = reduceSequenceBoard(board, { type: "submit" });
    if (!ready.ok || ready.submission === null) {
      return;
    }
    setBusy(true);
    setError(null);
    const submitted = await auth.submitChallengeOrder(sessionId, ready.submission);
    setBusy(false);
    if (!submitted.ok) {
      setError(submitted.message);
      return;
    }
    setPhase(submitted.data.phase);
    setNotice(
      submitted.data.phase === "solved"
        ? "The server accepted that order."
        : "That order is not the one. Try another.",
    );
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
        {sequence.prompt}
      </TypeText>
      {sequence.instructions === undefined ? null : (
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          {sequence.instructions}
        </TypeText>
      )}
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
          {board.order.map((itemId, index) => {
            const selected = board.selectedIndex === index;
            const text = labels.get(itemId) ?? itemId;
            return (
              <View
                key={itemId}
                style={{
                  gap: spacing.sm,
                  minHeight: 56,
                  borderRadius: radius.lg,
                  borderWidth: selected ? 2 : 1,
                  borderColor: selected ? colors.puzzleBlue : colors.outline,
                  backgroundColor: selected
                    ? colors.primaryContainer
                    : colors.surfaceContainerLowest,
                  padding: spacing.md,
                }}
              >
                <TypeText role="titleMd">{`${String(index + 1)}. ${text}`}</TypeText>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
                  <Button
                    variant="secondary"
                    disabled={busy || index === 0}
                    accessibilityLabel={`Move ${text} up`}
                    onPress={() => arrange({ type: "move_up", index })}
                  >
                    Up
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={busy || index === board.order.length - 1}
                    accessibilityLabel={`Move ${text} down`}
                    onPress={() => arrange({ type: "move_down", index })}
                  >
                    Down
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={busy}
                    accessibilityLabel={selected ? `Clear ${text}` : `Select ${text}`}
                    onPress={() => arrange({ type: "select", index })}
                  >
                    {selected ? "Selected" : "Select"}
                  </Button>
                  {board.selectedIndex !== null && !selected ? (
                    <Button
                      variant="secondary"
                      disabled={busy}
                      accessibilityLabel={`Move the selected item to position ${String(index + 1)}`}
                      onPress={() => arrange({ type: "move_selected_to", index })}
                    >
                      Move here
                    </Button>
                  ) : null}
                </View>
              </View>
            );
          })}
          <Button variant="primary" disabled={busy} onPress={() => void submit()}>
            Submit order
          </Button>
          {sequence.hintCount > hintsUsed ? (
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
