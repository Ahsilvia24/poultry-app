import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");

assert.ok(existsSync(join(root, "src/lib/offline/buildSnapshot.ts")));
assert.ok(existsSync(join(root, "src/app/api/offline/snapshot/route.ts")));
assert.ok(existsSync(join(root, "src/lib/pdf-text-extract-client.ts")));
assert.ok(existsSync(join(root, "src/lib/offline/selectFarmDetail.ts")));
assert.ok(existsSync(join(root, "src/lib/offline/selectLfo.ts")));
assert.ok(existsSync(join(root, "src/lib/offline/selectTools.ts")));
assert.ok(existsSync(join(root, "src/lib/offline/applyLocal.ts")));
assert.ok(existsSync(join(root, "src/lib/offline/selectReports.ts")));
assert.ok(existsSync(join(root, "src/lib/offline/applyWrites.ts")));
assert.ok(existsSync(join(root, "src/lib/offline/remapIds.ts")));

const layout = read("src/app/(dashboard)/layout.tsx");
assert.match(layout, /OfflineProvider/);
assert.match(layout, /OfflineNavProvider/);

const provider = read("src/components/OfflineProvider.tsx");
assert.match(provider, /loadLocalSnapshot/);
assert.match(provider, /patchSnapshot/);
assert.match(provider, /persistOwnerFarms/);
assert.match(provider, /loadIdAliases/);
// Local writes must not auto-flush (flaky cell used to hang End Flock / farm edits).
assert.doesNotMatch(provider, /void flushOutbox/);
assert.match(provider, /uploadLeftoverWrites/);
assert.match(provider, /syncPhoneToWebsite/);
assert.doesNotMatch(provider, /pullRemoteSnapshot/);
// End Flock / other queue() edits must bump phoneWrites so a slow IndexedDB
// hydrate cannot paint the old ACTIVE flock back over COMPLETED.
assert.match(
  provider,
  /const patchSnapshot = useCallback\([\s\S]*?phoneWrites\.current \+= 1[\s\S]*?\}, \[queuePersist\]\)/,
);

const flush = read("src/lib/offline/flushOutbox.ts");
assert.match(flush, /updateHouseTemp/);
assert.match(flush, /updateSettings/);
assert.match(flush, /formWrite/);
assert.match(flush, /flushFormWrite/);
assert.match(flush, /remapOutboxItem/);
assert.match(flush, /saveIdAliases/);

const farmPage = read("src/app/(dashboard)/farms/[id]/page.tsx");
assert.match(farmPage, /FarmDetailClient/);
assert.doesNotMatch(farmPage, /prisma\.farm\.findFirst/);

const settingsPage = read("src/app/(dashboard)/settings/page.tsx");
assert.match(settingsPage, /SettingsScreen/);

const lfoPage = read("src/app/(dashboard)/lfo/page.tsx");
assert.match(lfoPage, /LfoPageClient/);

const lfoHub = read("src/components/LfoHub.tsx");
assert.match(lfoHub, /useOfflineNav/);
assert.match(lfoHub, /writeReplicaUrl/);
assert.match(lfoHub, /nav\.replace\(href\)/);
assert.doesNotMatch(lfoHub, /useRouter|router\.replace/);

const toolsPage = read("src/app/(dashboard)/tools/page.tsx");
assert.match(toolsPage, /ToolsPageClient/);

const reportsPage = read("src/app/(dashboard)/reports/page.tsx");
assert.match(reportsPage, /ReportsPageClient/);
assert.doesNotMatch(reportsPage, /prisma\./);

const houseCard = read("src/components/HouseCard.tsx");
assert.match(houseCard, /applyHouseTemp/);
assert.match(houseCard, /updateHouseTemp/);

const types = read("src/lib/offline/types.ts");
assert.match(types, /OFFLINE_SNAPSHOT_VERSION = 2/);
assert.match(types, /houses: OfflineHouse/);
assert.match(types, /lfos: OfflineLfo/);

