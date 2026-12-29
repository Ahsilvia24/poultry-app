"use client";

import { useState } from "react";
import { ExclusiveSwipeGroup } from "@/components/ExclusiveSwipeGroup";
import { SwipeCommitDeleteRow } from "@/components/SwipeCommitDeleteRow";
import { Card } from "@/components/ui";
import { formatDateKeyLabel } from "@/lib/app-calendar";
import {
  savedWeightProjectionMethodLabel,
  type SavedWeightProjection,
} from "@/lib/weight/savedWeightProjections";

function SavedWeightProjectionRow({
  row,
  timeZone,
  onDelete,
}: {
  row: SavedWeightProjection;
  timeZone?: string | null;
  onDelete: () => void;
}) {
  const [gone, setGone] = useState(false);
  if (gone) return null;

  const method = savedWeightProjectionMethodLabel(row.method);
  const house = row.houseNumber != null ? ` · House ${row.houseNumber}` : "";

  return (
    <SwipeCommitDeleteRow
      rowId={row.id}
      onDelete={() => {
        setGone(true);
        onDelete();
      }}
    >
      <Card className="!py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="min-w-0 flex-1">
            <p className="text-base font-extrabold text-stone-900">{row.weightLbs.toFixed(2)} lb</p>
            <p className="mt-0.5 font-semibold text-stone-500">
              {formatDateKeyLabel(row.savedOn, timeZone)}
              {` · ${method}`}
              {house}
            </p>
          </div>
        </div>
      </Card>
    </SwipeCommitDeleteRow>
  );
}

export function SavedWeightProjectionList({
  rows,
  timeZone,
  onDelete,
}: {
  rows: SavedWeightProjection[];
  timeZone?: string | null;
  onDelete: (id: string) => void;
}) {
  if (rows.length === 0) return null;

  return (
    <section className="mt-4" aria-label="Saved weight projections">
      <h2 className="mb-2 text-[20px] font-bold text-stone-900">Saved</h2>
      <ExclusiveSwipeGroup>
        <div className="space-y-2">
          {rows.map((row) => (
            <SavedWeightProjectionRow
              key={row.id}
              row={row}
              timeZone={timeZone}
              onDelete={() => onDelete(row.id)}
            />
          ))}
        </div>
      </ExclusiveSwipeGroup>
    </section>
  );
}
