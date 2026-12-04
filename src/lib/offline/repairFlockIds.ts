import { calendarDaysBetween } from "@/lib/app-calendar";
import { asDateKey } from "@/lib/offline/dates";
import { nextLocalFlockId, nextLocalHouseFlockId } from "@/lib/offline/formPairs";
import { defaultCatchDateKey } from "@/lib/placement-import/catchDate";
import type {
  OfflineFlockRef,
  OfflineHouseFlock,
  OfflineSnapshot,
} from "@/lib/offline/types";

const CYCLE_SPLIT_GAP_DAYS = 21;

type SplitTarget = {
  newHfId: string;
  placementDate: string | null;
  order: number;
};

function hasDuplicateIds<T extends { id: string }>(rows: T[] | undefined): boolean {
  if (!rows || rows.length < 2) return false;
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.id)) return true;
    seen.add(row.id);
  }
  return false;
}

function chooseMortalityTarget(targets: SplitTarget[], mortalityDateKey: string): string {
  const sorted = targets.slice().sort((a, b) => {
    const da = a.placementDate ?? "";
    const db = b.placementDate ?? "";
    if (da !== db) return da.localeCompare(db);
    return a.order - b.order;
  });
  let chosen = sorted[0]!;
  for (const target of sorted) {
    if (target.placementDate && target.placementDate <= mortalityDateKey) {
      chosen = target;
    }
  }
  return chosen.newHfId;
}

function marketAgeFromSnapshot(snapshot: OfflineSnapshot) {
  const age = snapshot.settings?.defaultMarketAgeDays;
  return age != null && Number.isFinite(age) && age > 0 ? Math.floor(age) : undefined;
}

/**
 * Earlier placement imports used a deterministic flock id (`${farmId}-flock-${code}`),
 * so ending a flock and importing a new placement appended a duplicate flock id and
 * duplicate houseFlock ids onto the same snapshot. Separate collided cycles in place
 * without deleting any flocks, houseFlocks, or mortality history.
 */
