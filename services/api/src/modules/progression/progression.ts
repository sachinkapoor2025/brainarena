import { zoneSlugs, type ZoneSlug } from "@brainarena/shared-types";
import { PersistenceRejectedError } from "../persistence-error.js";

export interface ZoneProgressFact {
  readonly zone: ZoneSlug;
  readonly completedCount: number;
  readonly points: number;
}

export interface StoredProgression {
  readonly ownerId: string;
  readonly zones: readonly ZoneProgressFact[];
  readonly transferredTo: string | null;
  readonly completedChallengeIds?: readonly string[];
}

export interface ProgressionZoneView {
  readonly zone: ZoneSlug;
  readonly name: string;
  readonly completedCount: number | null;
  readonly points: number | null;
  readonly thresholds: null;
}

export interface ProgressionView {
  readonly ownerId: string;
  readonly recorded: boolean;
  readonly mastery: "unconfigured";
  readonly zones: readonly ProgressionZoneView[];
  readonly overall: {
    readonly completedCount: number | null;
    readonly points: number | null;
    readonly mastery: "unconfigured";
  };
}

const zoneNames: Record<ZoneSlug, string> = {
  mystery: "Mystery",
  funny: "Funny",
  "idea-lab": "Idea Lab",
  puzzle: "Puzzle",
  "what-if": "What If?",
};

export function emptyZones(): readonly ZoneProgressFact[] {
  return zoneSlugs.map((zone) => ({ zone, completedCount: 0, points: 0 }));
}

export function applyAward(
  current: StoredProgression | null,
  ownerId: string,
  zone: ZoneSlug,
  points: number,
  challengeId?: string,
): StoredProgression {
  assertPoints(points);
  const base = current ?? { ownerId, zones: emptyZones(), transferredTo: null };
  if (base.ownerId !== ownerId) {
    throw new PersistenceRejectedError("The progression owner does not match.");
  }
  const completedChallengeIds = withChallengeId(base.completedChallengeIds, challengeId);
  return {
    ownerId,
    transferredTo: base.transferredTo,
    ...(completedChallengeIds === undefined ? {} : { completedChallengeIds }),
    zones: base.zones.map((fact) =>
      fact.zone === zone
        ? {
            zone,
            completedCount: fact.completedCount + 1,
            points: fact.points + points,
          }
        : fact,
    ),
  };
}

export function transferProgression(
  player: StoredProgression | null,
  guest: StoredProgression,
  playerId: string,
): { readonly player: StoredProgression; readonly guest: StoredProgression } | null {
  if (guest.transferredTo !== null) {
    return null;
  }
  const base = player ?? { ownerId: playerId, zones: emptyZones(), transferredTo: null };
  if (base.ownerId !== playerId) {
    throw new PersistenceRejectedError("The progression owner does not match.");
  }
  return {
    player: {
      ownerId: playerId,
      transferredTo: base.transferredTo,
      completedChallengeIds: uniqueIds([
        ...(base.completedChallengeIds ?? []),
        ...(guest.completedChallengeIds ?? []),
      ]),
      zones: zoneSlugs.map((zone) => {
        const left = factFor(base, zone);
        const right = factFor(guest, zone);
        return {
          zone,
          completedCount: left.completedCount + right.completedCount,
          points: left.points + right.points,
        };
      }),
    },
    guest: { ...guest, transferredTo: playerId },
  };
}

export function presentProgression(
  ownerId: string,
  stored: StoredProgression | null,
): ProgressionView {
  if (stored === null) {
    return {
      ownerId,
      recorded: false,
      mastery: "unconfigured",
      zones: zoneSlugs.map((zone) => ({
        zone,
        name: zoneNames[zone],
        completedCount: null,
        points: null,
        thresholds: null,
      })),
      overall: { completedCount: null, points: null, mastery: "unconfigured" },
    };
  }
  const zones = zoneSlugs.map((zone) => {
    const fact = factFor(stored, zone);
    return {
      zone,
      name: zoneNames[zone],
      completedCount: fact.completedCount,
      points: fact.points,
      thresholds: null as null,
    };
  });
  return {
    ownerId,
    recorded: true,
    mastery: "unconfigured",
    zones,
    overall: {
      completedCount: zones.reduce((sum, zone) => sum + (zone.completedCount ?? 0), 0),
      points: zones.reduce((sum, zone) => sum + (zone.points ?? 0), 0),
      mastery: "unconfigured",
    },
  };
}

export function isStoredProgression(value: unknown): value is StoredProgression {
  if (!isRecord(value) || typeof value.ownerId !== "string" || !Array.isArray(value.zones)) {
    return false;
  }
  if (value.transferredTo !== null && typeof value.transferredTo !== "string") {
    return false;
  }
  if (!validChallengeIds(value.completedChallengeIds)) {
    return false;
  }
  if (value.zones.length !== zoneSlugs.length) {
    return false;
  }
  const zones: readonly unknown[] = value.zones;
  return zoneSlugs.every((zone, index) => {
    const fact = zones[index];
    return (
      isRecord(fact) &&
      fact.zone === zone &&
      Number.isInteger(fact.completedCount) &&
      Number.isInteger(fact.points) &&
      typeof fact.completedCount === "number" &&
      typeof fact.points === "number" &&
      fact.completedCount >= 0 &&
      fact.points >= 0
    );
  });
}

function factFor(stored: StoredProgression, zone: ZoneSlug): ZoneProgressFact {
  return stored.zones.find((fact) => fact.zone === zone) ?? { zone, completedCount: 0, points: 0 };
}

function assertPoints(points: number): void {
  if (!Number.isInteger(points) || points < 0) {
    throw new PersistenceRejectedError("Progression points must be a non-negative integer.");
  }
}

function withChallengeId(
  current: readonly string[] | undefined,
  challengeId: string | undefined,
): readonly string[] | undefined {
  if (challengeId === undefined || challengeId.length === 0) {
    return current;
  }
  const ids = current ?? [];
  return ids.includes(challengeId) ? ids : [...ids, challengeId];
}

function uniqueIds(ids: readonly string[]): readonly string[] {
  const unique: string[] = [];
  for (const id of ids) {
    if (!unique.includes(id)) {
      unique.push(id);
    }
  }
  return unique;
}

function validChallengeIds(value: unknown): boolean {
  if (value === undefined) {
    return true;
  }
  if (!Array.isArray(value)) {
    return false;
  }
  return value.every((id) => typeof id === "string" && id.length > 0 && id.length <= 80);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
