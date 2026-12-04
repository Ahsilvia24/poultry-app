import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const { applyPlacementToSnapshot } = await import(join(root, "src/lib/offline/applyImport.ts"));
const { applyFormWrite } = await import(join(root, "src/lib/offline/applyWrites.ts"));
const { isLocalRecordId } = await import(join(root, "src/lib/offline/formPairs.ts"));
const { isLocalFarmId } = await import(join(root, "src/lib/offline/localFarmId.ts"));
const { repairDuplicateFlockIds } = await import(join(root, "src/lib/offline/repairFlockIds.ts"));
const { aliasesFromImportGraph, resolveAlias } = await import(
  join(root, "src/lib/offline/remapIds.ts")
);
const { selectDashboard } = await import(join(root, "src/lib/offline/selectDashboard.ts"));
const { selectFarmDetail } = await import(join(root, "src/lib/offline/selectFarmDetail.ts"));
const { selectMortality } = await import(join(root, "src/lib/offline/selectMortality.ts"));

function makeBaseSnapshot() {
  return {
    version: 2,
    userId: "user-1",
    userName: "Alex",
    userEmail: "alex@example.com",
    pulledAt: "2026-12-01T12:00:00.000Z",
    settings: {
      farmOrder: "name_asc",
      appTimeZone: "America/Chicago",
      dailyMortalityWarningPct: 0.15,
      dailyMortalityCriticalPct: 0.3,
      sevenDayMortalityWarningPct: 1,
      sevenDayMortalityCriticalPct: 2,
      alertRisingThreeDays: true,
      defaultMarketAgeDays: 52,
      notifyEmail: false,
      notifyInApp: true,
    },
    farms: [
      {
        id: "farm-1",
        farmName: "Oak Ridge",
        growerName: "Pat",
        farmNumber: "3821FS",
        phoneNumber: null,
        isActive: true,
        deletedAt: null,
        notes: null,
        numberOfHouses: 4,
        numberOfGenerators: 1,
        address: null,
        city: null,
        state: null,
        zipCode: null,
      },
    ],
    houses: [1, 2, 3, 4].map((n) => ({
      id: `h-${n}`,
      farmId: "farm-1",
      houseNumber: n,
      squareFootage: 20000,
      totalFanCFM: null,
      totalPowerCFM: null,
      numberOfFans: null,
      notes: null,
      loggedTemp: null,
      loggedTempAt: null,
      deletedAt: null,
    })),
    flocks: [],
    houseFlocks: [],
    mortalities: [],
    visits: [],
    lfos: [],
    lfoInventories: [],
    issues: [],
    generatorLogs: [],
    serviceForms: [],
    serviceFormDrafts: [],
    followUpCompletions: [],
    scheduleExtras: [],
    dashboard: null,
  };
}

// 1. Multi-cycle placement -> mortality -> end all flocks -> re-import partial & full placements
const cycle1Res = applyPlacementToSnapshot(makeBaseSnapshot(), {
  selections: [{ key: "3821FS::OAK RIDGE", selected: true }],
  rows: [1, 2, 3, 4].map((houseNo) => ({
    datePlaced: "2026-08-01",
    farmCode: "3821FS",
    farmName: "Oak Ridge",
    flockId: "3821FS",
    houseNo,
    numberSent: 20000,
  })),
});
assert.equal(cycle1Res.ok, true);
assert.equal(cycle1Res.createdFlocks, 1);
const flock1 = cycle1Res.snapshot.flocks[0];
assert.ok(flock1);
assert.equal(isLocalRecordId(flock1.id), true);
assert.equal(isLocalFarmId(flock1.id), false);

const hf1House1 = cycle1Res.snapshot.houseFlocks.find((hf) => hf.houseId === "h-1");
assert.ok(hf1House1);

const withCycle1Mort = {
  ...cycle1Res.snapshot,
  mortalities: [
    {
      id: "mort-old-1",
      houseFlockId: hf1House1.id,
      mortalityDate: "2026-08-10",
      birdAgeInDays: 9,
      dailyMortalityCount: 120,
      cullCount: 10,
      totalDailyLoss: 130,
      isDraft: false,
    },
  ],
};

// End flock 1
const ended1 = applyFormWrite(withCycle1Mort, { action: "completeFlock", id: flock1.id });
assert.equal(ended1.flocks[0]?.flockStatus, "COMPLETED");