const importUi = read("src/components/DashboardScheduleImport.tsx");
assert.match(importUi, /extractPlacementRowsOnDevice/);
assert.match(importUi, /extractCatchRowsOnDevice/);
assert.match(importUi, /previewPlacementRowsLocal/);
assert.match(importUi, /applyPlacementToSnapshot/);
assert.match(importUi, /applyCatchToSnapshot/);
assert.match(importUi, /graph: applied\.graph/);
assert.match(importUi, /applyPlacementToSnapshot\(current/);
assert.match(importUi, /Logs, checklists/);
assert.match(importUi, /Need Wi-Fi once to finish downloading the import reader/);
assert.doesNotMatch(importUi, /settlement/);
assert.match(read("src/lib/offline/warmOfflineAssets.ts"), /pdf-text-extract-client/);
assert.match(read("src/lib/offline/warmOfflineAssets.ts"), /import\("unpdf"\)/);
assert.match(read("src/lib/offline/warmOfflineAssets.ts"), /serviceForms\/sharePdf/);
assert.match(read("src/lib/offline/warmOfflineAssets.ts"), /service-forms\/service-report\.pdf/);
assert.match(read("src/components/OfflineProvider.tsx"), /warmOfflineAssets/);
assert.doesNotMatch(read("src/lib/schedule-import-types.ts"), /settlement/);
assert.equal(existsSync(join(root, "src/components/SettlementExampleUpload.tsx")), false);
assert.equal(existsSync(join(root, "src/components/SettlementForm.tsx")), false);
assert.equal(existsSync(join(root, "src/components/PerformanceForm.tsx")), false);
assert.equal(existsSync(join(root, "src/app/actions/settlement-upload.ts")), false);
assert.doesNotMatch(read("src/app/actions/ops.ts"), /saveFlockSettlementAction/);
assert.doesNotMatch(read("src/lib/validations/index.ts"), /flockSettlementSchema/);
assert.match(importUi, /extractPlacementRowsOnDevice/);
assert.match(read("src/lib/placement-import/extract-client.ts"), /pdf-text-extract-client/);
assert.match(read("src/lib/catch-import/extract-client.ts"), /pdf-text-extract-client/);

const extractClient = read("src/lib/pdf-text-extract-client.ts");
assert.match(extractClient, /import\("unpdf"\)/);
assert.doesNotMatch(extractClient, /webpackMode: "eager"/);
assert.match(flush, /aliasesFromImportGraph/);

const { extractPlacementRowsOnDevice } = await import(
  join(root, "src/lib/placement-import/extract-client.ts")
);
const { groupPlacementFarms } = await import(join(root, "src/lib/placement-import/parse.ts"));
const { previewPlacementRowsLocal } = await import(join(root, "src/lib/offline/previewImport.ts"));
const { snapshotHasFarmGraph, isReplicaHref } = await import(
  join(root, "src/lib/offline/hasFarmGraph.ts")
);
const { applyHouseTemp, applySettings, settingsWriteFromForm } = await import(
  join(root, "src/lib/offline/applyLocal.ts")
);
const { selectFarmDetail } = await import(join(root, "src/lib/offline/selectFarmDetail.ts"));
const { selectFarmTiles } = await import(join(root, "src/lib/offline/selectFarms.ts"));
const { selectLfo, selectLfoEdit } = await import(join(root, "src/lib/offline/selectLfo.ts"));
const { selectTools } = await import(join(root, "src/lib/offline/selectTools.ts"));
const { selectReports } = await import(join(root, "src/lib/offline/selectReports.ts"));
const { applyFormWrite } = await import(join(root, "src/lib/offline/applyWrites.ts"));
const {
  aliasesFromCreateFarm,
  aliasesFromImportGraph,
  canReplaceReplicaWithRemote,
  resolveReplicaId,
  inferImportGraphFromSnapshot,
  remapFormWrite,
  remapOutboxItem,
  resolveAlias,
} = await import(join(root, "src/lib/offline/remapIds.ts"));
const { localImportFarmId } = await import(join(root, "src/lib/offline/formPairs.ts"));
const { applyCatchToSnapshot, applyPlacementToSnapshot } = await import(
  join(root, "src/lib/offline/applyImport.ts")
);
const { SERVICE_FORM_TEMPLATE_URLS, collectWarmAssetUrls } = await import(
  join(root, "src/lib/offline/warmOfflineAssets.ts")
);
assert.deepEqual([...SERVICE_FORM_TEMPLATE_URLS], [
  "/service-forms/placement.pdf",
  "/service-forms/prebrood.pdf",
  "/service-forms/service-report.pdf",
]);
assert.ok(collectWarmAssetUrls().includes("/service-forms/service-report.pdf"));

const pdfBytes = readFileSync(
  join(root, "src/lib/placement-import/fixtures/weekly-chick-placement-9-5-26.pdf"),
);
const rows = await extractPlacementRowsOnDevice({
  bytes: pdfBytes,
  fileName: "9-5-26 Placement Schedule (2).pdf",
  mimeType: "application/pdf",
});
assert.equal(rows.length, 94, `on-device PDF rows ${rows.length}`);
const farms = groupPlacementFarms(rows);
assert.equal(farms.length, 21);
const preview = previewPlacementRowsLocal(rows, []);
assert.equal(preview.length, 21);
assert.ok(preview.every((farm) => farm.isMyFarm === false));
const unmatched = preview[0];
assert.ok(unmatched);

assert.equal(isReplicaHref("/"), true);
assert.equal(isReplicaHref("/farms"), true);
assert.equal(isReplicaHref("/farms/abc"), true);
assert.equal(isReplicaHref("/farms/new"), true);
assert.equal(isReplicaHref("/farms/abc/service"), true);
assert.equal(isReplicaHref("/farms/abc/service/report"), true);
assert.equal(isReplicaHref("/farms/abc/service/prebrood"), true);
assert.equal(isReplicaHref("/farms/abc/visits"), true);
assert.equal(isReplicaHref("/farms/abc/visits/new"), true);
assert.equal(isReplicaHref("/farms/abc/visits/visit-1"), true);
assert.equal(isReplicaHref("/farms/abc/generators"), true);
assert.equal(isReplicaHref("/farms/abc/issues"), true);
assert.equal(isReplicaHref("/farms/abc/issues/new"), true);
assert.equal(isReplicaHref("/farms/abc/issues/issue-1"), true);
assert.equal(isReplicaHref("/farms/abc/weight-projection"), true);
assert.equal(isReplicaHref("/farms/abc/litter"), false);
assert.equal(isReplicaHref("/farms/abc/litter/new"), false);
assert.equal(isReplicaHref("/farms/abc/litter/event-1"), false);
assert.equal(isReplicaHref("/farms/abc/feed"), true);
assert.equal(isReplicaHref("/farms/abc/feed/new"), true);
assert.equal(isReplicaHref("/farms/abc/feed/delivery-1"), true);
assert.equal(isReplicaHref("/lfo?farmId=abc"), true);
assert.equal(isReplicaHref("/lfo/new"), true);
assert.equal(isReplicaHref("/lfo/new/farm-1"), true);
assert.equal(isReplicaHref("/lfo/abc"), true);
assert.equal(isReplicaHref("/lfo/lfo-1"), true);
assert.equal(isReplicaHref("/mortality"), true);
assert.equal(isReplicaHref("/service/forms"), true);
assert.equal(isReplicaHref("/service/forms?fromFarm=farm-1"), true);
assert.equal(isReplicaHref("/reports"), true);
assert.equal(isReplicaHref("/reports?type=mortality"), true);
assert.equal(isReplicaHref("/history"), true);
assert.equal(isReplicaHref("/history?farmId=farm-1"), true);
assert.equal(isReplicaHref("/history/farm-1"), true);

const snapshot = {
  version: 2,
  userId: "user-1",
  userName: "Alex",
  userEmail: "alex@example.com",
  pulledAt: "2026-09-11T12:00:00.000Z",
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
      farmNumber: "12",
      phoneNumber: null,
      isActive: true,
      deletedAt: null,
      notes: null,
      numberOfHouses: 2,
      numberOfGenerators: 2,
      address: null,
      city: null,
      state: null,
      zipCode: null,
    },
  ],
  houses: [
    {
      id: "house-1",
      farmId: "farm-1",
      houseNumber: 1,
      squareFootage: 20000,
      totalFanCFM: 100000,
      totalPowerCFM: null,
      numberOfFans: 10,
      notes: null,
      loggedTemp: null,
      loggedTempAt: null,
      deletedAt: null,
    },
    {
      id: "house-2",
      farmId: "farm-1",
      houseNumber: 2,
      squareFootage: 20000,
      totalFanCFM: 100000,
      totalPowerCFM: null,
      numberOfFans: 10,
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
      flockNumber: "A1",
      flockStatus: "ACTIVE",
      placementDate: "2026-08-01T00:00:00.000Z",
      projectedCatchDate: "2026-09-22T00:00:00.000Z",
      actualCatchDate: null,
      targetMarketAge: 52,
      growthRateLbsPerDay: 0.15,
      deletedAt: null,
    },
  ],
  houseFlocks: [
    {
      id: "hf-1",
      flockId: "flock-1",
      houseId: "house-1",
      placedBirdCount: 20000,
      placementDate: "2026-08-01",
      catchDate: "2026-09-22",
      catchTime: "22:00",
    },
    {
      id: "hf-2",
      flockId: "flock-1",
      houseId: "house-2",
      placedBirdCount: 20000,
      placementDate: "2026-08-01",
      catchDate: "2026-09-22",
      catchTime: "23:00",
    },
  ],
  mortalities: [
    {
      id: "m-1",
      houseFlockId: "hf-1",
      mortalityDate: "2026-08-02",
      birdAgeInDays: 1,
      dailyMortalityCount: 10,
      cullCount: 0,
      totalDailyLoss: 10,
      isDraft: false,
    },
  ],
  visits: [
    {
      id: "visit-1",
      farmId: "farm-1",
      flockId: "flock-1",
      visitDate: "2026-09-10",
      visitType: "ROUTINE_SERVICE",
      birdAgeInDays: 40,
      generalBirdCondition: "Healthy",
      followUpRequired: false,
      followUpDate: null,
      notes: null,
      loggedAt: "2026-09-10T14:00:00.000Z",
    },
  ],
  issues: [],
  litterEvents: [],
  feedDeliveries: [],
  lfos: [
    {
      id: "lfo-1",
      farmId: "farm-1",
      flockId: "flock-1",
      orderDate: "2026-09-10",
      orderTime: "08:00",
      consumptionRate: 0.45,
      calculatedAt: "2026-09-10T13:00:00.000Z",
      notes: null,
      createdAt: "2026-09-10T13:00:00.000Z",
    },
  ],
  lfoInventories: [
    {
      id: "inv-1",
      lastFeedOrderId: "lfo-1",
      houseId: "house-1",
      binAPounds: 8000,
      binBPounds: 8000,
      headCount: 19990,
      feedUpAt: "2026-09-21T17:00:00.000Z",
    },
  ],
  generatorLogs: [],
  dashboard: null,
};

