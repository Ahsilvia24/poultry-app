import { format } from "date-fns";
import { addCalendarDays, appToday, appTodayKey, calendarDaysBetween } from "@/lib/app-calendar";
import { scheduleCatchDateKey } from "@/lib/placement-import/catchDate";
import { resolveAppTimeZone } from "@/lib/app-time-zones";
import {
  addCatchHouseNumber,
  sortUpcomingCatchRows,
  uniqueCatchAges,
} from "@/lib/catchHouses";
import { flockAgesFromPlacements } from "@/lib/flockAges";
import { parseFarmOrder, sortFarmsByOrder } from "@/lib/farm-order";
import { dedupeScheduleRows, scheduleGroupsForFarm } from "@/lib/flockIdentity";
import type { getDashboardData } from "@/lib/dashboard";
import { asDateKey, asDateRequired, localNoonFromKey } from "@/lib/offline/dates";
import {
  bindCompletionsToSchedule,
  gatherFollowUpCompletions,
  labelsMatch,
} from "@/lib/offline/followUpCompletions";
import { snapshotHasFarmGraph } from "@/lib/offline/hasFarmGraph";
import { repairDuplicateFlockIds } from "@/lib/offline/repairFlockIds";
import type { OfflineFlockRef, OfflineScheduleExtra, OfflineSnapshot } from "@/lib/offline/types";
import { lastServiceReportDateKey } from "@/lib/lastChecklistDate";
import { isManualLfoFarm } from "@/lib/lfo/manualFarm";
import { isVisitPlaceFarm } from "@/lib/visits/visitPlace";
import {
  DEFAULT_THRESHOLDS,
  averageDailyMortalityLast7Days,
  daysSincePlacement,
  isRisingThreeDays,
  projectedHeadCountAtCatch,
  projectedMortalityAtCatch,
  resolveMortalityStatus,
  summarizeForDate,
  sumMortalityLast7Days,
  weeklyMortalityByPlacement,
} from "@/lib/mortality/calculations";
import {
  buildFlockVisitSchedule,
  dateKeyFromDb,
  parseDateKey,
  resolveCatchDate,
  SCHEDULE_OVERDUE_DAYS,
  splitScheduleForDashboard,
  todayScheduleRankFromLabel,
} from "@/lib/visits/schedule";

export type DashboardData = NonNullable<Awaited<ReturnType<typeof getDashboardData>>>;
type ScheduleRow = DashboardData["todaysSchedule"][number];
type CatchRow = DashboardData["upcomingCatches"][number];
type FarmCard = DashboardData["farmCards"][number];

/** Home Upcoming lists the service ladder, not only the next week-plus. */
const UPCOMING_OUTLOOK_DAYS = 60;
const CATCH_HORIZON_DAYS = 12;
const FULL_OUTLOOK_DAYS = 800;

export type ScheduleBoard = "dashboard" | "today" | "upcoming" | "catches";

function bySchedule(a: ScheduleRow, b: ScheduleRow) {
  return (
    a.date.localeCompare(b.date) ||
    todayScheduleRankFromLabel(a.label) - todayScheduleRankFromLabel(b.label) ||
    a.farmName.localeCompare(b.farmName)
  );
}

function emptyDashboard(): DashboardData {
  return {
    stats: {
      activeFarms: 0,
      activeHouses: 0,
      totalBirdsPlaced: 0,
      mortalityEnteredToday: 0,
      farmsMissingToday: 0,
      openIssues: 0,
      highPriorityIssues: 0,
    },
    farmCards: [],
    upcomingCatches: [],
    todaysSchedule: [],
    upcomingSchedule: [],
    recentCleanouts: [],
    thresholds: DEFAULT_THRESHOLDS,
  };
}

function flockPlaceKey(flock: OfflineFlockRef) {
  return asDateKey(flock.placementDate) ?? flock.placementDate.slice(0, 10);
}

