"use client";

import { CustomWeightProjectionSection } from "@/components/CustomWeightProjectionSection";
import {
  ToolsWeightProjections,
  type WeightFarmPayload,
} from "@/components/ToolsWeightProjections";
import { ToolsSectionPanel } from "@/components/ToolsSectionPanel";
import { BackHeader } from "@/components/ui";

export function FarmWeightProjectionView({
  farmId,
  farmName,
  farm,
}: {
  farmId: string;
  farmName: string;
  farm: WeightFarmPayload | null;
}) {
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
            title="Weight Projection - Growth Rate"
            showTop={false}
          >
            <ToolsWeightProjections farms={[farm]} initialFarmId={farm.id} lockFarm />
          </ToolsSectionPanel>

          <CustomWeightProjectionSection farms={[farm]} />
        </div>
      ) : (
        <p className="text-sm text-stone-600">
          Weight projection is available once this farm is active with houses.
        </p>
      )}
    </div>
  );
}