assert.equal(snapshotHasFarmGraph(snapshot), true);
assert.equal(snapshotHasFarmGraph({ ...snapshot, houses: undefined }), false);

const tiles = selectFarmTiles(snapshot);
assert.equal(tiles.length, 1);
assert.equal(tiles[0].houseCount, 2);
assert.ok(tiles[0].flockAges.length > 0);

const deletedFarm = applyFormWrite(snapshot, { action: "deleteFarm", farmId: "farm-1" });
assert.ok(deletedFarm.farms[0]?.deletedAt);
assert.equal(selectFarmTiles(deletedFarm).length, 0);
assert.equal(selectFarmDetail(deletedFarm, "farm-1"), null);

const detail = selectFarmDetail(snapshot, "farm-1");
assert.ok(detail);
assert.equal(detail.farm.farmName, "Oak Ridge");
assert.equal(detail.houses.length, 2);
assert.equal(detail.houseCards.length, 2);
assert.equal(detail.houseCards[0].hasFlock, true);
assert.equal(detail.houseCards[0].birdsPlaced, 20000);
assert.equal(selectFarmDetail(snapshot, "missing"), null);

const warmed = applyHouseTemp(snapshot, {
  farmId: "farm-1",
  houseId: "house-1",
  temp: "86",
  dateKey: "2026-09-11",
});
assert.equal(warmed.houses[0].loggedTemp, "86");
assert.equal(warmed.houses[0].loggedTempAt, "2026-09-11");
assert.equal(snapshot.houses[0].loggedTemp, null);

const renamed = applySettings(snapshot, {
  name: "Alex Silvia",
  farmOrder: "age_desc",
  dailyMortalityWarningPct: 0.2,
  dailyMortalityCriticalPct: 0.4,
  sevenDayMortalityWarningPct: 1.1,
  sevenDayMortalityCriticalPct: 2.2,
  alertRisingThreeDays: false,
  appTimeZone: "America/New_York",
  defaultMarketAgeDays: 49,
  notifyEmail: false,
  notifyInApp: true,
});
assert.equal(renamed.userName, "Alex Silvia");
assert.equal(renamed.settings.appTimeZone, "America/New_York");
assert.equal(renamed.settings.defaultMarketAgeDays, 49);
assert.equal(renamed.settings.alertRisingThreeDays, false);
assert.equal(renamed.settings.defaultConsumptionRate, 0.45);
assert.equal(renamed.settings.defaultEfc, 1.75);

const wpDefaults = applySettings(snapshot, {
  name: "Alex Silvia",
  farmOrder: "age_desc",
  dailyMortalityWarningPct: 0.2,
  dailyMortalityCriticalPct: 0.4,
  sevenDayMortalityWarningPct: 1.1,
  sevenDayMortalityCriticalPct: 2.2,
  alertRisingThreeDays: false,
  appTimeZone: "America/New_York",
  defaultMarketAgeDays: 49,
  notifyEmail: false,
  notifyInApp: true,
  defaultConsumptionRate: 0.5,
  defaultEfc: 1.7,
});
assert.equal(wpDefaults.settings.defaultConsumptionRate, 0.5);
assert.equal(wpDefaults.settings.defaultEfc, 1.7);

function sampleSettingsForm(alert) {
  const form = new FormData();
  form.set("name", "Alex");
  form.set("farmOrder", "age_desc");
  form.set("dailyMortalityWarningPct", "0.15");
  form.set("dailyMortalityCriticalPct", "0.3");
  form.set("sevenDayMortalityWarningPct", "1");
  form.set("sevenDayMortalityCriticalPct", "2");
  form.set("alertRisingThreeDays", alert);
  form.set("appTimeZone", "America/Chicago");
  form.set("defaultMarketAgeDays", "52");
  form.set("notifyInApp", "on");
  form.set("lfoFeedUpHoursBeforeCatch", "5");
  form.set("lfoFeedOffHoursBeforeCatch", "10");
  return form;
}
assert.equal(settingsWriteFromForm(sampleSettingsForm("on")).alertRisingThreeDays, true);
assert.equal(settingsWriteFromForm(sampleSettingsForm("off")).alertRisingThreeDays, false);
assert.equal(settingsWriteFromForm(sampleSettingsForm("on")).defaultConsumptionRate, 0.45);
assert.equal(settingsWriteFromForm(sampleSettingsForm("on")).defaultEfc, 1.75);

const lfo = selectLfo(snapshot, "farm-1");
assert.equal(lfo.farms.length, 1);
assert.equal(lfo.farms[0].houses.length, 2);
assert.equal(lfo.savedLfos.length, 1);
assert.equal(lfo.savedLfos[0].farmName, "Oak Ridge");
assert.equal(lfo.initialFarmId, "farm-1");

const tools = selectTools(snapshot, "farm-1");
assert.equal(tools.farms.length, 1);
assert.equal(tools.weightFarms.length, 1);
assert.equal(tools.weightFarms[0].houses.length, 2);
assert.equal(tools.initialFarmId, "farm-1");

const fieldLog = selectReports(snapshot, { type: "field-log", from: "2026-09-08", to: "2026-09-14" });
assert.equal(fieldLog.type, "field-log");
assert.ok((fieldLog.fieldLog?.weeks.length ?? 0) >= 1);