function flockCatchKey(flock: OfflineFlockRef) {
  const placement = localNoonFromKey(flockPlaceKey(flock));
  const projected = asDateKey(flock.projectedCatchDate);
  const actual = asDateKey(flock.actualCatchDate);
  return format(
    resolveCatchDate({
      placementDate: placement,
      projectedCatchDate: projected ? localNoonFromKey(projected) : null,
      actualCatchDate: actual ? localNoonFromKey(actual) : null,
      targetMarketAge: flock.targetMarketAge,
    }),
    "yyyy-MM-dd",
  );
}

function liveFarms(snapshot: OfflineSnapshot) {
  return snapshot.farms.filter(
    (farm) => farm.isActive && !farm.deletedAt && !isVisitPlaceFarm(farm) && !isManualLfoFarm(farm),
  );
}

function activeFlocksForFarm(snapshot: OfflineSnapshot, farmId: string) {
  return snapshot.flocks
    .filter(
      (flock) =>
        flock.farmId === farmId && flock.flockStatus === "ACTIVE" && !flock.deletedAt,
    )
    .slice()
    .sort((a, b) => flockPlaceKey(a).localeCompare(flockPlaceKey(b)));
}

function snapshotThresholds(snapshot: OfflineSnapshot, fallback: DashboardData["thresholds"]) {
  const settings = snapshot.settings;
  if (!settings) return fallback;
  return {
    dailyMortalityWarningPct: settings.dailyMortalityWarningPct,
    dailyMortalityCriticalPct: settings.dailyMortalityCriticalPct,
    sevenDayMortalityWarningPct: settings.sevenDayMortalityWarningPct,
    sevenDayMortalityCriticalPct: settings.sevenDayMortalityCriticalPct,
    alertRisingThreeDays: settings.alertRisingThreeDays,
  };
}

function housesForFarm(snapshot: OfflineSnapshot, farmId: string) {
  return (snapshot.houses ?? []).filter((house) => house.farmId === farmId && !house.deletedAt);
}

function mortalitiesForHouseFlock(snapshot: OfflineSnapshot, houseFlockId: string) {
  return (snapshot.mortalities ?? [])
    .filter((row) => row.houseFlockId === houseFlockId && !row.isDraft)
    .map((row) => ({
      mortalityDate: asDateRequired(row.mortalityDate),
      birdAgeInDays: row.birdAgeInDays,
      dailyMortalityCount: row.dailyMortalityCount,
      cullCount: row.cullCount,
      totalDailyLoss: row.totalDailyLoss,
    }));
}

