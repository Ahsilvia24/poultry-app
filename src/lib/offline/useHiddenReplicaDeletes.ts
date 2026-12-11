"use client";

import { useCallback, useState } from "react";
import { useOffline } from "@/components/OfflineProvider";
import { formWrite } from "@/lib/offline/formPairs";
import { useReplicaWrite } from "@/lib/offline/useReplicaWrite";
import type { OfflineFormWrite, OfflineFormWriteAction } from "@/lib/offline/types";

export function useHiddenReplicaDeletes() {
  const { enabled, queue } = useReplicaWrite();
  const { flushPhonePersist } = useOffline();
  const [hiddenIds, setHiddenIds] = useState<string[]>([]);

  const visible = useCallback(
    <T extends { id: string }>(rows: T[]) =>
      hiddenIds.length === 0 ? rows : rows.filter((row) => !hiddenIds.includes(row.id)),
    [hiddenIds],
  );

  function remove(
    id: string,
    action: OfflineFormWriteAction,
    write: Omit<OfflineFormWrite, "action">,
  ) {
    setHiddenIds((ids) => (ids.includes(id) ? ids : [...ids, id]));
    if (!enabled) return;
    queue(formWrite(action, write));
    flushPhonePersist();
  }

  return { visible, remove };
}