// Cycle 2: partial placement (only houses 1 and 2) with the exact same farmCode / flockId
const cycle2Res = applyPlacementToSnapshot(ended1, {
  selections: [{ key: "3821FS::OAK RIDGE", selected: true }],
  rows: [1, 2].map((houseNo) => ({
    datePlaced: "2026-11-20",
    farmCode: "3821FS",
    farmName: "Oak Ridge",
    flockId: "3821FS",
    houseNo,
    numberSent: 22500,
  })),
});
assert.equal(cycle2Res.ok, true);
assert.equal(cycle2Res.createdFlocks, 1);
assert.equal(cycle2Res.snapshot.flocks.length, 2);

const activeFlocksAfter2 = cycle2Res.snapshot.flocks.filter((f) => f.flockStatus === "ACTIVE");
assert.equal(activeFlocksAfter2.length, 1);
const flock2 = activeFlocksAfter2[0];
assert.notEqual(flock2.id, flock1.id);
assert.equal(isLocalRecordId(flock2.id), true);
assert.equal(flock2.placementDate, "2026-11-20");
assert.equal(flock2.projectedCatchDate, "2027-01-11");

// Completed flock 1 must remain completely untouched
const completedFlock1 = cycle2Res.snapshot.flocks.find((f) => f.id === flock1.id);
assert.equal(completedFlock1?.flockStatus, "COMPLETED");
assert.equal(completedFlock1?.placementDate, "2026-08-01");

// Every houseFlock id must be unique
const allHfIds2 = cycle2Res.snapshot.houseFlocks.map((hf) => hf.id);
assert.equal(new Set(allHfIds2).size, allHfIds2.length);

// Dashboard must count ONLY Cycle 2's 45,000 birds and 0 mortality (never Cycle 1's 80,000 or 130)
const dash2 = selectDashboard(cycle2Res.snapshot);
const card2 = dash2?.farmCards.find((c) => c.id === "farm-1");
assert.equal(card2?.totalBirdsPlaced, 45000);
assert.equal(card2?.cumulativeMortality, 0);
assert.equal(card2?.birdsRemaining, 45000);

// Farm detail must show ONLY Houses 1 & 2 active with 0 mortality, and Houses 3 & 4 empty
const detail2 = selectFarmDetail(cycle2Res.snapshot, "farm-1");
assert.equal(detail2?.activeFlocks.length, 1);
assert.deepEqual(detail2?.activeFlocks[0]?.houseNumbers, [1, 2]);
assert.equal(detail2?.houseCards[0]?.hasFlock, true);
assert.equal(detail2?.houseCards[0]?.birdsPlaced, 22500);
assert.equal(detail2?.houseCards[0]?.metrics?.cumulative, 0);
assert.equal(detail2?.houseCards[1]?.hasFlock, true);
assert.equal(detail2?.houseCards[2]?.hasFlock, false);
assert.equal(detail2?.houseCards[3]?.hasFlock, false);

// Mortality page must show ONLY Houses 1 & 2 with 0 existing entries
const mort2 = selectMortality(cycle2Res.snapshot, "farm-1");
assert.equal(mort2.farms[0]?.activeFlock?.houses.length, 2);
assert.equal(mort2.farms[0]?.activeFlock?.houses[0]?.existingEntries.length, 0);

// Import graph must contain ONLY active flocks
assert.equal(cycle2Res.graph.farms[0]?.flocks.length, 1);
assert.equal(cycle2Res.graph.farms[0]?.flocks[0]?.id, flock2.id);

// End Cycle 2 and re-import on the EXACT SAME date -> still gets a distinct flock id
const ended2 = applyFormWrite(cycle2Res.snapshot, { action: "completeFlock", id: flock2.id });
const cycle3Res = applyPlacementToSnapshot(ended2, {
  selections: [{ key: "3821FS::OAK RIDGE", selected: true }],
  rows: [1, 2].map((houseNo) => ({
    datePlaced: "2026-11-20",
    farmCode: "3821FS",
    farmName: "Oak Ridge",
    flockId: "3821FS",
    houseNo,
    numberSent: 23000,
  })),
});
assert.equal(cycle3Res.ok, true);
const flock3 = cycle3Res.snapshot.flocks.find((f) => f.flockStatus === "ACTIVE");
assert.ok(flock3);
assert.notEqual(flock3.id, flock1.id);
assert.notEqual(flock3.id, flock2.id);
assert.equal(new Set(cycle3Res.snapshot.flocks.map((f) => f.id)).size, 3);
assert.equal(
  new Set(cycle3Res.snapshot.houseFlocks.map((hf) => hf.id)).size,
  cycle3Res.snapshot.houseFlocks.length,
);

