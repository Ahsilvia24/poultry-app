"use client";

import { useEffect, useState } from "react";
import { CustomWeightProjectionSection } from "@/components/CustomWeightProjectionSection";
import { useOffline } from "@/components/OfflineProvider";
import { SavedWeightProjectionList } from "@/components/SavedWeightProjectionList";
import {
  ToolsWeightProjections,
  type WeightFarmPayload,
} from "@/components/ToolsWeightProjections";
import { ToolsSectionPanel } from "@/components/ToolsSectionPanel";
import { BackHeader } from "@/components/ui";
import { appTodayKey } from "@/lib/app-calendar";
import {
  appendSavedWeightProjection,
  deleteSavedWeightProjection,
  readSavedWeightProjections,
  type SavedWeightProjection,
} from "@/lib/weight/savedWeightProjections";

export function FarmWeightProjectionView({
  farmId,
  farmName,
  farm,
}: {
  farmId: string;
  farmName: string;
  farm: WeightFarmPayload | null;
}) {
  const { snapshot } = useOffline();
  const timeZone = snapshot?.settings?.appTimeZone;
  const [saved, setSaved] = useState<SavedWeightProjection[]>([]);

  useEffect(() => {
    setSaved(readSavedWeightProjections(farmId));
  }, [farmId]);

  function saveProjection(input: {
    weightLbs: number;
    method: "growth" | "feed";
    houseNumber?: number | null;
  }) {
    setSaved(
      appendSavedWeightProjection(farmId, {
        savedOn: appTodayKey(undefined, timeZone),
        weightLbs: input.weightLbs,
        method: input.method,
        houseNumber: input.houseNumber ?? null,
      }),
    );
  }

  return (
    <div>
      <BackHeader
        href={`/farms/${farmId}`}
        backLabel="Farm"
        title="Weight Projection"
        subtitle={farmName}
      />

      {farm ? (
        <div className="space-y-3">
          <ToolsSectionPanel
            hashId="weight-projections"
            title="Growth Rate"
            showTop={false}
          >
            <ToolsWeightProjections
              farms={[farm]}
              initialFarmId={farm.id}
              lockFarm
              onSaveProjection={({ weightLbs, houseNumber }) =>
                saveProjection({ weightLbs, method: "growth", houseNumber })
              }
            />
          </ToolsSectionPanel>

          <CustomWeightProjectionSection
            farms={[farm]}
            title="Feed Delivered"
            onSaveProjection={(weightLbs) => saveProjection({ weightLbs, method: "feed" })}
          />

          <SavedWeightProjectionList
            rows={saved}
            timeZone={timeZone}
            onDelete={(id) => setSaved(deleteSavedWeightProjection(farmId, id))}
          />
        </div>
      ) : (
        <p className="text-sm text-stone-600">
          Weight projection is available once this farm is active with houses.
        </p>
      )}
    </div>
  );
}
