"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ensureOwnerSnapshot,
  loadIdAliases,
  loadLatestBackup,
  loadLocalSnapshot,
  loadOutbox,
  persistPhoneStorage,
  saveOutbox,
} from "@/lib/offline/idb";
import { persistOwnerFarms } from "@/lib/offline/persistOwnerFarms";
import { normalizeOwnerEmail } from "@/lib/offline/ownerEmail";
import { pickPersonName } from "@/lib/person-name";
import { unlockPhoneOwner } from "@/lib/offline/phoneUnlock";
import { seedAndMergeFollowUpCompletions } from "@/lib/offline/followUpCompletions";
import { repairDuplicateFlockIds } from "@/lib/offline/repairFlockIds";
import { seedAndMergeServiceForms } from "@/lib/offline/serviceForms";
import { uploadLeftoverWrites } from "@/lib/offline/uploadLeftoverWrites";
import { applyFormWrite, coalesceFormWrite } from "@/lib/offline/applyWrites";
import { snapshotHasFarmGraph } from "@/lib/offline/hasFarmGraph";
import { reportUnsynced } from "@/lib/offline/flushOutbox";
import { syncPhoneToWebsite, type SyncPhoneResult } from "@/lib/offline/syncPhoneToWebsite";
import type { IdAliases } from "@/lib/offline/remapIds";
import type { OfflineFormWrite, OfflineOutboxItem, OfflineSnapshot } from "@/lib/offline/types";
import { warmOfflineAssets } from "@/lib/offline/warmOfflineAssets";

type OfflineContextValue = {
  snapshot: OfflineSnapshot | null;
  ready: boolean;
  syncing: boolean;
  pendingCount: number;
  lastBackupAt: string | null;
  aliases: IdAliases;
  enqueue: (item: Omit<OfflineOutboxItem, "id" | "createdAt">) => Promise<void>;
  syncNow: () => Promise<SyncPhoneResult>;
  replaceSnapshot: (snapshot: OfflineSnapshot) => void;
  patchSnapshot: (fn: (snapshot: OfflineSnapshot) => OfflineSnapshot) => void;
  /** Apply a write on this phone. Does not wait on the website. */
  commitLocalWrite: (write: OfflineFormWrite) => Promise<boolean>;
  /** Flush the pending farm copy to IndexedDB now (e.g. after a schedule check). */
  flushPhonePersist: () => void;
};

const OfflineContext = createContext<OfflineContextValue | null>(null);

