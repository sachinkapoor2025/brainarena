import assert from "node:assert/strict";
import test from "node:test";
import type { RegisteredPlayer } from "@brainarena/shared-types";
import { defaultPrivacy } from "../players/account-lifecycle.js";
import {
  createLeaderboardService,
  lifetimeRankingReason,
  seasonRankingReason,
} from "./leaderboard-service.js";
import { boardVisibility, mergedRankingIdentity, ranksForPointTotals } from "./ranking.js";

const boards = createLeaderboardService();

test("world and country reads do not list a season or a lifetime ranking", () => {
  const world = boards.world({ period: "season" });
  assert.equal(world.ok && world.data.available, false);
  assert.equal(world.ok && world.data.seasonActive, false);
  assert.equal(world.ok && world.data.items.length, 0);
  assert.equal(world.ok && world.data.reason, seasonRankingReason);
  const country = boards.country("IN", { period: "all-time" });
  assert.equal(country.ok && country.data.scope, "country");
  assert.equal(country.ok && country.data.countryCode, "IN");
  assert.equal(country.ok && country.data.changesRegisteredCountry, false);
  assert.equal(country.ok && country.data.items.length, 0);
  assert.equal(country.ok && country.data.reason, lifetimeRankingReason);
  const ranked = boards.world({ period: "season", rank: "1" });
  assert.equal(ranked.ok, false);
  if (!ranked.ok) {
    assert.equal(ranked.code, "client_score_rejected");
  }
  const named = boards.country("IN", { period: "season", playerId: "player-1" });
  assert.equal(named.ok, false);
  if (!named.ok) {
    assert.equal(named.code, "client_identity_rejected");
  }
  const paged = boards.world({ period: "all-time", cursor: "next" });
  assert.equal(paged.ok, false);
  if (!paged.ok) {
    assert.equal(paged.code, "validation_error");
  }
  assert.equal(boards.country("india", { period: "season" }).ok, false);
});

test("equal point totals share a rank and a merged guest is not a second identity", () => {
  assert.deepEqual(ranksForPointTotals([100, 100, 90, 90, 80]), [1, 1, 3, 3, 5]);
  const merged = mergedRankingIdentity({ playerId: "player-1", guestSessionId: "guest-1" });
  const ownerId: string = merged.ownerId;
  assert.equal(ownerId, "player-1");
  assert.equal(merged.guestRanked, false);
  assert.equal(ownerId.includes("guest-1"), false);
  const hidden = boardVisibility(player({ world: false, country: true, age: "18+" }));
  assert.equal(hidden.worldVisible, false);
  assert.equal(hidden.displayName, "Ananya");
  assert.equal(JSON.stringify(hidden).includes("@"), false);
  const minorDefaults = defaultPrivacy("15-17");
  const minor = boardVisibility({
    ...player({ world: false, country: false, age: "15-17" }),
    privacy: minorDefaults,
  });
  assert.equal(minor.worldVisible, false);
  assert.equal(minor.countryCode, null);
  const visible = boardVisibility(player({ world: true, country: true, age: "18+" }));
  assert.equal(visible.worldVisible, true);
  assert.equal(visible.countryCode, "IN");
  const missing = boardVisibility({
    ...player({ world: true, country: true, age: "18+" }),
    countryCode: " ",
  });
  assert.equal(missing.countryCode, null);
  const unverified = boardVisibility({
    ...player({ world: true, country: true, age: "18+" }),
    emailVerified: false,
  });
  assert.equal(unverified.eligible, false);
  assert.equal(unverified.worldVisible, false);
});

function player(input: {
  readonly world: boolean;
  readonly country: boolean;
  readonly age: "15-17" | "18+";
}): RegisteredPlayer {
  return {
    playerId: "player-1",
    kind: "registered",
    cognito: { provider: "cognito_user_pool", subject: "subject-1" },
    displayName: "Ananya",
    ageCategory: input.age,
    countryCode: "IN",
    emailVerified: true,
    status: "active",
    privacy: {
      worldLeaderboardVisibility: input.world,
      showRegisteredCountry: input.country,
      spoilerFreeShareCards: true,
    },
    aiHelper: { nudges: false, postCaseExplanation: false, strictSolo: false },
    notifications: {
      dailyCase: false,
      engagement: false,
      promotionalEmail: false,
      quietHours: { enabled: false, start: "22:00", end: "07:00", timeZone: "UTC" },
    },
    mergedGuestSessionIds: ["guest-1"],
  };
}
