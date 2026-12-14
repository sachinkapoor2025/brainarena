import type { ZoneSlug } from "../zone-catalogue";

const zoneTitles: Record<ZoneSlug, string> = {
  mystery: "Mystery Zone",
  funny: "Funny Zone",
  "idea-lab": "Idea Lab",
  puzzle: "Puzzle Zone",
  "what-if": "What If? Zone",
};

export const zoneDetailKind = "empty" as const;

export interface ZoneRow {
  id: string;
  title: string;
  meta: string;
  points: string;
}

export interface ZoneDetail {
  slug: ZoneSlug;
  eyebrow: string;
  progressLabel: string | null;
  summary: string;
  rows: readonly ZoneRow[];
}

export function zoneDetail(slug: ZoneSlug): ZoneDetail & { kind: typeof zoneDetailKind } {
  return {
    kind: zoneDetailKind,
    slug,
    eyebrow: zoneTitles[slug],
    progressLabel: null,
    summary: "No challenges are published in this zone.",
    rows: [],
  };
}

export function zoneAction(_slug: ZoneSlug, _actionId: string) {
  return {
    startsChallenge: false as const,
    path: null,
    notice: "This zone has no published challenge.",
  };
}