/** Build Active Farms cards from every replica flock and house, not the last server card. */
export function rebuildFarmCardsFromReplica(
  snapshot: OfflineSnapshot,
  source: DashboardData,
): { farmCards: FarmCard[]; stats: DashboardData["stats"] } {
  const timeZone = resolveAppTimeZone(snapshot.settings?.appTimeZone);
  const today = appToday(undefined, timeZone);
  const todayKey = appTodayKey(undefined, timeZone);
  const thresholds = snapshotThresholds(snapshot, source.thresholds ?? DEFAULT_THRESHOLDS);
  const farmOrder = parseFarmOrder(snapshot.settings?.farmOrder);
  const farms = liveFarms(snapshot);
  const farmCards: FarmCard[] = [];
  let totalBirds = 0;
  let todayMortalityTotal = 0;
  let missingMortalityFarms = 0;
  let openIssues = 0;
  let highPriorityIssues = 0;
  let activeHouses = 0;

  for (const farm of farms) {
    const activeFlocks = activeFlocksForFarm(snapshot, farm.id);
    const houses = housesForFarm(snapshot, farm.id);
    const farmIssues = (snapshot.issues ?? []).filter(
      (issue) => issue.farmId === farm.id && issue.status !== "RESOLVED",
    );
    openIssues += farmIssues.length;
    highPriorityIssues += farmIssues.filter(
      (issue) => issue.priority === "HIGH" || issue.priority === "CRITICAL",
    ).length;
    activeHouses += houses.length || farm.numberOfHouses;

    let placed = 0;
    let remaining = 0;
    let todayMort = 0;
    let sevenMort = 0;
    let cum = 0;
    let dailyPct = 0;
    let sevenPct = 0;
    let rising = false;
    let hasTodayEntry = false;
    let projectedHead = 0;
    let projectedMort = 0;
    let activeHouseCount = 0;
    const weeklyTotals = new Map<number, number>();

    for (const flock of activeFlocks) {
      const flockCatch = flockCatchKey(flock);
      const hfs = (snapshot.houseFlocks ?? []).filter((hf) => hf.flockId === flock.id);
      for (const hf of hfs) {
        activeHouseCount += 1;
        placed += hf.placedBirdCount;
        const morts = mortalitiesForHouseFlock(snapshot, hf.id);
        const metrics = summarizeForDate(hf.placedBirdCount, morts, today);
        todayMort += metrics.today;
        sevenMort += sumMortalityLast7Days(morts, today);
        cum += metrics.cumulative;
        remaining += metrics.remaining;
        dailyPct = Math.max(dailyPct, metrics.dailyPct);
        sevenPct = Math.max(sevenPct, metrics.sevenDayPct);
        if (isRisingThreeDays(morts, today)) rising = true;
        if (morts.some((row) => dateKeyFromDb(row.mortalityDate) === todayKey)) {
          hasTodayEntry = true;
        }
        const housePlaceKey = asDateKey(hf.placementDate) ?? flockPlaceKey(flock);
        const houseCatchKey = scheduleCatchDateKey(
          housePlaceKey,
          asDateKey(hf.catchDate) || flockCatch,
          flock.targetMarketAge,
        );
        const daysUntilCatch = Math.max(0, calendarDaysBetween(todayKey, houseCatchKey));
        const avgDaily = averageDailyMortalityLast7Days(morts, today);
        // Per-house catch + round so farm Proj. Mort matches the house tiles.
        projectedHead += projectedHeadCountAtCatch(metrics.remaining, avgDaily, daysUntilCatch);
        projectedMort += projectedMortalityAtCatch(metrics.cumulative, avgDaily, daysUntilCatch);
        const housePlacement = localNoonFromKey(housePlaceKey);
        for (const week of weeklyMortalityByPlacement(housePlacement, morts, today)) {
          weeklyTotals.set(week.week, (weeklyTotals.get(week.week) ?? 0) + week.total);
        }
      }
    }

    if (activeFlocks.length > 0) {
      if (!hasTodayEntry && activeHouseCount > 0) missingMortalityFarms += 1;
      totalBirds += placed;
      todayMortalityTotal += todayMort;
    }

    const lastServiceReportDate = lastServiceReportDateKey({
      farmId: farm.id,
      serviceForms: snapshot.serviceForms,
      lfos: snapshot.lfos,
    });

    const farmHouseIds = new Set(houses.map((house) => house.id));
    const flockAgesDays = flockAgesFromPlacements(
      activeFlocks.map((flock) => ({
        placementDate: flockPlaceKey(flock),
        houses: (snapshot.houseFlocks ?? [])
          .filter((hf) => hf.flockId === flock.id && farmHouseIds.has(hf.houseId))
          .map((hf) => ({ placementDate: hf.placementDate })),
      })),
      today,
      timeZone,
    );

    farmCards.push({
      id: farm.id,
      farmName: farm.farmName,
      growerName: farm.growerName,
      phoneNumber: farm.phoneNumber,
      houseCount: houses.length || farm.numberOfHouses || activeHouseCount,
      flockAgeDays: flockAgesDays[0] ?? null,
      flockAgesDays,
      totalBirdsPlaced: placed,
      birdsRemaining: remaining,
      todayMortality: todayMort,
      sevenDayMortality: sevenMort,
      projectedHeadCount: activeFlocks.length > 0 ? projectedHead : null,
      projectedMortality: activeFlocks.length > 0 ? projectedMort : null,
      weeklyMortality: Array.from(weeklyTotals.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([week, total]) => ({ week, total })),
      cumulativeMortality: cum,
      cumulativeMortalityPct: placed > 0 ? (cum / placed) * 100 : 0,
      openIssues: farmIssues.length,
      lastServiceReportDate,
      status: resolveMortalityStatus(
        { dailyPct, sevenDayPct: sevenPct, risingThreeDays: rising },
        thresholds,
      ),
      missingTodayMortality: Boolean(activeFlocks.length > 0 && !hasTodayEntry && activeHouseCount > 0),
    });
  }

  return {
    farmCards: sortFarmsByOrder(farmCards, farmOrder),
    stats: {
      activeFarms: farms.length,
      activeHouses,
      totalBirdsPlaced: totalBirds,
      mortalityEnteredToday: todayMortalityTotal,
      farmsMissingToday: missingMortalityFarms,
      openIssues,
      highPriorityIssues,
    },
  };
}

