"use client";

import { useMemo, useState } from "react";
import {
  WeightProjectionTile,
  type WeightProjectionGroup,
} from "@/components/WeightProjectionTile";
import { Button } from "@/components/ui";
import {
  DEFAULT_GROWTH_RATE_LBS_PER_DAY,
  projectionGroupsAtRate,
  resolveGrowthRate,
} from "@/lib/weight/projections";
import { catchDayWeightLbs } from "@/lib/weight/savedWeightProjections";
import { cn } from "@/lib/utils";

export type WeightHousePayload = {
  id: string;
  houseNumber: number;
  flockId: string | null;
  growthRateLbsPerDay: number;
  groups: WeightProjectionGroup[];
  currentHeadCount: number | null;
  daysToKill: number | null;
};

export type WeightFarmPayload = {
  id: string;
  farmName: string;
  /** Saved lb/day for every house. Null until someone sets it. */
  growthRateLbsPerDay: number | null;
  /** Farm birds remaining (sum of house remaining). */
  currentHeadCount: number | null;
  houses: WeightHousePayload[];
};

export function ToolsWeightProjections({
  farms,
  initialFarmId,
  lockFarm = false,
  onSaveProjection,
}: {
  farms: WeightFarmPayload[];
  initialFarmId?: string | null;
  /** Hide the farm picker when the page is already for one farm. */
  lockFarm?: boolean;
  /** Farm page only. Saves today’s catch-day weight. */
  onSaveProjection?: (input: { weightLbs: number; houseNumber: number | null }) => void;
}) {
  const [farmId, setFarmId] = useState(() => {
    if (initialFarmId && farms.some((f) => f.id === initialFarmId)) return initialFarmId;
    return farms[0]?.id ?? "";
  });
  const [houseId, setHouseId] = useState(() => {
    const initialFarm =
      (initialFarmId ? farms.find((f) => f.id === initialFarmId) : null) ?? farms[0] ?? null;
    return initialFarm?.houses[0]?.id ?? "";
  });
  const [enteredRates, setEnteredRates] = useState<Record<string, number>>({});

  const farm = useMemo(
    () => farms.find((f) => f.id === farmId) ?? farms[0] ?? null,
    [farms, farmId],
  );
  const houses = farm?.houses ?? [];
  const house = useMemo(
    () => houses.find((h) => h.id === houseId) ?? houses[0] ?? null,
    [houses, houseId],
  );

  function changeFarm(nextFarmId: string) {
    setFarmId(nextFarmId);
    const next = farms.find((f) => f.id === nextFarmId);
    setHouseId(next?.houses[0]?.id ?? "");
  }

  const growthRateLbsPerDay =
    farm && enteredRates[farm.id] != null
      ? enteredRates[farm.id]!
      : farm?.growthRateLbsPerDay != null
        ? resolveGrowthRate(farm.growthRateLbsPerDay)
        : (house?.growthRateLbsPerDay ?? DEFAULT_GROWTH_RATE_LBS_PER_DAY);

  const groups = useMemo(
    () => projectionGroupsAtRate(house?.groups ?? [], growthRateLbsPerDay),
    [house?.groups, growthRateLbsPerDay],
  );
  const catchWeightLbs = catchDayWeightLbs(groups[0]?.projections);

  return (
    <div className="space-y-2">
      <div>
        {farms.length > 0 ? (
          <>
            {lockFarm ? null : (
              <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                {farms.map((f) => {
                  const active = f.id === (farm?.id ?? farmId);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => changeFarm(f.id)}
                      className={cn(
                        "shrink-0 rounded-[10px] px-3.5 py-2.5 text-[15px] font-bold",
                        active
                          ? "bg-emerald-800 text-white"
                          : "bg-stone-200 text-stone-800",
                      )}
                    >
                      {f.farmName}
                    </button>
                  );
                })}
              </div>
            )}

            {houses.length > 0 ? (
              <div className={cn("-mx-1 flex gap-2 overflow-x-auto px-1 pb-1", lockFarm ? "" : "mt-1.5")}>
                {houses.map((h) => {
                  const active = h.id === (house?.id ?? "");
                  return (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => setHouseId(h.id)}
                      className={cn(
                        "shrink-0 rounded-[10px] px-3.5 py-2.5 text-[15px] font-bold",
                        active
                          ? "bg-emerald-800 text-white"
                          : "bg-stone-200 text-stone-800",
                      )}
                    >
                      House {h.houseNumber}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="mt-1.5 text-sm text-stone-600">This farm has no houses.</p>
            )}
          </>
        ) : (
          <p className="text-sm text-stone-600">Add an active farm with a flock.</p>
        )}
      </div>

      <WeightProjectionTile
        key={house?.id ?? "empty"}
        flockId={house?.flockId ?? null}
        farmId={farm?.id ?? null}
        groups={groups}
        growthRateLbsPerDay={growthRateLbsPerDay}
        embedded
        onGrowthRateChange={(rate) => {
          if (!farm) return;
          setEnteredRates((prev) => ({ ...prev, [farm.id]: rate }));
        }}
      />

      {onSaveProjection ? (
        <Button
          type="button"
          className="w-full"
          disabled={catchWeightLbs == null}
          onClick={() => {
            if (catchWeightLbs == null) return;
            onSaveProjection({
              weightLbs: catchWeightLbs,
              houseNumber: house?.houseNumber ?? null,
            });
          }}
        >
          Save
        </Button>
      ) : null}
    </div>
  );
}
