import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");

const farmInfo = read("src/components/FarmInfoEditor.tsx");
const farmList = read("src/components/FarmListSettingsButton.tsx");
const menus = read("src/components/FarmFlockMenus.tsx");
const picker = read("src/components/CompleteFlockPicker.tsx");
const forms = read("src/components/FarmOpsForms.tsx");
const provider = read("src/components/OfflineProvider.tsx");
const flush = read("src/lib/offline/flushWrites.ts");

for (const source of [farmInfo, farmList]) {
  assert.doesNotMatch(source, /updateFarmAction/);
  assert.match(source, /formWrite\("updateFarm"/);
  assert.match(source, /useReplicaWrite/);
  assert.match(source, /Farms on this phone are still loading/);
  assert.doesNotMatch(source, /useTransition/);
}

for (const source of [menus, picker, forms]) {
  assert.doesNotMatch(source, /completeFlockAction/);
  assert.doesNotMatch(source, /reactivateFlockAction/);
}

assert.doesNotMatch(forms, /deleteFlockAction/);
assert.match(menus, /queue\(formWrite\("completeFlock"/);
assert.match(menus, /queue\(formWrite\("reactivateFlock"/);
assert.match(picker, /formWrite\("completeFlock"/);
assert.match(forms, /formWrite\("completeFlock"/);
assert.match(forms, /formWrite\("reactivateFlock"/);
assert.match(forms, /formWrite\("deleteFlock"/);

assert.doesNotMatch(menus, /useTransition/);
assert.doesNotMatch(picker, /useTransition/);
assert.doesNotMatch(picker, /useRouter|router\.refresh/);

// Website flush stays for Sync; UI must not wait on it after every local write.
assert.match(flush, /updateFarmAction/);
assert.match(flush, /completeFlockAction/);
assert.doesNotMatch(provider, /void flushOutbox/);
assert.match(provider, /uploadLeftoverWrites/);

console.log("end-flock-farm-info-offline: ok");