function shiftVisitForExtra(
  visit: ReturnType<typeof buildFlockVisitSchedule>[number],
  extras: OfflineScheduleExtra[],
  farmId: string,
  flockId: string,
  used: Set<string>,
) {
  const extra = extras.find(
    (row) =>
      row.replacesDate &&
      !used.has(row.id) &&
      row.farmId === farmId &&
      row.replacesDate === visit.dateKey &&
      labelsMatch(row.label, visit.label) &&
      (!row.flockId || row.flockId === flockId),
  );
  if (!extra) return visit;
  used.add(extra.id);
  return { ...visit, date: localNoonFromKey(extra.date), dateKey: extra.date };
}

/** Build Today / Upcoming / catches from the replica flocks, not the last server list. */
export function rebuildDashboardScheduleFromReplica(
  snapshot: OfflineSnapshot,
  source: DashboardData | null | undefined,
  _fallback?: DashboardData | null,
  board: ScheduleBoard = "dashboard",
): DashboardData {
  const outlookDays = board === "upcoming" ? FULL_OUTLOOK_DAYS : UPCOMING_OUTLOOK_DAYS;
  const timeZone = resolveAppTimeZone(snapshot.settings?.appTimeZone);
  const today = appToday(undefined, timeZone);
  const todayKey = appTodayKey(undefined, timeZone);
  const horizon = parseDateKey(addCalendarDays(todayKey, outlookDays));
  const catchHorizonEnd =
    board === "catches" ? null : addCalendarDays(todayKey, CATCH_HORIZON_DAYS);
  const extras = snapshot.scheduleExtras ?? [];
  const usedExtras = new Set<string>();

  const todaysSchedule: ScheduleRow[] = [];
  const upcomingSchedule: ScheduleRow[] = [];
  const upcomingCatches: CatchRow[] = [];
  const seenFarmCatchKeys = new Set<string>();
  const gathered = gatherFollowUpCompletions(
    snapshot.followUpCompletions,
    snapshot.followUpCompletions == null
      ? [
          ...(snapshot.dashboard?.todaysSchedule ?? []),
          ...(snapshot.dashboard?.upcomingSchedule ?? []),
        ]
      : undefined,
  );
  const overdueStart = addCalendarDays(
    todayKey,
    -Math.max(outlookDays, SCHEDULE_OVERDUE_DAYS),
  );
  const endKey = addCalendarDays(todayKey, outlookDays);

  function pushHandVisits(farm: { id: string; farmName: string }) {
    for (const extra of extras) {
      if (extra.farmId !== farm.id || extra.replacesDate || usedExtras.has(extra.id)) continue;
      if (extra.date < overdueStart || extra.date > endKey) continue;
      const dismissed = gathered.some(
        (row) =>
          row.farmId === farm.id &&
          row.date === extra.date &&
          labelsMatch(row.label, extra.label) &&
          row.status === "DISMISSED",
      );
      if (dismissed) continue;
      usedExtras.add(extra.id);
      const completed = gathered.some(
        (row) =>
          row.farmId === farm.id &&
          row.date === extra.date &&
          labelsMatch(row.label, extra.label) &&
          row.status !== "DISMISSED",
      );
      const row: ScheduleRow = {
        farmId: farm.id,
        flockId: extra.flockId ?? "",
        farmName: farm.farmName,
        date: extra.date,
        label: extra.label,
        flockNumber: "",
        completed,
        flockAgeDays: 0,
      };
      if (extra.date <= todayKey) todaysSchedule.push(row);
      else upcomingSchedule.push(row);
    }
  }

  for (const farm of liveFarms(snapshot)) {
    const activeFlocks = activeFlocksForFarm(snapshot, farm.id);
    const scheduleGroups = scheduleGroupsForFarm(
      activeFlocks.map((flock) => ({
        id: flock.id,
        flockNumber: flock.flockNumber,
        placementDate: flockPlaceKey(flock),
        catchDate: flockCatchKey(flock),
        houses: snapshot.houseFlocks
          .filter((hf) => hf.flockId === flock.id)
          .map((hf) => ({
            placementDate: hf.placementDate,
            catchDate: hf.catchDate,
          })),
      })),
    );
    const groupSchedules = scheduleGroups.map((group) => {
      const placement = localNoonFromKey(group.placementDate);
      const groupCatch = localNoonFromKey(group.catchDate);
      return {
        group,
        placement,
        schedule: buildFlockVisitSchedule(placement, groupCatch).map((visit) =>
          shiftVisitForExtra(visit, extras, farm.id, group.flockId, usedExtras),
        ),
      };
    });
    const windowItems = groupSchedules.flatMap(({ group, schedule }) =>
      schedule
        .filter((visit) => visit.dateKey >= overdueStart && visit.dateKey <= endKey)
        .map((visit) => ({
          dateKey: visit.dateKey,
          label: visit.label,
          flockId: group.flockId,
        })),
    );
    const farmCompletions = bindCompletionsToSchedule(windowItems, gathered, farm.id);
    for (const { group, placement, schedule } of groupSchedules) {
      const { today: dueToday, upcoming } = splitScheduleForDashboard(
        schedule,
        today,
        horizon,
        farmCompletions,
        undefined,
        timeZone,
      );
      const toRow = (due: (typeof dueToday)[number]): ScheduleRow => ({
        farmId: farm.id,
        flockId: group.flockId,
        farmName: farm.farmName,
        date: due.dateKey,
        label: due.label,
        flockNumber: group.flockNumber,
        completed: due.completed,
        flockAgeDays: daysSincePlacement(placement, today, timeZone),
      });
      for (const due of dueToday) todaysSchedule.push(toRow(due));
      for (const due of upcoming) upcomingSchedule.push(toRow(due));
    }

    pushHandVisits(farm);

    const houseNumberById = new Map(
      (snapshot.houses ?? [])
        .filter((house) => house.farmId === farm.id && !house.deletedAt)
        .map((house) => [house.id, house.houseNumber]),
    );
    for (const flock of activeFlocks) {
      const houses = snapshot.houseFlocks.filter((hf) => hf.flockId === flock.id);
      const pushCatchRow = (input: {
        dateKey: string;
        placement: string;
        catchTime: string | null;
        houseNumber: number | null;
        catchAge: number;
      }) => {
        const houseNumbers: number[] = [];
        addCatchHouseNumber(houseNumbers, input.houseNumber);
        const ages = uniqueCatchAges([input.catchAge]);
        const farmCatchKey = `${farm.id}|${input.houseNumber ?? ""}|${input.dateKey}`;
        if (seenFarmCatchKeys.has(farmCatchKey)) return;
        seenFarmCatchKeys.add(farmCatchKey);
        upcomingCatches.push({
          farmId: farm.id,
          farmName: farm.farmName,
          date: input.dateKey,
          flockNumber: flock.flockNumber,
          flockAgeDays: daysSincePlacement(localNoonFromKey(input.placement), today, timeZone),
          catchAgeDays: ages[0] ?? 0,
          catchAgesDays: ages,
          catchTime: input.catchTime,
          houseNumber: input.houseNumber,
          houseNumbers,
        });
      };
      if (houses.length === 0) {
        const dateKey = flockCatchKey(flock);
        const placement = flockPlaceKey(flock);
        pushCatchRow({
          dateKey,
          placement,
          catchTime: null,
          houseNumber: null,
          catchAge: daysSincePlacement(localNoonFromKey(placement), localNoonFromKey(dateKey), timeZone),
        });
        continue;
      }
      for (const hf of houses) {
        const placement = asDateKey(hf.placementDate) ?? flockPlaceKey(flock);
        const dateKey = asDateKey(hf.catchDate) ?? flockCatchKey(flock);
        const houseNumber = houseNumberById.get(hf.houseId) ?? null;
        pushCatchRow({
          dateKey,
          placement,
          catchTime: hf.catchTime?.trim() || null,
          houseNumber,
          catchAge: daysSincePlacement(
            localNoonFromKey(placement),
            localNoonFromKey(dateKey),
            timeZone,
          ),
        });
      }
    }
  }

  for (const farm of snapshot.farms) {
    if (!farm.isActive || farm.deletedAt || !isVisitPlaceFarm(farm)) continue;
    pushHandVisits(farm);
  }

  const base = source ?? emptyDashboard();
  const { farmCards, stats } = rebuildFarmCardsFromReplica(snapshot, base);

  return {
    ...base,
    stats,
    farmCards,
    todaysSchedule: dedupeScheduleRows(todaysSchedule)
      .sort(bySchedule)
      .slice(0, board === "dashboard" ? 30 : undefined),
    upcomingSchedule: dedupeScheduleRows(upcomingSchedule)
      .filter((row) => row.date > todayKey)
      .sort(bySchedule)
      .slice(0, board === "dashboard" ? 40 : undefined),
    upcomingCatches: sortUpcomingCatchRows(
      upcomingCatches.filter(
        (row) => row.date >= todayKey && (catchHorizonEnd == null || row.date <= catchHorizonEnd),
      ),
    ),
  };
}

