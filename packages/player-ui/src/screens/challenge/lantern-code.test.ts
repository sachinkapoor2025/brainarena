import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlayerAuthClient } from "../../auth/player-auth-client.ts";
import { findPlayableGame, lanternCode } from "./lantern-code.ts";
import { accountPlaySnapshot, guestPlaySnapshot, readPlaySnapshot } from "./play-progress.ts";

test("the lantern code is the published puzzle and other titles stay plain challenges", () => {
  const game = findPlayableGame(lanternCode.title);
  assert.equal(game?.title, "The Lantern Code");
  assert.equal(game?.zone, "puzzle");
  assert.equal(findPlayableGame("DEV test: name the writing tool that uses graphite"), null);
  assert.equal(lanternCode.stages.length, 3);
  assert.equal(lanternCode.hints.length, 2);
  for (const stage of lanternCode.stages) {
    assert.equal(
      stage.choices.some((choice) => choice.id === stage.solutionId),
      true,
    );
  }
  const plates = lanternCode.stages.map((stage) => stage.plate).join("");
  assert.equal(plates, "NORTH");
  assert.equal(lanternCode.explanation.toLowerCase().includes("north"), true);
  assert.equal(
    lanternCode.hints.some((hint) => hint.toLowerCase().includes("north")),
    false,
  );
});

test("a guest refresh restores the same points and the cleared puzzle", async () => {
  const progress = {
    seasonPoints: 100,
    achievementIds: [],
    completedChallengeIds: ["content_lantern"],
  };
  const first = guestPlaySnapshot(progress, "content_lantern");
  const second = guestPlaySnapshot(progress, "content_lantern");
  assert.equal(first.completed, true);
  assert.equal(first.points, 100);
  assert.equal(first.label, "Season points");
  assert.deepEqual(second, first);
  assert.equal(guestPlaySnapshot(progress, "other").completed, false);
  let reads = 0;
  const auth = {
    accessToken: () => null,
    async readGuestProgress() {
      reads += 1;
      return {
        ok: true as const,
        data: {
          profile: { kind: "guest" as const, status: "active" },
          progress,
        },
      };
    },
  } as unknown as PlayerAuthClient;
  const restored = await readPlaySnapshot(auth, "content_lantern");
  const again = await readPlaySnapshot(auth, "content_lantern");
  assert.equal(restored.ok && restored.data.points, 100);
  assert.equal(again.ok && again.data.completed, true);
  assert.equal(reads, 2);
});

test("a signed-in refresh reads recorded points and does not invent a completion", async () => {
  const snapshot = accountPlaySnapshot({
    recorded: true,
    points: 100,
  });
  assert.equal(snapshot.points, 100);
  assert.equal(snapshot.completed, false);
  assert.equal(snapshot.label, "Recorded points");
  assert.equal(accountPlaySnapshot({ recorded: false, points: null }).points, null);
  const auth = {
    accessToken: () => "player-token",
    async readAccountProgress() {
      return {
        ok: true as const,
        data: {
          recorded: true,
          points: 100,
          completedCount: 1,
          achievementIds: [],
        },
      };
    },
  } as unknown as PlayerAuthClient;
  const restored = await readPlaySnapshot(auth, "content_lantern");
  assert.equal(restored.ok && restored.data.label, "Recorded points");
  assert.equal(restored.ok && restored.data.points, 100);
});
