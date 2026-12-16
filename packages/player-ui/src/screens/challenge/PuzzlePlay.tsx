import { createStageBoard, reduceStageBoard, type StageSpec } from "@brainarena/game-engine";
import { colors, radius, spacing } from "@brainarena/ui-tokens";
import { useMemo, useState } from "react";
import { View } from "react-native";
import type { PlayerAuthClient } from "../../auth/player-auth-client";
import { Button } from "../../components/Button";
import { TextField } from "../../components/TextField";
import { TypeText } from "../../components/TypeText";
import type { PlayableGame } from "./playable-game";
import { readPlaySnapshot, type PlaySnapshot } from "./play-progress";

export function PuzzlePlay({
  challengeId,
  auth,
  game,
  initial,
  onNavigate,
}: {
  challengeId: string;
  auth: PlayerAuthClient;
  game: PlayableGame;
  initial: PlaySnapshot;
  onNavigate: (path: string) => void;
}) {
  const specs = useMemo<readonly StageSpec[]>(
    () => game.stages.map((stage) => ({ id: stage.id, solutionId: stage.solutionId })),
    [game],
  );
  const [board, setBoard] = useState(createStageBoard);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [mode, setMode] = useState<"ranked" | "replay">("ranked");
  const [notes, setNotes] = useState<readonly string[]>([]);
  const [answer, setAnswer] = useState("");
  const [awarded, setAwarded] = useState<number | null>(null);
  const [points, setPoints] = useState(initial.points);
  const [label, setLabel] = useState(initial.label);
  const [cleared, setCleared] = useState(initial.completed);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const stage = board.phase === "stage" ? game.stages[board.stageIndex] : undefined;
  const plates = game.stages.slice(0, board.stageIndex).map((item) => item.plate);
  const showingExplanation =
    board.phase === "completed" || board.phase === "revealed" || (cleared && sessionId === null);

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
    const next = reduceStageBoard(createStageBoard(), { type: "begin" }, specs);
    if (!next.ok) {
      setError("The puzzle could not start.");
      return;
    }
    setSessionId(started.data.sessionId);
    setMode(nextMode);
    setBoard(next.state);
    setNotes([]);
    setAnswer("");
    setAwarded(null);
    setCleared(false);
  }

  function choose(choiceId: string) {
    const previous = board.stageIndex;
    const next = reduceStageBoard(board, { type: "choose", choiceId }, specs);
    if (!next.ok) {
      return;
    }
    setBoard(next.state);
    const current = game.stages[previous];
    if (current === undefined) {
      return;
    }
    if (next.state.lastCorrect) {
      setNotes((existing) => [...existing, current.success]);
      setNotice(null);
      return;
    }
    setNotice(current.miss);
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
    const next = reduceStageBoard(
      board,
      { type: "server_hint", hintsUsed: hinted.data.hintsUsed },
      specs,
    );
    if (!next.ok) {
      setError("The hint could not be applied.");
      return;
    }
    setBoard(next.state);
  }

  async function reveal() {
    if (sessionId === null) {
      return;
    }
    setBusy(true);
    setError(null);
    const revealed = await auth.revealChallenge(sessionId);
    setBusy(false);
    if (!revealed.ok) {
      setError(revealed.message);
      return;
    }
    const next = reduceStageBoard(board, { type: "server_revealed" }, specs);
    if (next.ok) {
      setBoard(next.state);
    }
    setAwarded(revealed.data.points);
    setNotice("The solution was revealed. This attempt scores zero.");
    await refreshPoints();
  }

  async function submit() {
    if (sessionId === null) {
      return;
    }
    setBusy(true);
    setError(null);
    const submitted = await auth.submitChallengeAnswer(sessionId, answer.trim().toLowerCase());
    setBusy(false);
    if (!submitted.ok) {
      setError(submitted.message);
      return;
    }
    if (submitted.data.phase === "solved") {
      const next = reduceStageBoard(board, { type: "server_solved" }, specs);
      if (next.ok) {
        setBoard(next.state);
      }
      setNotice("The server accepted that word.");
      return;
    }
    const next = reduceStageBoard(board, { type: "server_incorrect" }, specs);
    if (next.ok) {
      setBoard(next.state);
    }
    setNotice("The server did not accept that word.");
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
        await refreshPoints();
      }
      return;
    }
    const next = reduceStageBoard(board, { type: "server_completed" }, specs);
    if (next.ok) {
      setBoard(next.state);
    }
    setAwarded(finished.data.points);
    setNotice("The server calculated these points.");
    await refreshPoints();
    setBusy(false);
  }

  const resting = cleared && sessionId === null && board.phase === "briefing";

  return (
    <View style={{ gap: spacing.lg, width: "100%", maxWidth: 640 }}>
      <TypeText role="labelSm" uppercase color={colors.puzzleBlue}>
        Puzzle
      </TypeText>
      <TypeText role="headlineLg" responsive>
        {game.title}
      </TypeText>
      <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
        {game.introduction}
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
          <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
            {game.explanation}
          </TypeText>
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
      {board.phase === "briefing" && !resting ? (
        <View style={{ gap: spacing.sm }}>
          <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
            {game.instructions}
          </TypeText>
          <Button
            variant="primary"
            disabled={busy}
            onPress={() => {
              void start("ranked");
            }}
          >
            Begin
          </Button>
        </View>
      ) : null}
      {sessionId !== null &&
      board.phase !== "briefing" &&
      board.phase !== "completed" &&
      board.phase !== "revealed" ? (
        <View
          style={{
            gap: spacing.sm,
            padding: spacing.lg,
            borderRadius: radius.lg,
            backgroundColor: colors.surfaceContainerLow,
            borderWidth: 1,
            borderColor: colors.outline,
          }}
        >
          <TypeText role="labelSm" uppercase color={colors.puzzleBlue}>
            {plates.length === 0 ? "Plates" : `Plates ${plates.join(" · ")}`}
          </TypeText>
          {notes.map((note) => (
            <TypeText key={note} role="bodyMd" color={colors.success}>
              {note}
            </TypeText>
          ))}
          {stage === undefined ? null : (
            <View style={{ gap: spacing.sm }}>
              <TypeText role="titleLg">{stage.title}</TypeText>
              <TypeText role="bodyMd">{stage.prompt}</TypeText>
              {stage.choices.map((choice) => (
                <Button
                  key={choice.id}
                  variant="secondary"
                  fill
                  disabled={busy}
                  onPress={() => {
                    choose(choice.id);
                  }}
                >
                  {choice.label}
                </Button>
              ))}
            </View>
          )}
          {board.phase === "answer" || board.phase === "solved" ? (
            <View style={{ gap: spacing.sm }}>
              <TypeText role="titleLg">The door</TypeText>
              {board.phase === "answer" ? (
                <TextField
                  label="Direction"
                  value={answer}
                  onChangeText={setAnswer}
                  autoCapitalize="none"
                  autoCorrect={false}
                  hint={game.finalPrompt}
                />
              ) : null}
              {board.phase === "answer" ? (
                <Button
                  variant="primary"
                  disabled={busy || answer.trim().length === 0}
                  onPress={() => {
                    void submit();
                  }}
                >
                  Submit word
                </Button>
              ) : null}
            </View>
          ) : null}
          {board.hintsUsed > 0 ? (
            <View style={{ gap: spacing.xs }}>
              {game.hints.slice(0, board.hintsUsed).map((hintText) => (
                <TypeText key={hintText} role="bodyMd" color={colors.onSurfaceVariant}>
                  {hintText}
                </TypeText>
              ))}
            </View>
          ) : null}
          {board.phase === "stage" || board.phase === "answer" ? (
            <View style={{ gap: spacing.sm }}>
              <Button
                variant="tertiary"
                disabled={busy || board.hintsUsed >= 2}
                onPress={() => {
                  void hint();
                }}
              >
                {board.hintsUsed >= 2 ? "No hints left" : "Use a hint"}
              </Button>
              <Button
                variant="danger"
                disabled={busy}
                onPress={() => {
                  void reveal();
                }}
              >
                Reveal solution
              </Button>
            </View>
          ) : null}
          {board.phase === "solved" ? (
            <Button
              variant="primary"
              disabled={busy}
              onPress={() => {
                void complete();
              }}
            >
              Complete puzzle
            </Button>
          ) : null}
        </View>
      ) : null}
      {showingExplanation && !resting ? (
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          {game.explanation}
        </TypeText>
      ) : null}
      {awarded === null ? null : (
        <TypeText role="titleLg">{`Awarded points ${String(awarded)}`}</TypeText>
      )}
      {notice === null ? null : (
        <TypeText
          role="bodyMd"
          color={notice.startsWith("The server did not") ? colors.error : colors.onSurface}
        >
          {notice}
        </TypeText>
      )}
      {error === null ? null : (
        <TypeText role="bodyMd" color={colors.error}>
          {error}
        </TypeText>
      )}
      {board.phase === "completed" ? (
        <Button
          variant="secondary"
          disabled={busy}
          onPress={() => {
            void start("replay");
          }}
        >
          Replay
        </Button>
      ) : null}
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
