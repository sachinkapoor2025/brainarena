import type { PlayableGame } from "./playable-game";

export const lanternCode = {
  zone: "puzzle",
  title: "The Lantern Code",
  introduction:
    "A signal room keeps its door shut until three lanterns agree. Each lantern hides a plate. Read the plates in order and the door will ask you for one direction.",
  instructions:
    "Solve the lanterns from first to last. A wrong lantern can be tried again. When every plate is visible, type the direction they spell. The server checks that word. The first wrong word keeps your bonus. Extra misses and hints reduce it. Revealing the solution scores zero, and a ranked clear is awarded only once.",
  stages: [
    {
      id: "prime",
      title: "Lantern 1",
      prompt: "Four lanterns are numbered. Light the only prime.",
      choices: [
        { id: "four", label: "4" },
        { id: "six", label: "6" },
        { id: "nine", label: "9" },
        { id: "seven", label: "7" },
      ],
      solutionId: "seven",
      plate: "N",
      success: "Seven is the only prime. This glass shows the letter N.",
      miss: "That number divides evenly by something other than itself and one.",
    },
    {
      id: "shutters",
      title: "Lantern 2",
      prompt: "The shutters so far run open, closed, open, closed. Choose the next shutter.",
      choices: [
        { id: "closed", label: "Closed" },
        { id: "open", label: "Open" },
        { id: "both", label: "Both at once" },
        { id: "dark", label: "Leave it dark" },
      ],
      solutionId: "open",
      plate: "O",
      success:
        "The shutters switch every step, so the next one is open. This glass shows the letter O.",
      miss: "The shutters switch one at a time. Continue that switch.",
    },
    {
      id: "shadow",
      title: "Lantern 3",
      prompt:
        "The sun is behind you, and your shadow falls straight ahead of your boots. Which plate matches that facing?",
      choices: [
        { id: "sun", label: "You are facing the sun" },
        { id: "ahead", label: "You are facing your shadow" },
        { id: "back", label: "The shadow falls back toward the sun" },
        { id: "none", label: "The room has no direction" },
      ],
      solutionId: "ahead",
      plate: "RTH",
      success: "You are looking toward your shadow, away from the sun. This plate reads RTH.",
      miss: "If the sun is behind you, you are not facing it. The shadow is the direction in front of you.",
    },
  ],
  hints: [
    "A prime number has no divisors other than 1 and itself. Only one lantern number qualifies.",
    "Read the plates in lantern order. The last plate finishes the direction you face when the sun is behind you and the shadow is ahead.",
  ],
  finalPrompt: "Type the direction spelled by the plates, in lantern order.",
  explanation:
    "Seven is the only prime, so the first plate is N. The shutters alternate, so the next one is open and the second plate is O. The sun is behind you and the shadow falls ahead, so the last plate is RTH. In order, the plates spell north. The server checked that word.",
} as const satisfies PlayableGame;

const games: readonly PlayableGame[] = [lanternCode];

export function findPlayableGame(title: string): PlayableGame | null {
  return games.find((game) => game.title === title) ?? null;
}