// 2. Split-age placement on unoccupied houses vs staggered placement
// Houses 1 & 2 are active from 2026-08-01; importing Houses 3 & 4 placed 2026-11-20 creates a separate flock
const splitAgeRes = applyPlacementToSnapshot(
  {
    ...makeBaseSnapshot(),
    flocks: [
      {
        id: "flock-old-12",
        farmId: "farm-1",
        flockNumber: "3821FS",
        flockStatus: "ACTIVE",
        placementDate: "2026-08-01",
        projectedCatchDate: "2026-09-22",
        actualCatchDate: null,
        targetMarketAge: 52,
        growthRateLbsPerDay: null,
        deletedAt: null,
      },
    ],
    houseFlocks: [1, 2].map((n) => ({
      id: `hf-old-${n}`,
      flockId: "flock-old-12",
      houseId: `h-${n}`,
      placedBirdCount: 20000,
      placementDate: "2026-08-01",
      catchDate: "2026-09-22",
      catchTime: null,
    })),
  },
  {
    selections: [{ key: "3821FS::OAK RIDGE", selected: true }],
    rows: [3, 4].map((houseNo) => ({
      datePlaced: "2026-11-20",
      farmCode: "3821FS",
      farmName: "Oak Ridge",
      flockId: "3821FS",
      houseNo,
      numberSent: 22000,
    })),
  },
);
assert.equal(splitAgeRes.ok, true);
assert.equal(splitAgeRes.createdFlocks, 1);
assert.equal(splitAgeRes.snapshot.flocks.length, 2);
const oldFlockAfterSplit = splitAgeRes.snapshot.flocks.find((f) => f.id === "flock-old-12");
const newFlockAfterSplit = splitAgeRes.snapshot.flocks.find((f) => f.id !== "flock-old-12");
assert.equal(oldFlockAfterSplit?.placementDate, "2026-08-01");
assert.equal(newFlockAfterSplit?.placementDate, "2026-11-20");
assert.equal(
  splitAgeRes.snapshot.houseFlocks.filter((hf) => hf.flockId === "flock-old-12").length,
  2,
);
assert.equal(
  splitAgeRes.snapshot.houseFlocks.filter((hf) => hf.flockId === newFlockAfterSplit?.id).length,
  2,
);

// Staggered placement 2 days apart attaches to the same active flock
const staggeredRes = applyPlacementToSnapshot(
  {
    ...makeBaseSnapshot(),
    flocks: [
      {
        id: "flock-recent-12",
        farmId: "farm-1",
        flockNumber: "3821FS",
        flockStatus: "ACTIVE",
        placementDate: "2026-11-18",
        projectedCatchDate: "2027-01-09",
        actualCatchDate: null,
        targetMarketAge: 52,
        growthRateLbsPerDay: null,
        deletedAt: null,
      },
    ],
    houseFlocks: [1, 2].map((n) => ({
      id: `hf-recent-${n}`,
      flockId: "flock-recent-12",
      houseId: `h-${n}`,
      placedBirdCount: 20000,
      placementDate: "2026-11-18",
      catchDate: "2027-01-09",
      catchTime: null,
    })),
  },
  {
    selections: [{ key: "3821FS::OAK RIDGE", selected: true }],
    rows: [3, 4].map((houseNo) => ({
      datePlaced: "2026-11-20",
      farmCode: "3821FS",
      farmName: "Oak Ridge",
      flockId: "3821FS",
      houseNo,
      numberSent: 20000,
    })),
  },
);
assert.equal(staggeredRes.ok, true);
assert.equal(staggeredRes.createdFlocks, 0);
assert.equal(staggeredRes.snapshot.flocks.length, 1);
assert.equal(
  staggeredRes.snapshot.houseFlocks.filter((hf) => hf.flockId === "flock-recent-12").length,
  4,
);

