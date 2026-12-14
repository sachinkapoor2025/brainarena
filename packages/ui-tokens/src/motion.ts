export const motion = {
  press: {
    duration: 120,
    delay: 0,
    timingFunction: "ease-out",
  },
  pop: {
    duration: 280,
    delay: 0,
    timingFunction: "cubic-bezier(0.2, 0.9, 0.3, 1.25)",
  },
  float: {
    duration: 4000,
    delay: 0,
    timingFunction: "ease-in-out",
  },
} as const;

export function motionDuration(durationMs: number, reducedMotion: boolean): number {
  return reducedMotion ? 0 : durationMs;
}
