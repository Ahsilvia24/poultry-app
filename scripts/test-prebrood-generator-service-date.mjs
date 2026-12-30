import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");

const { applyFormWrite } = await import(join(root, "src/lib/offline/applyWrites.ts"));
const { emptyPhoneSnapshot } = await import(join(root, "src/lib/offline/emptySnapshot.ts"));
const { selectServiceFormPage } = await import(join(root, "src/lib/offline/selectServiceFarm.ts"));
const { createPrebroodDraft } = await import(join(root, "src/lib/serviceForms/defaults.ts"));
const { withFarmGeneratorServiceDate } = await import(
  join(root, "src/lib/serviceForms/generatorServiceDate.ts")
);

const farm = (id) => ({
  id,
  farmName: id,
  growerName: "",
  farmNumber: null,
  phoneNumber: null,
  isActive: true,
  deletedAt: null,
  notes: null,
  numberOfHouses: 0,
  numberOfGenerators: null,
  address: null,
  city: null,
  state: null,
  zipCode: null,
});
const flock = (id, farmId) => ({
  id,
  farmId,
  flockNumber: id,
  flockStatus: "ACTIVE",
  placementDate: "2026-11-01",
  projectedCatchDate: null,
  actualCatchDate: null,
  targetMarketAge: null,
  growthRateLbsPerDay: null,
  deletedAt: null,
});
const start = {
  ...emptyPhoneSnapshot({ userId: "u1", userName: "Alex", userEmail: "a@b.co" }),
  farms: [farm("oak"), farm("pine")],
  flocks: [flock("A1", "oak")],
};

const farmDate = (snapshot, farmId = "oak") =>
  selectServiceFormPage(snapshot, farmId, "prebrood", {}).context.generatorServiceDate;
const newForm = (snapshot, over = {}) => ({
  ...withFarmGeneratorServiceDate(createPrebroodDraft(), farmDate(snapshot)),
  ...over,
});
const pick = (snapshot, date) =>
  applyFormWrite(snapshot, {
    action: "setGeneratorServiceDate",
    farmId: "oak",
    fields: { generatorServiceDate: date },
  });
const complete = (snapshot, id, form) =>
  applyFormWrite(snapshot, { action: "completeServiceForm", id, farmId: "oak", extra: form });

// Nothing picked yet: blank, not the checklist's own date.
assert.equal(farmDate(start), "");
assert.equal(newForm(start, { date: "2026-12-30" }).generatorServiceDate, "");

// Picked once, it survives Start over, a new flock, and deleting every checklist.
let snap = pick(start, "2026-03-15");
assert.equal(farmDate(snap), "2026-03-15");
assert.equal(farmDate(snap, "pine"), "", "each farm keeps its own date");
snap = applyFormWrite(snap, {
  action: "deleteServiceDraft",
  farmId: "oak",
  fields: { formKind: "prebrood" },
});
snap = complete(snap, "form-1", newForm(snap, { date: "2026-11-01" }));
assert.equal(snap.serviceForms[0].payload.generatorServiceDate, "2026-03-15");
snap = applyFormWrite(snap, { action: "completeFlock", id: "A1" });
snap = { ...snap, flocks: [...snap.flocks, flock("A2", "oak")] };
assert.equal(newForm(snap, { date: "2027-01-05" }).generatorServiceDate, "2026-03-15");
const cleared = applyFormWrite(snap, { action: "deleteAllServiceForms", farmId: "oak" });
assert.equal(farmDate(cleared), "2026-03-15");

// Marking it not serviced on one checklist does not lose the farm's date.
const notServiced = complete(
  snap,
  "form-2",
  newForm(snap, { date: "2027-01-05", generatorServicedOk: "no", generatorServiceDate: "" }),
);
assert.equal(farmDate(notServiced), "2026-03-15");
assert.equal(
  withFarmGeneratorServiceDate({ generatorServicedOk: "no" }, "2026-03-15").generatorServiceDate,
  "",
);

// A new date replaces it. The finished checklist keeps the date it was saved with.
const changed = pick(snap, "2027-02-20");
assert.equal(farmDate(changed), "2027-02-20");
assert.equal(changed.serviceForms[0].payload.generatorServiceDate, "2026-03-15");
assert.equal(farmDate(pick(changed, "")), "2027-02-20", "a blank never clears it");

// Farms with checklists from before: newest dated one is used, then kept on the farm.
const old = (id, formDate, generatorServiceDate, generatorServicedOk = "yes") => ({
  id,
  farmId: "oak",
  flockId: null,
  formKind: "prebrood",
  formDate,
  payload: { kind: "prebrood", generatorServicedOk, generatorServiceDate },
  visitId: null,
  createdAt: `${formDate}T12:00:00.000Z`,
});
const history = {
  ...start,
  serviceForms: [
    old("a", "2026-05-01", "2025-04-02"),
    old("b", "2026-07-01", "2026-06-10"),
    old("c", "2026-09-01", ""),
    old("d", "2026-11-01", "", "no"),
  ],
};
assert.equal(farmDate(history), "2026-06-10");
assert.equal(
  complete(history, "a", { ...createPrebroodDraft(), generatorServiceDate: "2025-04-02" }).farms[0]
    .generatorServiceDate,
  undefined,
  "re-saving an old checklist does not move the farm's date",
);
const kept = complete(history, "form-3", newForm(history));
assert.equal(
  farmDate(applyFormWrite(kept, { action: "deleteAllServiceForms", farmId: "oak" })),
  "2026-06-10",
);

// Older in-progress checklists pick up the farm's date, and never the checklist date.
for (const path of [
  "src/components/serviceForms/PrebroodFormView.tsx",
  "mobile/app/(tabs)/farms/[id]/service/prebrood.tsx",
]) {
  const src = read(path);
  assert.doesNotMatch(src, /generatorServiceDate \|\| form\.date/, path);
  assert.match(src, /form\.generatorServiceDate \|\| farmServiceDate/, path);
  assert.match(src, /onChange=\{pickServiceDate\}/, path);
  assert.equal(src.match(/withFarmGeneratorServiceDate\(/g)?.length, 2, path);
}
assert.equal(
  read("mobile/src/lib/serviceForms/generatorServiceDate.ts"),
  read("src/lib/serviceForms/generatorServiceDate.ts"),
);
assert.match(
  read("mobile/src/db/database.ts"),
  /ALTER TABLE farms ADD COLUMN generator_service_date TEXT/,
);

console.log("prebrood generator service date: ok");
