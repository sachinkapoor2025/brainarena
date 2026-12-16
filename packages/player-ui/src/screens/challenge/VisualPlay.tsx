import { colors, radius, spacing } from "@brainarena/ui-tokens";
import { useEffect, useState } from "react";
import { Image, Pressable, useWindowDimensions, View } from "react-native";
import type { CatalogueVisual, PlayerAuthClient } from "../../auth/player-auth-client";
import { Button } from "../../components/Button";
import { FeedbackState } from "../../components/FeedbackState";
import { TypeText } from "../../components/TypeText";
import { readPlaySnapshot, type PlaySnapshot } from "./play-progress";
import { selectVisualUrl } from "./visual-image";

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

export function VisualPlay({
  challengeId,
  title,
  zone,
  visual,
  auth,
  initial,
  onNavigate,
}: {
  challengeId: string;
  title: string;
  zone: string;
  visual: CatalogueVisual;
  auth: PlayerAuthClient;
  initial: PlaySnapshot;
  onNavigate: (path: string) => void;
}) {
  const viewport = useWindowDimensions();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [mode, setMode] = useState<"ranked" | "replay" | "practice">("ranked");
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
  const accent = zoneColor[zone] ?? colors.electricViolet;
  const imageUrl = selectVisualUrl({
    phoneUrl: visual.phoneUrl,
    desktopUrl: visual.desktopUrl,
    viewportWidth: viewport.width,
  });
  const regions = visual.options.some((option) => option.region !== undefined);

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
      setSessionId(loaded.data.sessionId);
      setPhase(loaded.data.phase);
      setHintsUsed(loaded.data.hintsUsed);
      if (loaded.data.mode !== null) {
        setMode(loaded.data.mode);
      }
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
    setSelectedId(null);
    setWrongId(null);
    setHintsUsed(started.data.hintsUsed);
    setHintText(null);
    setExplanation(null);
    setAwarded(null);
  }

  function choose(optionId: string) {
    setSelectedId(optionId);
    setWrongId(null);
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
    const used = await auth.useChallengeHint(sessionId);
    setBusy(false);
    if (!used.ok) {
      setError(used.message);
      return;
    }
    setHintsUsed(used.data.hintsUsed);
    setHintText(used.data.hintText);
  }

  async function reveal() {
    if (sessionId === null) {
      return;
    }
    setBusy(true);
    setError(null);
    const revealedAnswer = await auth.revealChallenge(sessionId);
    setBusy(false);
    if (!revealedAnswer.ok) {
      setError(revealedAnswer.message);
      return;
    }
    auth.clearOpenAttempt(challengeId);
    setPhase(revealedAnswer.data.phase);
    setExplanation(revealedAnswer.data.explanation);
    setAwarded(revealedAnswer.data.points);
    await refreshPoints();
  }

  async function complete() {
    if (sessionId === null) {
      return;
    }
    setBusy(true);
    setError(null);
    const completed = await auth.completeChallenge(sessionId);
    setBusy(false);
    if (!completed.ok) {
      setError(completed.message);
      return;
    }
    auth.clearOpenAttempt(challengeId);
    setPhase(completed.data.phase);
    setAwarded(completed.data.points);
    setExplanation(completed.data.explanation);
    setSessionId(null);
    await refreshPoints();
  }

  return (
    <View style={{ gap: spacing.lg, maxWidth: "100%" }}>
      <TypeText role="labelSm" uppercase color={accent}>
        {zoneLabel[zone] ?? "Puzzle"}
      </TypeText>
      <TypeText role="headlineLg" responsive>
        {title}
      </TypeText>
      <TypeText role="bodyLg" color={colors.onSurfaceVariant}>
        {visual.prompt}
      </TypeText>
      <TypeText role="labelSm" color={colors.onSurfaceVariant}>
        {label} {points}
      </TypeText>
      {mode === "replay" && sessionId !== null ? (
        <TypeText role="bodyMd">Replay scores zero.</TypeText>
      ) : null}
      {mode === "practice" && sessionId !== null ? (
        <TypeText role="bodyMd">Practice scores zero.</TypeText>
      ) : null}
      <View
        style={{
          width: "100%",
          maxWidth: 960,
          aspectRatio: visual.width / visual.height,
          borderRadius: radius.lg,
          overflow: "hidden",
          backgroundColor: colors.surfaceContainerLow,
        }}
      >
        <Image
          source={{ uri: imageUrl }}
          accessibilityLabel={visual.alt}
          resizeMode="contain"
          style={{ width: "100%", height: "100%" }}
        />
        {regions
          ? visual.options.map((option) =>
              option.region === undefined ? null : (
                <Pressable
                  key={option.id}
                  accessibilityRole="button"
                  accessibilityLabel={option.label}
                  accessibilityState={{ selected: option.id === selectedId }}
                  disabled={busy || sessionId === null || solved || revealed}
                  onPress={() => choose(option.id)}
                  style={{
                    position: "absolute",
                    left: `${option.region.x}%`,
                    top: `${option.region.y}%`,
                    width: `${option.region.width}%`,
                    height: `${option.region.height}%`,
                    borderWidth: option.id === selectedId || option.id === wrongId ? 2 : 0,
                    borderColor: option.id === wrongId ? colors.error : colors.primary,
                    borderRadius: radius.sm,
                  }}
                />
              ),
            )
          : null}
      </View>
      {error === null ? null : (
        <FeedbackState kind="error" eyebrow="Challenge" title="Request failed" message={error} />
      )}
      {resting ? (
        <View style={{ gap: spacing.sm }}>
          <TypeText role="titleLg">Puzzle cleared</TypeText>
          <Button variant="secondary" disabled={busy} onPress={() => void start("replay")}>
            Replay
          </Button>
        </View>
      ) : null}
      {sessionId === null && !resting ? (
        <Button variant="primary" disabled={busy} onPress={() => void start("ranked")}>
          Begin
        </Button>
      ) : null}
      {sessionId !== null && !solved && !revealed ? (
        <View style={{ gap: spacing.sm }}>
          {visual.options.map((option) => {
            const selected = option.id === selectedId;
            const wrong = option.id === wrongId;
            return (
              <Pressable
                key={option.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                disabled={busy}
                onPress={() => choose(option.id)}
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
          {visual.hintCount > hintsUsed ? (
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
          <TypeText role="titleLg">The scene is solved.</TypeText>
          <Button variant="primary" disabled={busy} onPress={() => void complete()}>
            Complete challenge
          </Button>
        </View>
      ) : null}
      {revealed ? (
        <View style={{ gap: spacing.sm }}>
          <TypeText role="titleLg">Awarded points {awarded ?? 0}</TypeText>
          {explanation === null ? null : <TypeText role="bodyLg">{explanation}</TypeText>}
        </View>
      ) : null}
      {notice === null ? null : (
        <TypeText role="bodyMd" color={colors.onSurfaceVariant}>
          {notice}
        </TypeText>
      )}
      <Button variant="tertiary" onPress={() => onNavigate(`/zones/${zone}`)}>
        {`Back to ${zoneLabel[zone]?.toLowerCase() ?? "the zone"}`}
      </Button>
    </View>
  );
}
