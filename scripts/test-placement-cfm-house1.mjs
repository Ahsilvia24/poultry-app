import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");
const { house1CfmPerFt2 } = await import(join(root, "src/lib/serviceForms/prefill.ts"));

const house = (houseNumber, totalFanCFM, squareFootage) => ({
  houseNumber,
  totalFanCFM,
  squareFootage,
  totalPowerCFM: null,
  ageDays: 0,
  placedBirdCount: 25000,
  cumulativeMortality: 0,
  weeklyMortality: [],
  numberOfFans: null,
});
const detail = (houses) => ({ farm: { farmName: "Oak" }, activeFlock: null, houses });

assert.equal(house1CfmPerFt2(detail([house(2, 20000, 20000), house(1, 13365, 29700)])).minVent, "0.45");
assert.equal(house1CfmPerFt2(detail([house(1, null, 29700), house(2, 20000, 20000)])).minVent, "");

for (const file of [
  "src/components/serviceForms/PlacementFormView.tsx",
  "src/components/serviceForms/ServiceReportFormView.tsx",
  "mobile/app/(tabs)/farms/[id]/service/placement.tsx",
  "mobile/app/(tabs)/farms/[id]/service/report.tsx",
]) {
  const source = read(file);
  assert.match(source, /house1CfmPerFt2\(detail\)/, file);
  assert.match(
    source,
    /cfmPerFt2MinVent: prev\.cfmPerFt2MinVent\.trim\(\) \? prev\.cfmPerFt2MinVent : minVent/,
    file,
  );
}

console.log("placement-cfm-house1: ok");