// 3. Self-healing repairDuplicateFlockIds on an already-corrupted snapshot from the old bug
const collidedFlockId = "farm-1-flock-3821FS";
const corruptedSnapshot = {
  ...makeBaseSnapshot(),
  flocks: [
    {
      id: collidedFlockId,
      farmId: "farm-1",
      flockNumber: "3821FS",
      flockStatus: "COMPLETED",
      placementDate: "2026-08-01",
      projectedCatchDate: "2026-09-22",
      actualCatchDate: "2026-09-25",
      targetMarketAge: 52,
      growthRateLbsPerDay: null,
      deletedAt: null,
    },
    {
      id: collidedFlockId,
      farmId: "farm-1",
      flockNumber: "3821FS",
      flockStatus: "ACTIVE",
      // Old bug clobbered Cycle 2's placementDate back to Cycle 1's date
      placementDate: "2026-08-01",
      projectedCatchDate: "2026-09-22",
      actualCatchDate: null,
      targetMarketAge: 52,
      growthRateLbsPerDay: null,
      deletedAt: null,
    },
  ],
  houseFlocks: [
    ...[1, 2, 3, 4].map((n) => ({
      id: `${collidedFlockId}-hf-h-${n}`,
      flockId: collidedFlockId,
      houseId: `h-${n}`,
      placedBirdCount: 20000,
      placementDate: "2026-08-01",
      catchDate: "2026-09-22",
      catchTime: null,
    })),
    ...[1, 2].map((n) => ({
      id: `${collidedFlockId}-hf-h-${n}`,
      flockId: collidedFlockId,
      houseId: `h-${n}`,
      placedBirdCount: 22500,
      placementDate: "2026-11-20",
      catchDate: "2027-01-11",
      catchTime: null,
    })),
  ],
  mortalities: [
    {
      id: "m-aug",
      houseFlockId: `${collidedFlockId}-hf-h-1`,
      mortalityDate: "2026-08-12",
      birdAgeInDays: 11,
      dailyMortalityCount: 90,
      cullCount: 10,
      totalDailyLoss: 100,
      isDraft: false,
    },
    {
      id: "m-nov",
      houseFlockId: `${collidedFlockId}-hf-h-1`,
      mortalityDate: "2026-11-23",
      birdAgeInDays: 3,
      dailyMortalityCount: 12,
      cullCount: 3,
      totalDailyLoss: 15,
      isDraft: false,
    },
  ],
};

const repaired = repairDuplicateFlockIds(corruptedSnapshot);
assert.equal(repaired.repaired, true);
assert.equal(repaired.snapshot.flocks.length, 2);
assert.equal(repaired.snapshot.houseFlocks.length, 6);
assert.equal(repaired.snapshot.mortalities.length, 2);

const repairedCompleted = repaired.snapshot.flocks.find((f) => f.flockStatus === "COMPLETED");
const repairedActive = repaired.snapshot.flocks.find((f) => f.flockStatus === "ACTIVE");
assert.ok(repairedCompleted && repairedActive);
assert.equal(repairedCompleted.id, collidedFlockId);
assert.notEqual(repairedActive.id, collidedFlockId);
assert.equal(repairedCompleted.placementDate, "2026-08-01");
assert.equal(repairedActive.placementDate, "2026-11-20");
assert.equal(repairedActive.projectedCatchDate, "2027-01-11");

const activeHfs = repaired.snapshot.houseFlocks.filter((hf) => hf.flockId === repairedActive.id);
assert.equal(activeHfs.length, 2);
assert.deepEqual(
  activeHfs.map((hf) => hf.houseId),
  ["h-1", "h-2"],
);
const activeH1 = activeHfs.find((hf) => hf.houseId === "h-1");
assert.ok(activeH1);
assert.notEqual(activeH1.id, `${collidedFlockId}-hf-h-1`);

// Mortalities split cleanly by date between the two cycles
assert.equal(
  repaired.snapshot.mortalities.find((m) => m.id === "m-aug")?.houseFlockId,
  `${collidedFlockId}-hf-h-1`,
);
assert.equal(
  repaired.snapshot.mortalities.find((m) => m.id === "m-nov")?.houseFlockId,
  activeH1.id,
);

// Idempotent & zero-allocation fast-path on already-clean snapshots
const secondPass = repairDuplicateFlockIds(repaired.snapshot);
assert.equal(secondPass.repaired, false);
assert.equal(secondPass.snapshot, repaired.snapshot);

// Selectors on the raw corrupted snapshot auto-heal and display only Cycle 2
const healedDash = selectDashboard(corruptedSnapshot);
const healedCard = healedDash?.farmCards.find((c) => c.id === "farm-1");
assert.equal(healedCard?.totalBirdsPlaced, 45000);
assert.equal(healedCard?.cumulativeMortality, 12);

