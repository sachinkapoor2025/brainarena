import { colors, spacing } from "@brainarena/ui-tokens";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import type { PlayerAuthClient } from "../../auth/player-auth-client";
import { Button } from "../../components/Button";
import { FeedbackState } from "../../components/FeedbackState";
import { TextField } from "../../components/TextField";
import { TypeText } from "../../components/TypeText";
import type { CatalogueChallenge } from "../../auth/player-auth-client";
import { ChoicePlay } from "./ChoicePlay";
import { SequencePlay } from "./SequencePlay";
import { StagePlay } from "./StagePlay";
import { VisualPlay } from "./VisualPlay";
import { findPlayableGame } from "./lantern-code";
import { readPlaySnapshot, type PlaySnapshot } from "./play-progress";
import { PuzzlePlay } from "./PuzzlePlay";

export function LiveChallenge({
  challengeId,
  auth,
  onNavigate,
}: {
  challengeId: string;
  auth: PlayerAuthClient;
  onNavigate: (path: string) => void;
}) {
  const [challenge, setChallenge] = useState<CatalogueChallenge | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [phase, setPhase] = useState<string | null>(null);
  const [awarded, setAwarded] = useState<number | null>(null);
  const [snapshot, setSnapshot] = useState<PlaySnapshot | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    const published = await auth.readPublishedChallenge(challengeId);
    if (!published.ok) {
      setError(published.message);
      setBusy(false);
      return;
    }
    const progress = await readPlaySnapshot(auth, challengeId);
    if (!progress.ok) {
      setError(progress.message);
      setBusy(false);
      return;
    }
    setChallenge(published.data);
    setSnapshot(progress.data);
    setBusy(false);
  }, [auth, challengeId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function start() {
    setBusy(true);
    setError(null);
    const started = await auth.startChallenge(challengeId);
    setBusy(false);
    if (!started.ok) {
      setError(started.message);
      return;
    }
    setSessionId(started.data.sessionId);
    setPhase(started.data.phase);
    setAwarded(started.data.points);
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
    setPhase(submitted.data.phase);
    setAwarded(submitted.data.points);
    setNotice(
      submitted.data.phase === "solved"
        ? "The server accepted this answer."
        : "The server did not accept this answer.",
    );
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
      const progress = await readPlaySnapshot(auth, challengeId);
      if (progress.ok) {
        setSnapshot(progress.data);
      }
      return;
    }
    setPhase(finished.data.phase);
    setAwarded(finished.data.points);
    const progress = await readPlaySnapshot(auth, challengeId);
    setBusy(false);
    if (!progress.ok) {
      setError(progress.message);
      return;
    }
    setSnapshot(progress.data);
    setNotice("The server calculated these points.");
  }

  if (busy && challenge === null) {
    return (
      <FeedbackState
        kind="loading"
        eyebrow="Challenge"
        title="Loading challenge"
        message="The published challenge is loading from the server."
      />
    );
  }
  if (error !== null && challenge === null) {
    return (
      <FeedbackState
        kind="error"
        eyebrow="Challenge"
        title="Challenge unavailable"
        message={error}
        onRetry={() => {
          void load();
        }}
      />
    );
  }
  const game = findPlayableGame(challenge?.title ?? "");
  if (game !== null && snapshot !== null) {
    return (
      <PuzzlePlay
        key={challengeId}
        challengeId={challengeId}
        auth={auth}
        game={game}
        initial={snapshot}
        onNavigate={onNavigate}
      />
    );
  }
  if (challenge?.visual !== undefined && snapshot !== null) {
    return (
      <VisualPlay
        key={challengeId}
        challengeId={challengeId}
        title={challenge.title}
        zone={challenge.zone}
        visual={challenge.visual}
        auth={auth}
        initial={snapshot}
        onNavigate={onNavigate}
      />
    );
  }
  if (challenge?.choice !== undefined && snapshot !== null) {
    return (
      <ChoicePlay
        key={challengeId}
        challengeId={challengeId}
        title={challenge.title}
        choice={challenge.choice}
        auth={auth}
        initial={snapshot}
        onNavigate={onNavigate}
      />
    );
  }
  if (challenge?.staged !== undefined && snapshot !== null) {
    return (
      <StagePlay
        key={challengeId}
        challengeId={challengeId}
        title={challenge.title}
        zone={challenge.zone}
        staged={challenge.staged}
        auth={auth}
        initial={snapshot}
        onNavigate={onNavigate}
      />
    );
  }
  if (challenge?.sequence !== undefined && snapshot !== null) {
    return (
      <SequencePlay
        key={challengeId}
        challengeId={challengeId}
        title={challenge.title}
        sequence={challenge.sequence}
        auth={auth}
        initial={snapshot}
        onNavigate={onNavigate}
      />
    );
  }
  const solved = phase === "solved";
  const finished = phase === "completed" || snapshot?.completed === true;
  return (
    <View style={{ gap: spacing.lg, maxWidth: "100%" }}>
      <TypeText role="labelSm" uppercase color={colors.primary}>
        Published challenge
      </TypeText>
      <TypeText role="headlineLg" responsive>
        {challenge?.title ?? "Challenge"}
      </TypeText>
      {finished ? (
        <View style={{ gap: spacing.xs }}>
          <TypeText role="titleLg">
            {awarded === null ? "Completed" : `Awarded points ${String(awarded)}`}
          </TypeText>
          <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
            {snapshot === null || snapshot.points === null
              ? "Points are loading."
              : `${snapshot.label} ${String(snapshot.points)}`}
          </TypeText>
          <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
            {challengeId}
          </TypeText>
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
      {sessionId === null && !finished ? (
        <Button
          variant="primary"
          disabled={busy}
          onPress={() => {
            void start();
          }}
        >
          Start challenge
        </Button>
      ) : null}
      {sessionId !== null && !solved && phase !== "completed" ? (
        <View style={{ gap: spacing.sm, maxWidth: "100%" }}>
          <TextField
            label="Answer"
            value={answer}
            onChangeText={setAnswer}
            autoCapitalize="none"
            autoCorrect={false}
            hint="Type the one-word answer."
          />
          <Button
            variant="primary"
            disabled={busy || answer.trim().length === 0}
            onPress={() => {
              void submit();
            }}
          >
            Submit answer
          </Button>
        </View>
      ) : null}
      {solved ? (
        <Button
          variant="primary"
          disabled={busy}
          onPress={() => {
            void complete();
          }}
        >
          Complete challenge
        </Button>
      ) : null}
      <Button
        variant="tertiary"
        onPress={() => {
          onNavigate("/");
        }}
      >
        Back home
      </Button>
    </View>
  );
}