/** Move due/overdue visits onto Today after midnight, using the farm timezone. */
export function resplitDashboardSchedule(
  dashboard: DashboardData,
  todayKey: string,
): DashboardData {
  const today: ScheduleRow[] = [];
  const upcoming: ScheduleRow[] = [];
  for (const row of [...dashboard.todaysSchedule, ...dashboard.upcomingSchedule]) {
    if (row.date < todayKey && row.completed) continue;
    if (row.date <= todayKey) today.push(row);
    else upcoming.push(row);
  }
  return {
    ...dashboard,
    todaysSchedule: dedupeScheduleRows(today).sort(bySchedule),
    upcomingSchedule: dedupeScheduleRows(upcoming).sort(bySchedule),
  };
}

export function selectDashboard(
  snapshot: OfflineSnapshot | null | undefined,
  fallback?: DashboardData | null,
  board: ScheduleBoard = "dashboard",
): DashboardData | null {
  const source = snapshot?.dashboard ?? fallback ?? null;
  const timeZone = resolveAppTimeZone(snapshot?.settings?.appTimeZone);
  if (snapshotHasFarmGraph(snapshot)) {
    const clean = repairDuplicateFlockIds(snapshot).snapshot;
    return rebuildDashboardScheduleFromReplica(clean, source, fallback, board);
  }
  if (!source) return null;
  return resplitDashboardSchedule(source, appTodayKey(undefined, timeZone));
}
