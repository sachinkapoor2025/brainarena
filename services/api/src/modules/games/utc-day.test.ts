import assert from "node:assert/strict";
import test from "node:test";
import { utcDayFromServer } from "./utc-day.js";

test("a UTC day changes at midnight and not before it", () => {
  const before = utcDayFromServer("2026-06-01T23:59:59.999Z");
  const midnight = utcDayFromServer("2026-06-02T00:00:00.000Z");
  const later = utcDayFromServer("2026-06-02T00:00:00.001Z");
  assert.deepEqual(before, {
    utcDay: "2026-06-01",
    nextResetAt: "2026-06-02T00:00:00.000Z",
  });
  assert.deepEqual(midnight, {
    utcDay: "2026-06-02",
    nextResetAt: "2026-06-03T00:00:00.000Z",
  });
  assert.deepEqual(later, {
    utcDay: "2026-06-02",
    nextResetAt: "2026-06-03T00:00:00.000Z",
  });
  assert.equal(utcDayFromServer("2026-06-01T00:00:00.000+00:00"), null);
  assert.equal(utcDayFromServer("2026-06-01T05:30:00.000+05:30"), null);
});