export function OfflineProvider({
  children,
  ownerEmail,
  ownerUserId,
  ownerName,
}: {
  children: ReactNode;
  ownerEmail?: string;
  ownerUserId?: string;
  ownerName?: string;
}) {
  const owner = normalizeOwnerEmail(ownerEmail ?? "");
  const [snapshot, setSnapshot] = useState<OfflineSnapshot | null>(null);
  const [ready, setReady] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [aliases, setAliases] = useState<IdAliases>({});

  const replicaGen = useRef(0);
  const outboxTail = useRef(Promise.resolve());
  const pendingPersist = useRef<OfflineSnapshot | null>(null);
  const persistTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapshotRef = useRef<OfflineSnapshot | null>(null);
  const readyRef = useRef(false);
  const phoneWrites = useRef(0);
  const loadWaiters = useRef<Array<(snapshot: OfflineSnapshot | null) => void>>([]);

  const rememberBackup = useCallback(async (email: string) => {
    const latest = await loadLatestBackup(email);
    setLastBackupAt(latest?.savedAt ?? null);
  }, []);

  const flushPersist = useCallback(() => {
    if (persistTimer.current != null) {
      clearTimeout(persistTimer.current);
      persistTimer.current = null;
    }
    const next = pendingPersist.current;
    pendingPersist.current = null;
    if (!next) return;
    void persistOwnerFarms(next, owner);
  }, [owner]);

  const queuePersist = useCallback(
    (next: OfflineSnapshot) => {
      pendingPersist.current = next;
      if (persistTimer.current != null) clearTimeout(persistTimer.current);
      // Paint the new hours first. IndexedDB clones the whole farm copy on the main thread.
      persistTimer.current = setTimeout(flushPersist, 0);
    },
    [flushPersist],
  );

  const replaceSnapshot = useCallback((next: OfflineSnapshot) => {
    setSnapshot((current) => {
      const merged = repairDuplicateFlockIds(
        seedAndMergeServiceForms(
          seedAndMergeFollowUpCompletions(next, current),
          current,
        ),
      ).snapshot;
      snapshotRef.current = merged;
      queuePersist(merged);
      return merged;
    });
  }, [queuePersist]);

  const patchSnapshot = useCallback((fn: (current: OfflineSnapshot) => OfflineSnapshot) => {
    const current = snapshotHasFarmGraph(snapshotRef.current) ? snapshotRef.current : null;
    if (!current) return;
    // Apply on the phone copy before React paints so schedule checks and
    // other queue() writes are already in snapshotRef + pendingPersist.
    // Same guard as commitLocalWrite: a slow IndexedDB hydrate must not
    // wipe End Flock / mortality / other phone edits that already painted.
    replicaGen.current += 1;
    phoneWrites.current += 1;
    const next = fn(current);
    snapshotRef.current = next;
    queuePersist(next);
    setSnapshot(next);
  }, [queuePersist]);

  const finishLoad = useCallback((snapshot: OfflineSnapshot | null) => {
    readyRef.current = true;
    const waiters = loadWaiters.current;
    loadWaiters.current = [];
    for (const resolve of waiters) resolve(snapshot);
  }, []);

  const waitForPhoneSnapshot = useCallback(async () => {
    if (readyRef.current) return snapshotRef.current;
    return new Promise<OfflineSnapshot | null>((resolve) => {
      loadWaiters.current.push(resolve);
    });
  }, []);

  const enqueue = useCallback((item: Omit<OfflineOutboxItem, "id" | "createdAt">) => {
    const full: OfflineOutboxItem = {
      ...item,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    const run = async () => {
      const items = await loadOutbox();
      const next = coalesceFormWrite(items, full);
      setPendingCount(next.length);
      await saveOutbox(next);
      void reportUnsynced(true);
    };
    const queued = outboxTail.current.then(run, run);
    outboxTail.current = queued.then(
      () => undefined,
      () => undefined,
    );
    // Do not flush to the website on every local write. Bad/slow cell used to
    // hang End Flock and farm-info saves for seconds even after the phone
    // already showed the change. Leftover uploads still run on app open,
    // when the phone comes back online, and from Settings → Sync data.
    return queued;
  }, []);

  const commitLocalWrite = useCallback(
    async (write: OfflineFormWrite) => {
      await waitForPhoneSnapshot();
      let source = snapshotHasFarmGraph(snapshotRef.current) ? snapshotRef.current : null;
      if (!source && owner && ownerUserId) {
        const created = await ensureOwnerSnapshot({
          email: owner,
          userId: ownerUserId,
          userName: pickPersonName(ownerName),
        });
        if (!snapshotHasFarmGraph(snapshotRef.current)) {
          snapshotRef.current = created;
          source = created;
        } else {
          source = snapshotRef.current;
        }
      }
      if (!snapshotHasFarmGraph(source)) return false;
      const base = source;
      phoneWrites.current += 1;
      setSnapshot((current) => {
        const start = snapshotHasFarmGraph(current) ? current : base;
        const next = applyFormWrite(start, write);
        snapshotRef.current = next;
        queuePersist(next);
        return next;
      });
      void enqueue({ kind: "formWrite", payload: write });
      return true;
    },
    [enqueue, owner, ownerName, ownerUserId, queuePersist, waitForPhoneSnapshot],
  );

  const syncNow = useCallback(async () => {
    setSyncing(true);
    try {
      const result = await syncPhoneToWebsite();
      setAliases(result.aliases);
      setPendingCount(result.pending);
      return result;
    } catch {
      const leftover = await loadOutbox();
      const stored = await loadIdAliases();
      setPendingCount(leftover.length);
      setAliases(stored);
      return {
        ok: false as const,
        pending: leftover.length,
        aliases: stored,
        reason: "leftover" as const,
      };
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (owner) unlockPhoneOwner(owner);
    (async () => {
      try {
        await persistPhoneStorage();
        let local = await loadLocalSnapshot(owner);
        if (!local && owner && ownerUserId) {
          local = await ensureOwnerSnapshot({
            email: owner,
            userId: ownerUserId,
            userName: pickPersonName(ownerName),
          });
        }
        const storedAliases = await loadIdAliases(owner);
        const seededRaw = local ? seedAndMergeFollowUpCompletions(local) : null;
        const repairedResult = seededRaw ? repairDuplicateFlockIds(seededRaw) : null;
        const seeded = repairedResult?.snapshot ?? null;
        const writesAtLoad = phoneWrites.current;
        if (!cancelled) {
          if (seeded && phoneWrites.current === writesAtLoad) {
            snapshotRef.current = seeded;
            if (repairedResult?.repaired) queuePersist(seeded);
          }
          setSnapshot((current) => {
            if (phoneWrites.current !== writesAtLoad && snapshotHasFarmGraph(current)) return current;
            if (phoneWrites.current !== writesAtLoad && snapshotHasFarmGraph(snapshotRef.current)) {
              return snapshotRef.current;
            }
            return seeded ?? current;
          });
          setAliases(storedAliases);
          if (owner) await rememberBackup(owner);
        }
      } finally {
        if (!cancelled) {
          setReady(true);
          finishLoad(snapshotRef.current);
        }
      }
      if (cancelled) return;
      void warmOfflineAssets();
      const queued = await loadOutbox();
      if (!cancelled) setPendingCount(queued.length);
      await uploadLeftoverWrites(owner);
      if (!cancelled) setPendingCount((await loadOutbox()).length);
    })();
    return () => {
      cancelled = true;
    };
  }, [finishLoad, owner, ownerName, ownerUserId, queuePersist, rememberBackup]);

  useEffect(() => {
    function onHide() {
      if (document.visibilityState === "hidden") flushPersist();
    }
    window.addEventListener("pagehide", flushPersist);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flushPersist);
      document.removeEventListener("visibilitychange", onHide);
      flushPersist();
    };
  }, [flushPersist]);

  useEffect(() => {
    const onOnline = () => {
      void (async () => {
        await uploadLeftoverWrites(owner);
        setPendingCount((await loadOutbox()).length);
      })();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [owner]);

  const value = useMemo(
    () => ({
      snapshot,
      ready,
      syncing,
      pendingCount,
      lastBackupAt,
      aliases,
      enqueue,
      syncNow,
      replaceSnapshot,
      patchSnapshot,
      commitLocalWrite,
      flushPhonePersist: flushPersist,
    }),
    [
      snapshot,
      ready,
      syncing,
      pendingCount,
      lastBackupAt,
      aliases,
      enqueue,
      syncNow,
      replaceSnapshot,
      patchSnapshot,
      commitLocalWrite,
      flushPersist,
    ],
  );

  return <OfflineContext.Provider value={value}>{children}</OfflineContext.Provider>;
}

const missingOffline: OfflineContextValue = {
  snapshot: null,
  ready: true,
  syncing: false,
  pendingCount: 0,
  lastBackupAt: null,
  aliases: {},
  enqueue: async () => undefined,
  syncNow: async () => ({
    ok: false,
    pending: 0,
    aliases: {},
    reason: "unreachable",
  }),
  replaceSnapshot: () => undefined,
  patchSnapshot: () => undefined,
  commitLocalWrite: async () => false,
  flushPhonePersist: () => undefined,
};

export function useOffline() {
  return useContext(OfflineContext) ?? missingOffline;
}
