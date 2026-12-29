import { appTodayKey } from "@/lib/app-calendar";
import { resolveAppTimeZone } from "@/lib/app-time-zones";
import { asDateKey } from "@/lib/offline/dates";
import { repairDuplicateFlockIds } from "@/lib/offline/repairFlockIds";
import type { OfflineSnapshot } from "@/lib/offline/types";
import { listMortalityHouses } from "@/lib/mortalityHouses";
import type { MortalityFarmPayload } from "@/components/MortalityEntryForm";
import { isManualLfoFarm } from "@/lib/lfo/manualFarm";
import { isVisitPlaceFarm } from "@/lib/visits/visitPlace";

export function selectMortality(
  rawSnapshot: OfflineSnapshot,
  initialFarmId?: string | null,
  initialHouseFlockId?: string | null,
) {
  const snapshot = repairDuplicateFlockIds(rawSnapshot).snapshot;
  const timeZone = resolveAppTimeZone(snapshot.settings?.appTimeZone);
  const farms: MortalityFarmPayload[] = (snapshot.farms ?? [])
    .filter((farm) => farm.isActive && !farm.deletedAt && !isVisitPlaceFarm(farm) && !isManualLfoFarm(farm))
    .slice()
    .sort((a, b) => a.farmName.localeCompare(b.farmName))
    .map((farm) => {
      const houses = (snapshot.houses ?? [])
        .filter((house) => house.farmId === farm.id && !house.deletedAt)
        .slice()
        .sort((a, b) => a.houseNumber - b.houseNumber);
      const flocks = (snapshot.flocks ?? [])
        .filter(
          (flock) =>
            flock.farmId === farm.id && flock.flockStatus !== "COMPLETED" && !flock.deletedAt,
        )
        .slice()
        .sort((a, b) => a.placementDate.localeCompare(b.placementDate) || a.flockNumber.localeCompare(b.flockNumber));
      const farmHouseIds = new Set(houses.map((house) => house.id));
      const houseFlocks = flocks.flatMap((flock) =>
        (snapshot.houseFlocks ?? [])
          .filter((hf) => hf.flockId === flock.id && farmHouseIds.has(hf.houseId))
          .map((hf) => ({ ...hf, flockId: flock.id })),
      );
      const listed = listMortalityHouses(houses, houseFlocks);
      const active = flocks[0] ?? null;
      const flockById = new Map(flocks.map((flock) => [flock.id, flock]));
      return {
        id: farm.id,
        farmName: farm.farmName,
        growerName: farm.growerName,
        farmNumber: farm.farmNumber,
        activeFlock: active
          ? {
              id: active.id,
              flockNumber:
                flocks.length > 1 ? flocks.map((flock) => flock.flockNumber).join(" · ") : active.flockNumber,
              placementDate: asDateKey(active.placementDate) ?? active.placementDate.slice(0, 10),
              projectedCatchDate: asDateKey(active.projectedCatchDate),
              targetMarketAge: active.targetMarketAge,
              houses: listed.map(({ house, houseFlock }) => {
                const houseFlockRecord = flockById.get(houseFlock.flockId);
                return {
                houseFlockId: houseFlock.id,
                houseId: house.id,
                flockId: houseFlock.flockId,
                houseNumber: house.houseNumber,
                placedBirdCount: houseFlock.placedBirdCount,
                placementDate:
                  asDateKey(houseFlock.placementDate) ??
                  asDateKey(houseFlockRecord?.placementDate) ??
                  "",
                existingEntries: (snapshot.mortalities ?? [])
                  .filter((row) => row.houseFlockId === houseFlock.id)
                  .map((row) => ({
                    mortalityDate: row.mortalityDate.slice(0, 10),
                    dailyMortalityCount: row.dailyMortalityCount,
                    cullCount: row.cullCount,
                    birdAgeInDays: row.birdAgeInDays,
                    mortalityCause: "UNKNOWN",
                    comments: null,
                    isDraft: row.isDraft,
                  })),
                };
              }),
            }
          : null,
      };
    });

  return {
    farms,
    initialFarmId: initialFarmId && farms.some((farm) => farm.id === initialFarmId) ? initialFarmId : undefined,
    initialHouseFlockId: initialHouseFlockId ?? undefined,
    asOfDateKey: appTodayKey(undefined, timeZone),
  };
}