const mortReport = selectReports(snapshot, { type: "mortality", from: "2026-08-01", to: "2026-09-11" });
assert.ok((mortReport.mortality?.byHouse.length ?? 0) >= 1);

const historyAsFieldLog = selectReports(snapshot, { type: "history", farmId: "farm-1" });
assert.equal(historyAsFieldLog.type, "field-log");
assert.equal(historyAsFieldLog.history, undefined);

const withVisit = applyFormWrite(snapshot, {
  action: "createVisit",
  id: "local-visit-1",
  farmId: "farm-1",
  fields: {
    farmId: "farm-1",
    visitDate: "2026-09-11",
    visitType: "PREBROOD",
    notes: "Walked houses",
  },
});
assert.equal(withVisit.visits[0].id, "local-visit-1");
assert.equal(withVisit.visits[0].visitType, "PREBROOD");
assert.equal(snapshot.visits.length, 1);

const named = applyFormWrite(snapshot, {
  action: "updateFarm",
  farmId: "farm-1",
  fields: { farmName: "Oak Ridge West", growerName: "Pat", farmNumber: "12" },
});
assert.equal(named.farms[0].farmName, "Oak Ridge West");

const emptyFarm = {
  ...snapshot,
  farms: [
    ...snapshot.farms,
    {
      ...snapshot.farms[0],
      id: "farm-2",
      farmName: "Empty",
      numberOfHouses: 1,
    },
  ],
  houses: [
    ...snapshot.houses,
    { ...snapshot.houses[0], id: "house-3", farmId: "farm-2", houseNumber: 1 },
  ],
};
const withFlock = applyFormWrite(emptyFarm, {
  action: "createFlock",
  farmId: "farm-2",
  fields: {
    flockNumber: "B2",
    placementDate: "2026-09-11",
    projectedCatchDate: "2026-11-02",
    targetMarketAge: "52",
    flockStatus: "ACTIVE",
    houseId: "house-3",
    placedBirdCount: "18000",
  },
});
assert.equal(withFlock.flocks.some((flock) => flock.flockNumber === "B2"), true);
assert.equal(
  withFlock.houseFlocks.some((hf) => hf.houseId === "house-3" && hf.placedBirdCount === 18000),
  true,
);

const draftSaved = applyFormWrite(snapshot, {
  action: "saveServiceDraft",
  farmId: "farm-1",
  fields: { formKind: "service_report" },
  extra: { kind: "service_report", date: "2026-09-11", comments: "Draft", farmName: "Oak Ridge" },
});
assert.equal(draftSaved.serviceFormDrafts?.length, 1);
assert.equal(draftSaved.serviceFormDrafts?.[0].formKind, "service_report");

const completed = applyFormWrite(draftSaved, {
  action: "completeServiceForm",
  id: "local-service-1",
  farmId: "farm-1",
  extra: { kind: "service_report", date: "2026-09-11", comments: "Done", farmName: "Oak Ridge" },
});
assert.equal(completed.serviceFormDrafts?.length, 0);
assert.equal(completed.serviceForms?.[0].id, "local-service-1");
assert.equal(completed.visits[0].visitType, "ROUTINE_SERVICE");
assert.equal(completed.visits[0].notes, null);

const { selectServiceFarmPicker, selectServiceFarmContext } = await import(
  join(root, "src/lib/offline/selectServiceFarm.ts")
);
const picker = selectServiceFarmPicker(completed, "farm-1");
assert.ok(picker);
assert.equal(picker.completed.length, 1);
assert.equal(picker.draftKinds.length, 0);
const serviceCtx = selectServiceFarmContext(snapshot, "farm-1");
assert.ok(serviceCtx);
assert.equal(serviceCtx.farmName, "Oak Ridge");
assert.equal(serviceCtx.detail.houses.length, 2);

