import { colors, spacing } from "@brainarena/ui-tokens";
import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";
import type { PlayerAuthClient } from "../../auth/player-auth-client";
import { Button } from "../../components/Button";
import { FeedbackState } from "../../components/FeedbackState";
import { TextField } from "../../components/TextField";
import { TypeText } from "../../components/TypeText";

export function LiveChallenge({
  challengeId,
  auth,
  onNavigate,
}: {
  challengeId: string;
  auth: PlayerAuthClient;
  onNavigate: (path: string) => void;
}) {
  const [title, setTitle] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [phase, setPhase] = useState<string | null>(null);
  const [awarded, setAwarded] = useState<number | null>(null);
  const [seasonPoints, setSeasonPoints] = useState<number | null>(null);
  const [completed, setCompleted] = useState(false);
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
    const progress = await auth.readGuestProgress();
    if (!progress.ok) {
      setError(progress.message);
      setBusy(false);
      return;
    }
    setTitle(published.data.title);
    setSeasonPoints(progress.data.progress.seasonPoints);
    setCompleted(progress.data.progress.completedChallengeIds.includes(challengeId));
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
      const progress = await auth.readGuestProgress();
      if (progress.ok) {
        setSeasonPoints(progress.data.progress.seasonPoints);
        setCompleted(progress.data.progress.completedChallengeIds.includes(challengeId));
      }
      return;
    }
    setPhase(finished.data.phase);
    setAwarded(finished.data.points);
    const progress = await auth.readGuestProgress();
    setBusy(false);
    if (!progress.ok) {
      setError(progress.message);
      return;
    }
    setSeasonPoints(progress.data.progress.seasonPoints);
    setCompleted(progress.data.progress.completedChallengeIds.includes(challengeId));
    setNotice("The server calculated these points.");
  }

  if (busy && title === null) {
    return (
      <FeedbackState
        kind="loading"
        eyebrow="Challenge"
        title="Loading challenge"
        message="The published challenge is loading from the server."
      />
    );
  }
  if (error !== null && title === null) {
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
  const solved = phase === "solved";
  const finished = phase === "completed" || completed;
  return (
    <View style={{ gap: spacing.lg, maxWidth: "100%" }}>
      <TypeText role="labelSm" uppercase color={colors.primary}>
        Published challenge
      </TypeText>
      <TypeText role="headlineLg" responsive>
        {title ?? "Challenge"}
      </TypeText>
      {finished ? (
        <View style={{ gap: spacing.xs }}>
          <TypeText role="titleLg">
            {awarded === null ? "Completed" : `Awarded points ${String(awarded)}`}
          </TypeText>
          <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
            {seasonPoints === null
              ? "Season points are loading."
              : `Season points ${String(seasonPoints)}`}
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
