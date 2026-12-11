import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");

const followUps = read("src/components/FollowUpsDueList.tsx");
assert.match(followUps, /formWrite\("toggleFollowUp"/);
assert.match(followUps, /flushPhonePersist/);
assert.match(followUps, /Farms on this phone are still loading/);
assert.doesNotMatch(followUps, /toggleFollowUpCompletionAction/);
assert.doesNotMatch(followUps, /useTransition|startTransition|router\.refresh/);
assert.doesNotMatch(followUps, /pendingKey|setPendingKey/);

const provider = read("src/components/OfflineProvider.tsx");
assert.match(provider, /flushPhonePersist/);
assert.match(provider, /flushPhonePersist:\s*flushPersist/);

const hidden = read("src/lib/offline/useHiddenReplicaDeletes.ts");
assert.match(hidden, /flushPhonePersist/);
assert.doesNotMatch(hidden, /useTransition|useRouter|hosted/);
assert.doesNotMatch(hidden, /deleteVisitAction|deleteFeedDeliveryAction/);

for (const rel of [
  "src/components/AllVisitsView.tsx",
  "src/components/FarmFeedView.tsx",
  "src/components/FarmIssuesView.tsx",
  "src/components/FarmLitterView.tsx",
  "src/components/FarmVisitsView.tsx",
]) {
  const source = read(rel);
  assert.doesNotMatch(
    source,
    /deleteVisitAction|deleteFeedDeliveryAction|deleteIssueAction|deleteLitterEventAction/,
  );
}

const { applyFormWrite } = await import(join(root, "src/lib/offline/applyWrites.ts"));
const { selectDashboard } = await import(join(root, "src/lib/offline/selectDashboard.ts"));
const { appTodayKey } = await import(join(root, "src/lib/app-calendar.ts"));
const { addDays, format } = await import("date-fns");

const todayKey = appTodayKey(undefined, "America/Chicago");
const [ty, tm, td] = todayKey.split("-").map(Number);
const todayNoon = new Date(ty, tm - 1, td, 12);
const place = format(addDays(todayNoon, -3), "yyyy-MM-dd");
const catchD = format(addDays(todayNoon, 40), "yyyy-MM-dd");

const base = {
  version: 2,
  userId: "u",
  userName: "A",
  userEmail: "a@b.com",
  pulledAt: "2026-09-14T12:00:00.000Z",
  settings: {
    farmOrder: "name_asc",
    appTimeZone: "America/Chicago",
    dailyMortalityWarningPct: 0.15,
    dailyMortalityCriticalPct: 0.3,
    sevenDayMortalityWarningPct: 1,
    sevenDayMortalityCriticalPct: 2,
    alertRisingThreeDays: true,
  },
  farms: [
    {
      id: "farm-1",
      farmName: "Oak",
      growerName: "G",
      farmNumber: null,
      phoneNumber: null,
      isActive: true,
      deletedAt: null,
      notes: null,
      numberOfHouses: 1,
      numberOfGenerators: null,
      address: null,
      city: null,
      state: null,
      zipCode: null,
    },
  ],
  houses: [
    {
      id: "h1",
      farmId: "farm-1",
      houseNumber: 1,
      squareFootage: 20000,
      totalFanCFM: null,
      totalPowerCFM: null,
      numberOfFans: null,
      notes: null,
      loggedTemp: null,
      loggedTempAt: null,
      deletedAt: null,
    },
  ],
  flocks: [
    {
      id: "flock-1",
      farmId: "farm-1",
      flockNumber: "8",
      flockStatus: "ACTIVE",
      placementDate: place,
      projectedCatchDate: catchD,
      actualCatchDate: null,
      targetMarketAge: 42,
      growthRateLbsPerDay: null,
      deletedAt: null,
    },
  ],
  houseFlocks: [
    {
      id: "hf1",
      flockId: "flock-1",
      houseId: "h1",
      placedBirdCount: 18000,
      placementDate: place,
      catchDate: catchD,
      catchTime: null,
    },
  ],
  mortalities: [],
  visits: [],
  issues: [],
  litterEvents: [],
  feedDeliveries: [],
  lfos: [],
  lfoInventories: [],
  generatorLogs: [],
  followUpCompletions: [],
  dashboard: null,
};

const before = selectDashboard(base, null, "today");
const item = before.todaysSchedule.find((row) => row.date === todayKey) ?? before.todaysSchedule[0];
assert.ok(item, "today schedule has a row to check");

const checked = applyFormWrite(base, {
  action: "toggleFollowUp",
  farmId: item.farmId,
  extra: {
    farmId: item.farmId,
    flockId: item.flockId,
    date: item.date,
    label: item.label,
    completed: true,
  },
});
assert.equal(checked.followUpCompletions?.length, 1);

// Simulate leaving Today's Schedule and coming back: rebuild from the phone copy only.
const afterNav = selectDashboard(checked, null, "today");
assert.equal(
  afterNav.todaysSchedule.some(
    (row) =>
      row.farmId === item.farmId &&
      row.label === item.label &&
      row.date === item.date &&
      row.completed,
  ),
  true,
  "checked visit stays completed after a schedule rebuild",
);

console.log("schedule-check-persist: ok");
