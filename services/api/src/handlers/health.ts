import { gameEngineReady } from "@brainarena/game-engine";
import type { ApiSuccess, HealthData } from "@brainarena/shared-types";
import { healthDataSchema } from "@brainarena/shared-validation";

export function healthPayload(): ApiSuccess<HealthData> {
  if (!gameEngineReady()) {
    throw new Error("Game engine package failed to load.");
  }

  return {
    ok: true,
    data: healthDataSchema.parse({
      service: "api",
      phase: "foundation",
      productRoutesEnabled: true,
    }),
  };
}
