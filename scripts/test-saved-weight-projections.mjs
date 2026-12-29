import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const {
  catchDayWeightLbs,
  parseSavedWeightProjections,
  savedWeightProjectionMethodLabel,
} = await import(join(root, "src/lib/weight/savedWeightProjections.ts"));

assert.equal(
  catchDayWeightLbs([
    { key: "low", weightLbs: 7.6 },
    { key: "catch", weightLbs: 7.8 },
    { key: "high", weightLbs: 8 },
  ]),
  7.8,
);
assert.equal(catchDayWeightLbs([{ key: "catch", weightLbs: 0 }]), null);
assert.equal(catchDayWeightLbs([]), null);

const rows = parseSavedWeightProjections(
  JSON.stringify([
    {
      id: "a",
      savedAt: "2026-12-28T12:00:00.000Z",
      savedOn: "2026-12-28",
      weightLbs: 6.4,
      method: "feed",
      houseNumber: null,
    },
    {
      id: "b",
      savedAt: "2026-12-29T15:00:00.000Z",
      savedOn: "2026-12-29",
      weightLbs: 7.801,
      method: "growth",
      houseNumber: 2,
    },
    { id: "bad", savedOn: "nope" },
  ]),
);
assert.equal(rows.length, 2);
assert.equal(rows[0]?.id, "b");
assert.equal(rows[0]?.weightLbs, 7.8);
assert.equal(rows[0]?.houseNumber, 2);
assert.equal(rows[1]?.method, "feed");
assert.equal(savedWeightProjectionMethodLabel("growth"), "Growth Rate");
assert.equal(savedWeightProjectionMethodLabel("feed"), "Feed");
assert.deepEqual(parseSavedWeightProjections("not-json"), []);

console.log("saved-weight-projections: ok");