const nav = read("src/components/AppNav.tsx");
assert.doesNotMatch(nav, /Settlement/);
const settlementPage = read("src/app/(dashboard)/settlement/page.tsx");
assert.match(settlementPage, /redirect\("\/"\)/);
assert.equal(existsSync(join(root, "src/components/FarmHistoryView.tsx")), false);
assert.match(read("src/lib/offline/buildSnapshot.ts"), /serviceForms/);
assert.match(read("src/lib/offline/buildSnapshot.ts"), /followUpCompletions/);
assert.match(read("src/components/AddFlockSection.tsx"), /createFlock/);
assert.match(read("src/components/serviceForms/useServiceFormSave.ts"), /saveServiceDraft/);
assert.match(read("src/components/OfflineNav.tsx"), /selectServiceFarmPicker/);
assert.match(read("src/components/NewFarmForm.tsx"), /createFarm/);
assert.match(read("src/components/CompleteFlockPicker.tsx"), /completeFlock/);
assert.match(read("src/components/WeightProjectionTile.tsx"), /updateWeightProjection/);
assert.match(read("src/components/DashboardFarmCards.tsx"), /deactivateFarm/);
assert.match(read("src/components/OfflineNav.tsx"), /selectMortality/);
assert.match(read("src/components/OfflineNav.tsx"), /DashboardHome/);
assert.match(read("src/components/OfflineNav.tsx"), /selectDashboard/);
assert.match(read("src/components/DashboardHome.tsx"), /selectDashboard/);
assert.match(read("src/components/OfflineNav.tsx"), /pathname === "\/"/);
assert.match(read("src/components/ui.tsx"), /export function BackCaret/);
assert.match(read("src/components/FarmDetailView.tsx"), /BackCaret/);
assert.doesNotMatch(read("src/components/AddFlockSection.tsx"), /Processing plant/);
assert.match(read("src/components/AddFlockSection.tsx"), />Propagate</);
assert.match(read("src/components/AddFlockSection.tsx"), /onPropagateChange/);
assert.match(read("src/components/MortalityEntryForm.tsx"), /setMortField\(\{ kind: "mortality", age: jumpTo\.age \}\)/);
assert.match(read("src/components/MortalityEntryForm.tsx"), /useReplicaNavigate/);
assert.match(read("src/components/MortalityEntryForm.tsx"), /openReplica\(`/);
assert.match(read("src/components/MortalityEntryForm.tsx"), /focusHouseFlockId/);
assert.doesNotMatch(read("src/components/MortalityEntryForm.tsx"), /router\.push\(`\/farms\//);
assert.match(read("src/components/OfflineNav.tsx"), /selectLfoEdit/);
assert.match(read("src/components/SavedLfoRow.tsx"), /ReplicaLink/);
assert.match(read("src/components/LfoEditView.tsx"), /updateLfo/);
assert.match(read("src/components/FarmOpsForms.tsx"), /deleteFlock/);
assert.equal(existsSync(join(root, "src/components/FarmHistoryReplica.tsx")), false);

const createdFarm = applyFormWrite(snapshot, {
  action: "createFarm",
  id: "local-farm-9",
  farmId: "local-farm-9",
  fields: { farmName: "New Place", growerName: "Pat", numberOfHouses: "3" },
});
assert.equal(createdFarm.farms.some((farm) => farm.id === "local-farm-9"), true);
assert.equal(createdFarm.houses.filter((house) => house.farmId === "local-farm-9").length, 3);
assert.ok(createdFarm.houses.some((house) => house.id === "local-farm-9-h-1"));
assert.ok(createdFarm.houses.some((house) => house.id === "local-farm-9-h-3"));

const renamedOffline = applyFormWrite(createdFarm, {
  action: "updateFarm",
  farmId: "local-farm-9",
  fields: { farmName: "New Place East", growerName: "Pat", farmNumber: "88" },
});
assert.equal(
  renamedOffline.farms.find((farm) => farm.id === "local-farm-9")?.farmName,
  "New Place East",
);

const createAliases = aliasesFromCreateFarm({
  localFarmId: "local-farm-9",
  serverFarmId: "farm-server-9",
  localHouses: createdFarm.houses.filter((house) => house.farmId === "local-farm-9"),
  serverHouses: [
    { id: "house-server-1", houseNumber: 1 },
    { id: "house-server-2", houseNumber: 2 },
    { id: "house-server-3", houseNumber: 3 },
  ],
});
assert.equal(resolveAlias(createAliases, "local-farm-9"), "farm-server-9");
assert.equal(resolveAlias(createAliases, "local-farm-9-h-2"), "house-server-2");
assert.equal(
  resolveReplicaId(createAliases, createdFarm.farms, "local-farm-9"),
  "local-farm-9",
  "phone still has the local farm after the website id is aliased",
);
assert.ok(selectFarmDetail(createdFarm, resolveReplicaId(createAliases, createdFarm.farms, "local-farm-9")));

const remappedEdit = remapFormWrite(
  {
    action: "updateFarm",
    farmId: "local-farm-9",
    fields: { farmName: "New Place East", farmId: "local-farm-9" },
  },
  createAliases,
);
assert.equal(remappedEdit.farmId, "farm-server-9");
assert.equal(remappedEdit.fields?.farmId, "farm-server-9");

const remappedHouse = remapFormWrite(
  {
    action: "updateHouse",
    id: "local-farm-9-h-1",
    farmId: "local-farm-9",
    fields: { houseNumber: "1", squareFootage: "31000" },
  },
  createAliases,
);
assert.equal(remappedHouse.id, "house-server-1");
assert.equal(remappedHouse.farmId, "farm-server-9");

const remappedOutbox = remapOutboxItem(
  {
    id: "outbox-1",
    createdAt: "2026-09-12T00:00:00.000Z",
    kind: "formWrite",
    payload: {
      action: "updateFarm",
      farmId: "local-farm-9",
      fields: { farmName: "New Place East" },
    },
  },
  createAliases,
);
assert.equal(remappedOutbox.payload.farmId, "farm-server-9");
assert.equal(canReplaceReplicaWithRemote(snapshot, 1), false);
assert.equal(canReplaceReplicaWithRemote(snapshot, 0), false);
assert.equal(canReplaceReplicaWithRemote(null, 0), true);
assert.equal(canReplaceReplicaWithRemote({ ...snapshot, settings: null }, 0), false);
assert.equal(canReplaceReplicaWithRemote(deletedFarm, 0), false);

const farmActions = read("src/app/actions/farms.ts");
assert.match(farmActions, /if \(options\?\.skipRedirect\) return \{ success: true as const, id: farm\.id, houses \}/);
assert.match(farmActions, /return \{ success: true as const, id: house\.id \}/);
assert.match(farmActions, /houseFlocks/);
assert.match(read("src/components/OfflineNav.tsx"), /resolveReplicaId/);
assert.match(read("src/components/FarmDetailClient.tsx"), /resolveReplicaId/);

const ended = applyFormWrite(snapshot, { action: "completeFlock", id: "flock-1" });
assert.equal(ended.flocks[0].flockStatus, "COMPLETED");
const revived = applyFormWrite(ended, { action: "reactivateFlock", id: "flock-1" });
assert.equal(revived.flocks[0].flockStatus, "ACTIVE");
const stillActive = applyFormWrite(snapshot, { action: "deleteFlock", id: "flock-1" });
assert.equal(stillActive.flocks[0].deletedAt, null);
const removedFlock = applyFormWrite(ended, { action: "deleteFlock", id: "flock-1" });
assert.ok(removedFlock.flocks[0].deletedAt);
assert.equal(selectReports(removedFlock, { type: "history", farmId: "farm-1" }).type, "field-log");

const lfoEdit = selectLfoEdit(snapshot, "lfo-1");
assert.ok(lfoEdit);
assert.equal(lfoEdit.displayName, "Oak Ridge");
assert.equal(lfoEdit.houses.length, 2);
assert.equal(lfoEdit.houses[0].binAPounds, 8000);
assert.equal(lfoEdit.houses[0].headCount, 19990);
const editedLfo = applyFormWrite(snapshot, {
  action: "updateLfo",
  id: "lfo-1",
  farmId: "farm-1",
  fields: {
    orderDate: "2026-09-11",
    orderTime: "09:00",
    consumptionRate: "0.5",
    houseId: "house-1",
    binAPounds: "7000",
    binBPounds: "6000",
    feedUpAt: "2026-09-21T17:00",
  },
});
assert.equal(editedLfo.lfos[0].orderDate, "2026-09-11");
assert.equal(editedLfo.lfos[0].consumptionRate, 0.5);
assert.equal(editedLfo.lfoInventories.find((inv) => inv.houseId === "house-1")?.binAPounds, 7000);
assert.equal(editedLfo.lfoInventories.find((inv) => inv.houseId === "house-1")?.headCount, 19990);
const copiedLfo = applyFormWrite(snapshot, {
  action: "saveAsNewLfo",
  id: "local-lfo-2",
  farmId: "farm-1",
  fields: {
    orderDate: "2026-09-12",
    orderTime: "10:00",
    consumptionRate: "0.45",
    houseId: "house-1",
    binAPounds: "5000",
    binBPounds: "5000",
  },
  extra: { fromLfoId: "lfo-1" },
});
assert.equal(copiedLfo.lfos.length, 2);
assert.equal(copiedLfo.lfos[0].id, "local-lfo-2");
assert.equal(copiedLfo.lfos[0].orderDate, "2026-09-12");
assert.equal(selectLfoEdit(copiedLfo, "local-lfo-2")?.orderDate, "2026-09-12");

const renamedHouse = applyFormWrite(snapshot, {
  action: "updateHouse",
  id: "house-2",
  farmId: "farm-1",
  fields: { flockNumber: "B9", houseNumber: "2", squareFootage: "20000" },
});
assert.equal(
  renamedHouse.houseFlocks.find((hf) => hf.houseId === "house-2")?.flockId !== "flock-1",
  true,
);
assert.equal(
  renamedHouse.flocks.some((flock) => flock.flockNumber === "B9" && flock.flockStatus === "ACTIVE"),
  true,
);

const weighted = applyFormWrite(
  {
    ...snapshot,
    flocks: [
      ...snapshot.flocks,
      {
        ...snapshot.flocks[0],
        id: "flock-2",
        flockNumber: "B2",
        growthRateLbsPerDay: 0.11,
      },
      {
        ...snapshot.flocks[0],
        id: "flock-done",
        flockNumber: "OLD",
        flockStatus: "COMPLETED",
        growthRateLbsPerDay: 0.09,
      },
    ],
  },
  {
    action: "updateWeightProjection",
    id: "flock-1",
    farmId: "farm-1",
    fields: { growthRateLbsPerDay: "0.18" },
  },
);
assert.equal(weighted.flocks.find((flock) => flock.id === "flock-1").growthRateLbsPerDay, 0.18);
assert.equal(weighted.flocks.find((flock) => flock.id === "flock-2").growthRateLbsPerDay, 0.18);
assert.equal(weighted.flocks.find((flock) => flock.id === "flock-done").growthRateLbsPerDay, 0.09);
assert.equal(weighted.farms.find((farm) => farm.id === "farm-1").growthRateLbsPerDay, 0.18);
const weightedTools = selectTools(weighted, "farm-1");
assert.equal(weightedTools.weightFarms[0].growthRateLbsPerDay, 0.18);
assert.ok(
  weightedTools.weightFarms[0].houses.every((house) => house.growthRateLbsPerDay === 0.18),
);

const inactive = applyFormWrite(
  {
    ...snapshot,
    dashboard: {
      stats: {
        activeFarms: 1,
        activeHouses: 2,
        totalBirdsPlaced: 0,
        mortalityEnteredToday: 0,
        farmsMissingToday: 0,
        openIssues: 0,
        highPriorityIssues: 0,
      },
      farmCards: [{ id: "farm-1", farmName: "Oak Ridge" }],
      upcomingCatches: [{ farmName: "Oak Ridge", date: "2026-09-22" }],
      todaysSchedule: [{ farmId: "farm-1", date: "2026-09-11", label: "Visit" }],
      upcomingSchedule: [],
      recentCleanouts: [],
      thresholds: null,
    },
  },
  { action: "deactivateFarm", farmId: "farm-1" },
);
assert.equal(inactive.farms[0].isActive, false);
assert.equal(inactive.dashboard.farmCards.length, 0);

const { selectMortality } = await import(join(root, "src/lib/offline/selectMortality.ts"));
const mort = selectMortality(snapshot, "farm-1", "hf-1");
assert.equal(mort.farms.length, 1);
assert.equal(mort.farms[0].activeFlock?.houses.length, 2);

const imported = applyPlacementToSnapshot(snapshot, {
  selections: [{ key: unmatched.key, selected: true }],
  rows,
});
assert.equal(imported.ok, true);
assert.equal(imported.createdFarms, 1);
assert.ok(imported.snapshot.farms.some((farm) => farm.farmName === unmatched.farmName));
assert.equal(
  imported.snapshot.farms.find((farm) => farm.farmName === unmatched.farmName)?.farmNumber,
  null,
);
assert.ok(imported.snapshot.houses.some((house) => house.farmId !== "farm-1"));
const importedFarmId = localImportFarmId(unmatched.key);
assert.ok(imported.snapshot.farms.some((farm) => farm.id === importedFarmId));
assert.ok(imported.graph.farms.some((farm) => farm.farmId === importedFarmId));
assert.ok(
  imported.snapshot.houses.some((house) => house.id === `${importedFarmId}-h-1`),
);
const renamedImported = applyFormWrite(imported.snapshot, {
  action: "updateFarm",
  farmId: importedFarmId,
  fields: { farmName: "Imported East", growerName: "", farmNumber: unmatched.farmCode },
});
assert.equal(
  renamedImported.farms.find((farm) => farm.id === importedFarmId)?.farmName,
  "Imported East",
);
const importAliases = aliasesFromImportGraph(imported.graph, {
  farms: imported.graph.farms.map((farm) => ({
    ...farm,
    farmId: "farm-server-import",
    houses: farm.houses.map((house, index) => ({
      ...house,
      id: `house-server-import-${index + 1}`,
    })),
    flocks: farm.flocks.map((flock, flockIndex) => ({
      ...flock,
      id: `flock-server-import-${flockIndex + 1}`,
      houseFlocks: flock.houseFlocks.map((hf, hfIndex) => ({
        ...hf,
        id: `hf-server-import-${hfIndex + 1}`,
        houseId: `house-server-import-${farm.houses.findIndex((house) => house.id === hf.houseId) + 1}`,
      })),
    })),
  })),
});
assert.equal(resolveAlias(importAliases, importedFarmId), "farm-server-import");
assert.equal(resolveAlias(importAliases, `${importedFarmId}-h-1`), "house-server-import-1");
const remappedImportedEdit = remapFormWrite(
  {
    action: "updateFarm",
    farmId: importedFarmId,
    fields: { farmName: "Imported East" },
  },
  importAliases,
);
assert.equal(remappedImportedEdit.farmId, "farm-server-import");
const inferred = inferImportGraphFromSnapshot(renamedImported, [
  { key: unmatched.key, farmCode: unmatched.farmCode, farmName: unmatched.farmName },
]);
assert.equal(inferred.farms[0]?.farmId, importedFarmId);
assert.equal(inferred.farms[0]?.farmName, "Imported East");

const matchedPlacement = applyPlacementToSnapshot(snapshot, {
  selections: [{ key: "12::OAK RIDGE", selected: true }],
  rows: [
    {
      datePlaced: "2026-09-01",
      farmCode: "12",
      farmName: "Oak Ridge",
      flockId: "B2",
      houseNo: 1,
      numberSent: 21000,
    },
    {
      datePlaced: "2026-09-01",
      farmCode: "12",
      farmName: "Oak Ridge",
      flockId: "B2",
      houseNo: 2,
      numberSent: 20500,
    },
  ],
});
assert.equal(matchedPlacement.ok, true);
assert.equal(matchedPlacement.createdFarms, 0);
assert.equal(
  matchedPlacement.snapshot.houseFlocks.find((hf) => hf.id === "hf-1")?.placedBirdCount,
  21000,
);

const withGeneratorLog = {
  ...snapshot,
  generatorLogs: [
    {
      id: "gen-1",
      farmId: "farm-1",
      logDate: "2026-09-10",
      gen1Hours: 1200,
      gen2Hours: null,
      gen3Hours: null,
      gen4Hours: null,
    },
  ],
  serviceForms: [
    {
      id: "form-1",
      farmId: "farm-1",
      flockId: "flock-1",
      formKind: "placement",
      formDate: "2026-09-05",
      payload: { grower: "Pat" },
      visitId: "visit-1",
      createdAt: "2026-09-05T12:00:00.000Z",
    },
  ],
  serviceFormDrafts: [
    {
      farmId: "farm-1",
      formKind: "service-report",
      payload: { notes: "draft" },
      updatedAt: "2026-09-11T12:00:00.000Z",
    },
  ],
  followUpCompletions: [
    {
      farmId: "farm-1",
      flockId: "flock-1",
      date: "2026-09-10",
      label: "Visit",
      completedAt: "2026-09-10T15:00:00.000Z",
    },
  ],
  dashboard: {
    stats: {
      activeFarms: 1,
      activeHouses: 2,
      totalBirdsPlaced: 40000,
      mortalityEnteredToday: 1,
      farmsMissingToday: 0,
      openIssues: 2,
      highPriorityIssues: 0,
    },
    farmCards: [
      {
        id: "farm-1",
        farmName: "Oak Ridge",
        lastServiceReportDate: "2026-09-05",
        todayMortality: 10,
        openIssues: 2,
        totalBirdsPlaced: 40000,
        birdsRemaining: 39990,
      },
    ],
    upcomingCatches: [],
    todaysSchedule: [],
    upcomingSchedule: [],
    recentCleanouts: [],
    thresholds: null,
  },
};
const keptPlacement = applyPlacementToSnapshot(withGeneratorLog, {
  selections: [{ key: "12::OAK RIDGE", selected: true }],
  rows: [
    {
      datePlaced: "2026-09-01",
      farmCode: "12",
      farmName: "Oak Ridge",
      flockId: "B2",
      houseNo: 1,
      numberSent: 21000,
    },
    {
      datePlaced: "2026-09-01",
      farmCode: "12",
      farmName: "Oak Ridge",
      flockId: "B2",
      houseNo: 2,
      numberSent: 20500,
    },
  ],
});
assert.equal(keptPlacement.ok, true);
assert.equal(keptPlacement.createdFarms, 0);
assert.equal(keptPlacement.updatedNames, 0);
assert.equal(keptPlacement.snapshot.farms.find((farm) => farm.id === "farm-1")?.farmName, "Oak Ridge");
assert.equal(
  keptPlacement.snapshot.farms.find((farm) => farm.id === "farm-1")?.numberOfGenerators,
  2,
);
assert.equal(keptPlacement.snapshot.generatorLogs.find((log) => log.id === "gen-1")?.gen1Hours, 1200);
assert.equal(keptPlacement.snapshot.mortalities.length, 1);
assert.equal(keptPlacement.snapshot.mortalities[0]?.houseFlockId, "hf-1");
assert.equal(keptPlacement.snapshot.visits[0]?.id, "visit-1");
assert.equal(keptPlacement.snapshot.lfos[0]?.id, "lfo-1");
assert.equal(keptPlacement.snapshot.issues.length, 0);
const keptHouse = keptPlacement.snapshot.houseFlocks.find((hf) => hf.id === "hf-1");
assert.equal(keptHouse?.flockId, "flock-1");
// Default catch (old place + 52) shifts with the new placement so service visits stay on schedule.
assert.equal(keptHouse?.catchDate, "2026-10-23");
assert.equal(keptHouse?.catchTime, "22:00");
assert.equal(keptHouse?.placedBirdCount, 21000);
assert.equal(keptHouse?.placementDate, "2026-09-01");
assert.equal(keptPlacement.snapshot.flocks.find((flock) => flock.id === "flock-1")?.flockNumber, "A1");
assert.equal(
  keptPlacement.snapshot.flocks.find((flock) => flock.id === "flock-1")?.projectedCatchDate,
  "2026-10-23",
);
assert.equal(keptPlacement.snapshot.serviceForms[0]?.id, "form-1");
assert.equal(keptPlacement.snapshot.serviceForms[0]?.flockId, "flock-1");
assert.equal(keptPlacement.snapshot.serviceForms[0]?.payload.grower, "Pat");
assert.equal(keptPlacement.snapshot.serviceFormDrafts[0]?.payload.notes, "draft");
// Place moved 08-01 → 09-01, so prior-cycle schedule checkoffs for this flock clear.
assert.equal(keptPlacement.snapshot.followUpCompletions?.length ?? 0, 0);
assert.equal(keptPlacement.snapshot.dashboard.farmCards[0]?.lastServiceReportDate, "2026-09-05");
assert.equal(keptPlacement.snapshot.dashboard.farmCards[0]?.todayMortality, 10);
assert.equal(keptPlacement.snapshot.dashboard.farmCards[0]?.openIssues, 2);
assert.equal(keptPlacement.snapshot.dashboard.farmCards[0]?.birdsRemaining, 39990);
assert.equal(keptPlacement.snapshot.dashboard.farmCards[0]?.totalBirdsPlaced, 41500);

const renamedPlacement = applyPlacementToSnapshot(withGeneratorLog, {
  selections: [{ key: "12::OAK RIDGE POULTRY", selected: true }],
  rows: [
    {
      datePlaced: "2026-09-01",
      farmCode: "12",
      farmName: "Oak Ridge Poultry",
      flockId: "B2",
      houseNo: 1,
      numberSent: 21000,
    },
  ],
});
assert.equal(renamedPlacement.ok, true);
assert.equal(
  renamedPlacement.snapshot.farms.find((farm) => farm.id === "farm-1")?.farmName,
  "Oak Ridge Poultry",
);
assert.equal(renamedPlacement.snapshot.generatorLogs.find((log) => log.id === "gen-1")?.gen1Hours, 1200);
assert.equal(renamedPlacement.snapshot.serviceForms[0]?.id, "form-1");
assert.equal(renamedPlacement.snapshot.flocks.find((flock) => flock.id === "flock-1")?.flockNumber, "A1");
assert.equal(renamedPlacement.snapshot.houseFlocks.find((hf) => hf.id === "hf-1")?.flockId, "flock-1");
assert.equal(renamedPlacement.snapshot.houseFlocks.find((hf) => hf.id === "hf-2")?.catchTime, "23:00");

const clashPlacement = applyPlacementToSnapshot(
  {
    ...withGeneratorLog,
    flocks: [
      ...withGeneratorLog.flocks,
      {
        id: "flock-2",
        farmId: "farm-1",
        flockNumber: "b2",
        flockStatus: "ACTIVE",
        placementDate: "2026-07-01T00:00:00.000Z",
        projectedCatchDate: "2026-08-22T00:00:00.000Z",
        actualCatchDate: null,
        targetMarketAge: 52,
        growthRateLbsPerDay: 0.15,
        deletedAt: null,
      },
    ],
  },
  {
    selections: [{ key: "12::OAK RIDGE", selected: true }],
    rows: [
      {
        datePlaced: "2026-09-01",
        farmCode: "12",
        farmName: "Oak Ridge",
        flockId: "B2",
        houseNo: 1,
        numberSent: 21000,
      },
    ],
  },
);
assert.equal(clashPlacement.ok, true);
assert.equal(clashPlacement.snapshot.flocks.find((flock) => flock.id === "flock-1")?.flockNumber, "A1");
assert.equal(clashPlacement.snapshot.houseFlocks.find((hf) => hf.id === "hf-1")?.flockId, "flock-1");
assert.equal(clashPlacement.snapshot.generatorLogs.find((log) => log.id === "gen-1")?.gen1Hours, 1200);
assert.equal(clashPlacement.snapshot.mortalities.length, 1);

// Stale catch before the new place used to yield Prebrood-only schedules.
const staleCatchPlacement = applyPlacementToSnapshot(
  {
    ...withGeneratorLog,
    flocks: [
      {
        ...withGeneratorLog.flocks[0],
        placementDate: "2026-07-01T00:00:00.000Z",
        projectedCatchDate: "2026-08-22T00:00:00.000Z",
      },
    ],
    houseFlocks: withGeneratorLog.houseFlocks.map((hf) => ({
      ...hf,
      placementDate: "2026-07-01",
      catchDate: "2026-08-22",
    })),
  },
  {
    selections: [{ key: "12::OAK RIDGE", selected: true }],
    rows: [
      {
        datePlaced: "2026-11-10",
        farmCode: "12",
        farmName: "Oak Ridge",
        flockId: "B2",
        houseNo: 1,
        numberSent: 21000,
      },
      {
        datePlaced: "2026-11-10",
        farmCode: "12",
        farmName: "Oak Ridge",
        flockId: "B2",
        houseNo: 2,
        numberSent: 20500,
      },
    ],
  },
);
assert.equal(staleCatchPlacement.ok, true);
const refreshedHouse = staleCatchPlacement.snapshot.houseFlocks.find((hf) => hf.id === "hf-1");
assert.equal(refreshedHouse?.placementDate, "2026-11-10");
assert.equal(refreshedHouse?.catchDate, "2027-01-01");
assert.equal(refreshedHouse?.catchTime, "22:00");
assert.equal(
  staleCatchPlacement.snapshot.houseFlocks.find((hf) => hf.id === "hf-2")?.catchDate,
  "2027-01-01",
);
assert.equal(
  staleCatchPlacement.snapshot.flocks.find((flock) => flock.id === "flock-1")?.projectedCatchDate,
  "2027-01-01",
);
const { buildFlockVisitSchedule } = await import(join(root, "src/lib/visits/schedule.ts"));
// Schedule build also repairs catch-on/before-place so Upcoming Visits still populate
// for farms that were imported before catch refresh landed.
const repairedSchedule = buildFlockVisitSchedule(
  new Date("2026-11-10T12:00:00"),
  new Date("2026-08-22T12:00:00"),
);
assert.ok(repairedSchedule.some((visit) => visit.label === "Prebrood"));
assert.ok(repairedSchedule.some((visit) => visit.label === "Placement"));
assert.ok(repairedSchedule.some((visit) => visit.label === "3 Day"));
assert.ok(repairedSchedule.some((visit) => visit.label === "7 Day"));
const refreshedSchedule = buildFlockVisitSchedule(
  new Date("2026-11-10T12:00:00"),
  new Date("2027-01-01T12:00:00"),
);
assert.ok(refreshedSchedule.some((visit) => visit.label === "Prebrood"));
assert.ok(refreshedSchedule.some((visit) => visit.label === "Placement"));
assert.ok(refreshedSchedule.some((visit) => visit.label === "3 Day"));
assert.ok(refreshedSchedule.some((visit) => visit.label === "7 Day"));

const placementAction = read("src/app/actions/placement-import.ts");
assert.doesNotMatch(placementAction, /renameKeys/);
assert.doesNotMatch(placementAction, /flockNumber: nextNumber/);
assert.doesNotMatch(placementAction, /reclaimId/);
assert.match(placementAction, /resolveCatchAfterPlacementChange/);
assert.doesNotMatch(read("src/lib/ensureActiveFlockHouseFlocks.ts"), /houseFlock\.delete/);
assert.match(importUi, /Logs, checklists/);
const mobileData = read("mobile/src/repos/data.ts");
const placementFn = mobileData.slice(
  mobileData.indexOf("export function importPlacementRows"),
  mobileData.indexOf("export function importCatchRows"),
);
assert.doesNotMatch(placementFn, /renameKeys/);
assert.doesNotMatch(placementFn, /SET flock_number/);
assert.doesNotMatch(placementFn, /syncFlockDatesAndPrune/);
assert.doesNotMatch(placementFn, /SET flock_id/);
assert.match(placementFn, /resolveCatchAfterPlacementChange/);
assert.match(read("src/lib/offline/applyImport.ts"), /resolveCatchAfterPlacementChange/);
const ensureFn = mobileData.slice(
  mobileData.indexOf("export function ensureHousesOnActiveFlock"),
  mobileData.indexOf("function syncFlockDatesAndPrune"),
);
assert.doesNotMatch(ensureFn, /DELETE FROM house_flocks/);
assert.doesNotMatch(ensureFn, /DELETE FROM flocks/);
assert.match(ensureFn, /COMPLETED/);

const caught = applyCatchToSnapshot(snapshot, {
  selections: [{ key: "12|OAK RIDGE", selected: true }],
  rows: [
    {
      catchDate: "2026-09-25",
      farmCode: "12",
      farmName: "Oak Ridge",
      flockId: "A1",
      houseNo: 1,
      headCount: null,
    },
  ],
});
assert.equal(caught.ok, true);
assert.equal(caught.updatedHouses, 1);
assert.equal(caught.snapshot.houseFlocks.find((hf) => hf.id === "hf-1")?.catchDate, "2026-09-25");
assert.equal(caught.snapshot.flocks[0].projectedCatchDate, "2026-09-25");

const missedCatch = applyCatchToSnapshot(snapshot, {
  selections: [{ key: "ZZ|NO FARM", selected: true }],
  rows: [
    {
      catchDate: "2026-09-20",
      farmCode: "ZZ",
      farmName: "No Farm",
      flockId: "",
      houseNo: 1,
      headCount: null,
    },
  ],
});
assert.equal(missedCatch.ok, true);
assert.equal(missedCatch.updatedHouses, 0);
assert.ok(missedCatch.warnings.length > 0);

console.log(
  `local-first-offline: ${rows.length} rows · ${farms.length} farms · farm detail ${detail.houseCards.length} houses · LFO ${lfo.savedLfos.length} · reports + flock + service + leftover writes`,
);
