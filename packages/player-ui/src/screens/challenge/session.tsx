import { createContext, useContext, useEffect, useReducer, useRef } from "react";
import type { Dispatch, ReactNode } from "react";
import { createGameplay, reduceGameplay } from "./gameplay-state";
import type { GameplayAction, GameplayState } from "./gameplay-state";
import { findPreviewChallenge } from "./preview-challenge";
import type { PreviewChallenge } from "./preview-challenge";

interface ChallengeSessionValue {
  challenge: PreviewChallenge | null;
  state: GameplayState;
  dispatch: Dispatch<GameplayAction>;
}

const ChallengeSessionContext = createContext<ChallengeSessionValue | null>(null);

export function ChallengeSessionProvider({
  challengeId,
  children,
}: {
  challengeId: string | null;
  children: ReactNode;
}) {
  const challenge = challengeId === null ? null : findPreviewChallenge(challengeId);
  const challengeRef = useRef(challenge);
  challengeRef.current = challenge;
  const [state, dispatch] = useReducer(reduceWithChallenge, createGameplay());

  function reduceWithChallenge(current: GameplayState, action: GameplayAction): GameplayState {
    const active = challengeRef.current;
    if (action.type === "reset") {
      return createGameplay(action.mode);
    }
    if (active === null) {
      return current;
    }
    return reduceGameplay(current, action, active);
  }

  useEffect(() => {
    dispatch({ type: "reset", mode: "ranked" });
  }, [challengeId]);

  return (
    <ChallengeSessionContext.Provider value={{ challenge, state, dispatch }}>
      {children}
    </ChallengeSessionContext.Provider>
  );
}

export function useChallengeSession(): ChallengeSessionValue | null {
  return useContext(ChallengeSessionContext);
}
