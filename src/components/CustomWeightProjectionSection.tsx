"use client";

import { useCallback, useState } from "react";
import { copyPlainText } from "@/lib/copyPlainText";
import { ToolsSectionPanel } from "@/components/ToolsSectionPanel";
import type { WeightFarmPayload } from "@/components/ToolsWeightProjections";
import { WeightProjectionManualTile } from "@/components/WeightProjectionManualTile";

export function CustomWeightProjectionSection({
  farms = [],
  title = "Weight Projection - Feed",
  onSaveProjection,
}: {
  farms?: WeightFarmPayload[];
  title?: string;
  onSaveProjection?: (weightLbs: number) => void;
} = {}) {
  const [copyText, setCopyText] = useState("");

  const onCopy = useCallback(async () => {
    const text = copyText.trim();
    if (!text) return;
    await copyPlainText(text);
  }, [copyText]);

  return (
    <ToolsSectionPanel
      hashId="weight-projections-manual"
      title={title}
      onCopy={onCopy}
      copyLabel="Copy weight projection - feed"
    >
      <WeightProjectionManualTile
        farms={farms}
        onCopyTextChange={setCopyText}
        onSaveProjection={onSaveProjection}
      />
    </ToolsSectionPanel>
  );
}
