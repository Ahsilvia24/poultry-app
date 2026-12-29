"use client";

import { FarmWeightProjectionView } from "@/components/FarmWeightProjectionView";
import { useOffline } from "@/components/OfflineProvider";
import { BackHeader } from "@/components/ui";
import { snapshotHasFarmGraph } from "@/lib/offline/hasFarmGraph";
import { resolveAlias } from "@/lib/offline/remapIds";
import { selectFarmDetail } from "@/lib/offline/selectFarmDetail";
import { selectTools } from "@/lib/offline/selectTools";

export function FarmWeightProjectionPageClient({ farmId }: { farmId: string }) {
  const { snapshot, ready, aliases } = useOffline();

  if (snapshotHasFarmGraph(snapshot)) {
    const resolvedFarmId = resolveAlias(aliases, farmId);
    const detail = selectFarmDetail(snapshot, resolvedFarmId);
    if (detail) {
      const farm =
        selectTools(snapshot, detail.farm.id).weightFarms.find((row) => row.id === detail.farm.id) ??
        null;
      return (
        <FarmWeightProjectionView
          farmId={detail.farm.id}
          farmName={detail.farm.farmName}
          farm={farm}
        />
      );
    }
    return (
      <div>
        <BackHeader href="/farms" backLabel="Farms" title="Weight Projection" />
        <p className="text-sm font-semibold text-stone-800">This farm is not on the phone yet.</p>
        <p className="mt-1 text-sm text-stone-500">
          Open it once with a connection and it will stay available offline.
        </p>
      </div>
    );
  }

  return (
    <div>
      <BackHeader href={`/farms/${farmId}`} backLabel="Farm" title="Weight Projection" />
      <p className="text-sm font-semibold text-stone-800">
        {ready ? "Need a connection once to download this farm." : "Opening weight projection…"}
      </p>
    </div>
  );
}
