export function competitiveBoardEligible(player: {
  readonly kind: "guest" | "registered";
  readonly emailVerified: boolean;
}): boolean {
  return player.kind === "registered" && player.emailVerified;
}