const healedDetail = selectFarmDetail(corruptedSnapshot, "farm-1");
assert.equal(healedDetail?.houseCards[0]?.birdsPlaced, 22500);
assert.equal(healedDetail?.houseCards[0]?.metrics?.cumulative, 12);
assert.equal(healedDetail?.houseCards[2]?.hasFlock, false);

// 3b. Corrupted snapshot where user ended ALL flocks, then imports a fresh placement
const allEndedCorrupted = {
  ...corruptedSnapshot,
  flocks: corruptedSnapshot.flocks.map((f) => ({
    ...f,
    flockStatus: "COMPLETED",
    actualCatchDate: f.actualCatchDate ?? "2026-11-30",
  })),
};
const afterEndedImport = applyPlacementToSnapshot(allEndedCorrupted, {
  selections: [{ key: "3821FS::OAK RIDGE", selected: true }],
  rows: [1, 2, 3, 4].map((houseNo) => ({
    datePlaced: "2026-12-03",
    farmCode: "3821FS",
    farmName: "Oak Ridge",
    flockId: "3821FS",
    houseNo,
    numberSent: 21000,
  })),
});
assert.equal(afterEndedImport.ok, true);
assert.equal(afterEndedImport.snapshot.flocks.length, 3);
assert.equal(new Set(afterEndedImport.snapshot.flocks.map((f) => f.id)).size, 3);
assert.equal(
  new Set(afterEndedImport.snapshot.houseFlocks.map((hf) => hf.id)).size,
  afterEndedImport.snapshot.houseFlocks.length,
);
const dashAfterEnded = selectDashboard(afterEndedImport.snapshot);
const cardAfterEnded = dashAfterEnded?.farmCards.find((c) => c.id === "farm-1");
assert.equal(cardAfterEnded?.totalBirdsPlaced, 84000);
assert.equal(cardAfterEnded?.cumulativeMortality, 0);

const healedMort = selectMortality(corruptedSnapshot, "farm-1");
assert.equal(healedMort.farms[0]?.activeFlock?.houses.length, 2);
assert.equal(healedMort.farms[0]?.activeFlock?.houses[0]?.existingEntries.length, 1);
assert.equal(
  healedMort.farms[0]?.activeFlock?.houses[0]?.existingEntries[0]?.mortalityDate,
  "2026-11-23",
);

// 4. aliasesFromImportGraph never aliases an ACTIVE local flock onto a COMPLETED server flock
const aliasResult = aliasesFromImportGraph(
  {
    farms: [
      {
        key: "3821FS::OAK RIDGE",
        farmId: "farm-1",
        farmName: "Oak Ridge",
        farmNumber: "3821FS",
        houses: [{ id: "h-1", houseNumber: 1 }],
        flocks: [
          {
            id: "local-flock-farm-1-3821FS-20261120",
            flockNumber: "3821FS",
            flockStatus: "ACTIVE",
            placementDate: "2026-11-20",
            houseFlocks: [{ id: "local-flock-farm-1-3821FS-20261120-hf-h-1", houseId: "h-1" }],
          },
        ],
      },
    ],
  },
  {
    farms: [
      {
        key: "3821FS::OAK RIDGE",
        farmId: "farm-1",
        farmName: "Oak Ridge",
        farmNumber: "3821FS",
        houses: [{ id: "h-1", houseNumber: 1 }],
        flocks: [
          {
            id: "srv-completed-old",
            flockNumber: "3821FS",
            flockStatus: "COMPLETED",
            placementDate: "2026-08-01",
            houseFlocks: [{ id: "srv-hf-old-1", houseId: "h-1" }],
          },
          {
            id: "srv-active-new",
            flockNumber: "3821FS",
            flockStatus: "ACTIVE",
            placementDate: "2026-11-20",
            houseFlocks: [{ id: "srv-hf-new-1", houseId: "h-1" }],
          },
        ],
      },
    ],
  },
);
assert.equal(resolveAlias(aliasResult, "local-flock-farm-1-3821FS-20261120"), "srv-active-new");
assert.equal(
  resolveAlias(aliasResult, "local-flock-farm-1-3821FS-20261120-hf-h-1"),
  "srv-hf-new-1",
);

console.log("placement-flock-isolation: ok");