export function repairDuplicateFlockIds(snapshot: OfflineSnapshot): {
  snapshot: OfflineSnapshot;
  repaired: boolean;
} {
  const rawFlocks = snapshot.flocks ?? [];
  const rawHouseFlocks = snapshot.houseFlocks ?? [];
  const dupFlocks = hasDuplicateIds(rawFlocks);
  const dupHouseFlocks = hasDuplicateIds(rawHouseFlocks);
  if (!dupFlocks && !dupHouseFlocks) {
    return { snapshot, repaired: false };
  }

  const marketAge = marketAgeFromSnapshot(snapshot);
  const flocks: OfflineFlockRef[] = rawFlocks.map((row) => ({ ...row }));
  const houseFlocks: OfflineHouseFlock[] = rawHouseFlocks.map((row) => ({ ...row }));
  const usedFlockIds = new Set(flocks.map((row) => row.id));
  const usedHouseFlockIds = new Set(houseFlocks.map((row) => row.id));
  const splitTargetsByOldHfId = new Map<string, SplitTarget[]>();

  const recordTarget = (oldId: string, target: SplitTarget) => {
    const list = splitTargetsByOldHfId.get(oldId) ?? [];
    list.push(target);
    splitTargetsByOldHfId.set(oldId, list);
  };

  if (dupFlocks) {
    const indicesByFlockId = new Map<string, number[]>();
    for (let i = 0; i < flocks.length; i++) {
      const id = flocks[i]!.id;
      const list = indicesByFlockId.get(id) ?? [];
      list.push(i);
      indicesByFlockId.set(id, list);
    }

    for (const [originalFlockId, indices] of indicesByFlockId) {
      if (indices.length < 2) continue;

      const matchingHfIndices: number[] = [];
      for (let i = 0; i < houseFlocks.length; i++) {
        if (houseFlocks[i]!.flockId === originalFlockId) matchingHfIndices.push(i);
      }

      const bucketCount = indices.length;
      const buckets: number[][] = Array.from({ length: bucketCount }, () => []);
      const bucketHouses: Array<Set<string>> = Array.from({ length: bucketCount }, () => new Set());
      const bucketMaxPlace: Array<string | null> = Array.from({ length: bucketCount }, () => null);
      let bucketIdx = 0;

      for (const hfIndex of matchingHfIndices) {
        const hf = houseFlocks[hfIndex]!;
        const hfPlace = asDateKey(hf.placementDate);
        while (bucketIdx < bucketCount - 1) {
          const prevFlock = flocks[indices[bucketIdx]!]!;
          const prevEnded =
            prevFlock.flockStatus === "COMPLETED" ? asDateKey(prevFlock.actualCatchDate) : null;
          const housesInBucket = bucketHouses[bucketIdx]!;
          const maxPlace = bucketMaxPlace[bucketIdx];
          const sameHouse = housesInBucket.has(hf.houseId);
          const afterEnded = Boolean(
            housesInBucket.size > 0 && prevEnded && hfPlace && hfPlace > prevEnded,
          );
          const wideGap = Boolean(
            housesInBucket.size > 0 &&
              maxPlace &&
              hfPlace &&
              calendarDaysBetween(maxPlace, hfPlace) > CYCLE_SPLIT_GAP_DAYS,
          );
          if (sameHouse || afterEnded || wideGap) {
            bucketIdx += 1;
          } else {
            break;
          }
        }
        buckets[bucketIdx]!.push(hfIndex);
        bucketHouses[bucketIdx]!.add(hf.houseId);
        if (hfPlace && (!bucketMaxPlace[bucketIdx] || hfPlace > bucketMaxPlace[bucketIdx]!)) {
          bucketMaxPlace[bucketIdx] = hfPlace;
        }
      }

      const assignedIds: string[] = [originalFlockId];
      for (let k = 1; k < bucketCount; k++) {
        const flock = flocks[indices[k]!]!;
        const bucketDates = buckets[k]!
          .map((idx) => asDateKey(houseFlocks[idx]!.placementDate))
          .filter((value): value is string => Boolean(value))
          .sort();
        const freshId = nextLocalFlockId(
          usedFlockIds,
          flock.farmId,
          flock.flockNumber,
          bucketDates[0] ?? asDateKey(flock.placementDate),
        );
        usedFlockIds.add(freshId);
        flock.id = freshId;
        assignedIds.push(freshId);
      }

      for (let k = 0; k < bucketCount; k++) {
        const flockId = assignedIds[k]!;
        const hfIndices = buckets[k]!;
        for (const hfIndex of hfIndices) {
          const hf = houseFlocks[hfIndex]!;
          const oldHfId = hf.id;
          if (k > 0) {
            const freshHfId = nextLocalHouseFlockId(usedHouseFlockIds, flockId, hf.houseId);
            usedHouseFlockIds.add(freshHfId);
            hf.flockId = flockId;
            hf.id = freshHfId;
          }
          recordTarget(oldHfId, {
            newHfId: hf.id,
            placementDate: asDateKey(hf.placementDate),
            order: hfIndex,
          });
        }

        const dates = hfIndices
          .map((idx) => asDateKey(houseFlocks[idx]!.placementDate))
          .filter((value): value is string => Boolean(value))
          .sort();
        const catches = hfIndices
          .map((idx) => asDateKey(houseFlocks[idx]!.catchDate))
          .filter((value): value is string => Boolean(value))
          .sort();
        if (dates[0]) {
          const flock = flocks[indices[k]!]!;
          flock.placementDate = dates[0];
          flock.projectedCatchDate = catches[0] ?? defaultCatchDateKey(dates[0], marketAge);
        }
      }
    }
  }

  // Also ensure no standalone duplicate houseFlock.id remains.
  const seenHfIds = new Map<string, number>();
  for (let i = 0; i < houseFlocks.length; i++) {
    const hf = houseFlocks[i]!;
    const firstIndex = seenHfIds.get(hf.id);
    if (firstIndex == null) {
      seenHfIds.set(hf.id, i);
      continue;
    }
    const oldHfId = hf.id;
    const existingTargets = splitTargetsByOldHfId.get(oldHfId);
    if (!existingTargets?.some((t) => t.order === firstIndex)) {
      const firstHf = houseFlocks[firstIndex]!;
      recordTarget(oldHfId, {
        newHfId: firstHf.id,
        placementDate: asDateKey(firstHf.placementDate),
        order: firstIndex,
      });
    }
    const freshHfId = nextLocalHouseFlockId(usedHouseFlockIds, hf.flockId, hf.houseId);
    usedHouseFlockIds.add(freshHfId);
    hf.id = freshHfId;
    recordTarget(oldHfId, {
      newHfId: freshHfId,
      placementDate: asDateKey(hf.placementDate),
      order: i,
    });
  }

  let mortalities = snapshot.mortalities;
  if (mortalities?.length && splitTargetsByOldHfId.size > 0) {
    let changedMortalities = false;
    const nextMortalities = mortalities.map((row) => {
      const targets = splitTargetsByOldHfId.get(row.houseFlockId);
      if (!targets || targets.length < 2) return row;
      const dateKey = asDateKey(row.mortalityDate) ?? row.mortalityDate.slice(0, 10);
      const nextHfId = chooseMortalityTarget(targets, dateKey);
      if (nextHfId === row.houseFlockId) return row;
      changedMortalities = true;
      return { ...row, houseFlockId: nextHfId };
    });
    if (changedMortalities) mortalities = nextMortalities;
  }

  return {
    snapshot: {
      ...snapshot,
      flocks,
      houseFlocks,
      mortalities,
    },
    repaired: true,
  };
}
