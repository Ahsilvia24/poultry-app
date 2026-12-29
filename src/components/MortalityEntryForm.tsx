"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useReplicaNavigate } from "@/components/ReplicaLink";
import { addDays, format } from "date-fns";
import { saveMortalityHouseSeriesAction } from "@/app/actions/mortality";
import {
  birdAgeFromPlacement,
  daysSincePlacement,
  flockWeekFromAge,
  mortalityDatesToClear,
  mortalityEntryDateKey,
} from "@/lib/mortality/calculations";
import {
  displayCullCount,
  displayMortalityCount,
  firstUnfilledAfterLastFilled,
  mortalityEntered,
  needsEntry,
  nextRowInColumn,
} from "@/lib/mortality/entryNav";
import { mortalityGridMaxAge } from "@/lib/weeklyMortalityLayout";
import { formatNumber } from "@/lib/utils";
import { BackHeader, Card, PageHeader } from "@/components/ui";
import { MortalityPastePanel } from "@/components/MortalityPastePanel";
import { cn } from "@/lib/utils";
import { housesToSaveFromPaste } from "@/lib/mortality/paste";
import { FixedPhoneKeypad, NumberKeypad } from "@/components/NumberKeypad";
import { useKeypadNav } from "@/components/KeypadNavContext";
import { armKeypadPointerGuard, isKeypadGuardActive } from "@/lib/keypadPointerGuard";
import { formWrite } from "@/lib/offline/formPairs";
import { useReplicaWrite } from "@/lib/offline/useReplicaWrite";

export type MortalityHousePayload = {
  houseFlockId: string;
  houseId?: string;
  flockId?: string;
  houseNumber: number;
  placedBirdCount: number;
  /** This house's place date — not the farm's oldest flock. */
  placementDate?: string;
  existingEntries: Array<{
    mortalityDate: string;
    dailyMortalityCount: number;
    cullCount: number;
    birdAgeInDays?: number;
    mortalityCause: string;
    comments: string | null;
    isDraft: boolean;
  }>;
};

export type MortalityFarmPayload = {
  id: string;
  farmName: string;
  growerName?: string | null;
  farmNumber?: string | null;
  activeFlock: {
    id: string;
    flockNumber: string;
    placementDate: string;
    projectedCatchDate: string | null;
    targetMarketAge: number | null;
    houses: MortalityHousePayload[];
  } | null;
};

type DayRow = {
  age: number;
  mortalityDate: string;
  dailyMortalityCount: string;
  cullCount: string;
  /** True once a saved record exists or the tech edits this day. */
  hasEntry: boolean;
};

function NeedsEntryIcon() {
  return (
    <span
      className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-yellow-400 text-sm font-black leading-none text-yellow-950"
      title="Mortality needs entry"
      aria-label="Mortality needs entry"
    >
      !
    </span>
  );
}

function scrollMortalityCellAboveKeypad(el: HTMLElement) {
  const keypad = document.querySelector<HTMLElement>("[data-mort-keypad]");
  const keypadTop = keypad?.getBoundingClientRect().top ?? window.innerHeight - 280;
  const row = el.closest<HTMLElement>("[data-mort-row]") ?? el;
  const rect = row.getBoundingClientRect();
  const topPad = 72;
  let delta = 0;
  if (rect.bottom + 12 > keypadTop) delta = rect.bottom + 12 - keypadTop;
  else if (rect.top < topPad) delta = rect.top - topPad;
  if (delta === 0) return;
  const scroller = document.querySelector("[data-app-scroll]");
  if (scroller instanceof HTMLElement) {
    const overflowY = getComputedStyle(scroller).overflowY;
    if (overflowY === "auto" || overflowY === "scroll") {
      scroller.scrollTop += delta;
      return;
    }
  }
  window.scrollBy(0, delta);
}

function focusMortalityAge(age: number, field: "culls" | "mortality" = "mortality") {
  const el = document.querySelector<HTMLElement>(`[data-mort-nav="${field}-${age}"]`);
  if (!el) return false;
  scrollMortalityCellAboveKeypad(el);
  el.focus({ preventScroll: true });
  return true;
}

type WeekGroup = {
  week: number;
  rows: DayRow[];
  culls: number;
  mortality: number;
  loss: number;
  ageStart: number;
  ageEnd: number;
};

const SAVE_DEBOUNCE_MS = 500;

function formatDayLabel(mortalityDate: string) {
  const [y, m, d] = mortalityDate.split("-").map(Number);
  const date = new Date(y!, (m ?? 1) - 1, d ?? 1, 12, 0, 0, 0);
  // Sun Mon Tue Wed Thu Fri Sat
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][date.getDay()] ?? "";
  return `${weekday} ${format(date, "M")}·${format(date, "d")}`;
}

function parseLocalDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1, 12, 0, 0, 0);
}

function housePlacementDate(
  house: MortalityHousePayload | null | undefined,
  flock: MortalityFarmPayload["activeFlock"],
): string {
  return house?.placementDate || flock?.placementDate || "";
}

function buildRows(
  placementDate: string,
  catchDate: string,
  house: MortalityHousePayload,
  asOfDateKey: string,
): DayRow[] {
  const placement = parseLocalDate(placementDate);
  const catchEnd = parseLocalDate(catchDate);
  const asOf = parseLocalDate(asOfDateKey);
  const todayAge = birdAgeFromPlacement(placement, asOf);
  const catchAge = birdAgeFromPlacement(placement, catchEnd);
  const byDate = new Map<string, MortalityHousePayload["existingEntries"][number]>();
  for (const entry of house.existingEntries) {
    const dateKey = entry.mortalityDate.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey) && !byDate.has(dateKey)) {
      byDate.set(dateKey, entry);
    }
  }

  function rowForAge(age: number): DayRow {
    const mortalityDate = mortalityEntryDateKey(placementDate, age);
    const existing = byDate.get(mortalityDate);
    return {
      age,
      mortalityDate,
      // Blank until entered — don't seed "0" into empty cull boxes
      dailyMortalityCount: existing ? displayMortalityCount(existing.dailyMortalityCount) : "",
      cullCount: existing ? displayCullCount(existing.cullCount) : "",
      hasEntry: Boolean(existing),
    };
  }

  const known = [...byDate.entries()].map(([dateKey, entry]) => ({
    age: daysSincePlacement(placement, parseLocalDate(dateKey)),
    hasEntry: true,
    dailyMortalityCount: displayMortalityCount(entry.dailyMortalityCount),
    cullCount: displayCullCount(entry.cullCount),
  }));
  const minAge = Math.min(0, ...known.map((row) => row.age));
  const maxAge = mortalityGridMaxAge(todayAge, catchAge, known);

  const rows: DayRow[] = [];
  for (let age = minAge; age <= maxAge; age++) rows.push(rowForAge(age));
  return rows;
}

function resolveCatchDateKey(flock: {
  placementDate: string;
  projectedCatchDate: string | null;
  targetMarketAge: number | null;
}): string {
  if (flock.projectedCatchDate) return flock.projectedCatchDate;
  const placement = parseLocalDate(flock.placementDate);
  const age =
    flock.targetMarketAge != null && flock.targetMarketAge > 0
      ? flock.targetMarketAge
      : 52;
  return format(addDays(placement, age), "yyyy-MM-dd");
}

function groupRowsByWeek(rows: DayRow[]): WeekGroup[] {
  const byWeek = new Map<number, DayRow[]>();
  for (const row of rows) {
    const week = flockWeekFromAge(row.age);
    const list = byWeek.get(week) ?? [];
    list.push(row);
    byWeek.set(week, list);
  }

  return Array.from(byWeek.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([week, weekRows]) => {
      let culls = 0;
      let mortality = 0;
      for (const r of weekRows) {
        culls += Number(r.cullCount || 0);
        mortality += Number(r.dailyMortalityCount || 0);
      }
      return {
        week,
        rows: weekRows,
        culls,
        mortality,
        // Loss = mortality total only (culls are not added)
        loss: mortality,
        ageStart: weekRows[0]!.age,
        ageEnd: weekRows[weekRows.length - 1]!.age,
      };
    });
}

export function MortalityEntryForm({
  farms,
  initialFarmId,
  initialHouseFlockId,
  initialPasteOpen = false,
  asOfDateKey,
}: {
  farms: MortalityFarmPayload[];
  initialFarmId?: string;
  initialHouseFlockId?: string;
  initialPasteOpen?: boolean;
  /** yyyy-MM-dd from the server so SSR and hydrate agree on bird age / needs-entry. */
  asOfDateKey: string;
}) {
  const router = useRouter();
  const openReplica = useReplicaNavigate();
  const { enabled, queue } = useReplicaWrite();
  const [farmId, setFarmId] = useState(
    initialFarmId && farms.some((f) => f.id === initialFarmId)
      ? initialFarmId
      : farms.find((f) => f.activeFlock)?.id ?? farms[0]?.id ?? "",
  );

  /** Opened from a farm, so the page is that farm's only: back arrow, no farm picker. */
  const farmLocked = Boolean(initialFarmId && farms.some((f) => f.id === initialFarmId));

  const farm = useMemo(() => farms.find((f) => f.id === farmId) ?? null, [farms, farmId]);
  const flock = farm?.activeFlock ?? null;
  const houses = flock?.houses ?? [];

  const [houseFlockId, setHouseFlockId] = useState(() => {
    if (initialHouseFlockId && houses.some((h) => h.houseFlockId === initialHouseFlockId)) {
      return initialHouseFlockId;
    }
    // Don't auto-select a house when only a farm is chosen
    return "";
  });
  const jumpOnHouseLoadRef = useRef(Boolean(initialHouseFlockId));

  const house = useMemo(
    () => houses.find((h) => h.houseFlockId === houseFlockId) ?? null,
    [houses, houseFlockId],
  );

  const [rows, setRows] = useState<DayRow[]>([]);
  const [expandedWeeks, setExpandedWeeks] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  /** Bumps to re-run house load/jump when the same house is re-selected. */
  const [jumpToken, setJumpToken] = useState(0);
  /** Bumps to retry focus after exclusive week expand (Enter / jump). */
  const [focusToken, setFocusToken] = useState(0);
  const [pasteOpen, setPasteOpen] = useState(initialPasteOpen);
  const [applyingPaste, setApplyingPaste] = useState(false);
  const [activeField, setActiveField] = useState<{
    kind: "culls" | "mortality";
    age: number;
  } | null>(null);
  const [replaceOnType, setReplaceOnType] = useState(false);
  const { setKeypadOpen } = useKeypadNav();
  const pendingJumpRef = useRef<{ age: number; field: "culls" | "mortality" } | null>(null);

  const rowsRef = useRef(rows);
  const flockRef = useRef(flock);
  const houseRef = useRef(house);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveGenRef = useRef(0);
  const dirtyRef = useRef(false);
  rowsRef.current = rows;
  flockRef.current = flock;
  houseRef.current = house;

  function setMortField(next: { kind: "culls" | "mortality"; age: number } | null) {
    setActiveField(next);
    setKeypadOpen(!!next);
    if (!next && typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  useEffect(() => {
    return () => setKeypadOpen(false, { guard: false });
  }, [setKeypadOpen]);

  function cancelScheduledSave() {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }

  async function performSave() {
    const currentFlock = flockRef.current;
    const currentHouse = houseRef.current;
    const currentRows = rowsRef.current;
    if (!currentFlock || !currentHouse || currentRows.length === 0) return;

    const gen = ++saveGenRef.current;
    dirtyRef.current = false;
    setSaveStatus("saving");
    setError(null);

    const entered = currentRows.filter((r) => r.hasEntry);
    const clearDates = mortalityDatesToClear(
      currentRows.filter((r) => !r.hasEntry).map((r) => ({ date: r.mortalityDate, age: r.age })),
      (currentHouse.existingEntries ?? []).map((entry) => ({
        date: entry.mortalityDate,
        age: entry.birdAgeInDays,
      })),
    );
    if (entered.length === 0 && clearDates.length === 0) {
      setSaveStatus("idle");
      return;
    }

    const payload = {
      flockId: currentHouse.flockId || currentFlock.id,
      houseFlockId: currentHouse.houseFlockId,
      mortalityCause: "UNKNOWN",
      comments: null,
      isDraft: false,
      entries: entered.map((r) => ({
        mortalityDate: r.mortalityDate,
        dailyMortalityCount: r.dailyMortalityCount === "" ? 0 : Number(r.dailyMortalityCount),
        cullCount: r.cullCount === "" ? 0 : Number(r.cullCount),
        birdAgeInDays: r.age,
      })),
      clearDates,
    };
    if (enabled) {
      queue(
        formWrite("saveMortalitySeries", {
          farmId,
          extra: payload,
        }),
      );
      if (gen !== saveGenRef.current) return;
      setSaveStatus("saved");
      return;
    }
    const result = await saveMortalityHouseSeriesAction(payload);

    if (gen !== saveGenRef.current) return;

    if (result?.error) {
      setError(result.error);
      setSaveStatus("idle");
      return;
    }

    setSaveStatus("saved");
  }

  function scheduleSave() {
    dirtyRef.current = true;
    cancelScheduledSave();
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      void performSave();
    }, SAVE_DEBOUNCE_MS);
  }

  function flushSave() {
    if (!dirtyRef.current && !saveTimerRef.current) return;
    cancelScheduledSave();
    void performSave();
  }

  // Keep house selection valid when farm changes — clear invalid house, don't auto-pick
  useEffect(() => {
    if (!flock || houses.length === 0) {
      setHouseFlockId("");
      setRows([]);
      return;
    }
    if (houseFlockId && !houses.some((h) => h.houseFlockId === houseFlockId)) {
      setHouseFlockId("");
    }
  }, [farmId, flock?.id, houses, houseFlockId]);

  useEffect(() => {
    cancelScheduledSave();
    saveGenRef.current += 1;
    dirtyRef.current = false;
    setSaveStatus("idle");
    setError(null);
    pendingJumpRef.current = null;

    if (!flock || !house) {
      setRows([]);
      setExpandedWeeks(new Set());
      return;
    }

    const placementDate = housePlacementDate(house, flock);
    const catchDate = resolveCatchDateKey(flock);
    const built = buildRows(placementDate, catchDate, house, asOfDateKey);
    setRows(built);
    const shouldJump = jumpOnHouseLoadRef.current;
    jumpOnHouseLoadRef.current = true;
    const currentWeek = flockWeekFromAge(
      birdAgeFromPlacement(parseLocalDate(placementDate), parseLocalDate(asOfDateKey)),
    );
    if (!shouldJump) {
      setExpandedWeeks(new Set([currentWeek]));
      return;
    }
    const jumpTo = firstUnfilledAfterLastFilled(built, asOfDateKey);
    const openWeek = jumpTo ? flockWeekFromAge(jumpTo.age) : currentWeek;
    // Exclusive accordion: only the jump target week stays open
    setExpandedWeeks(new Set([openWeek]));
    if (jumpTo) {
      pendingJumpRef.current = { age: jumpTo.age, field: "mortality" };
      setMortField({ kind: "mortality", age: jumpTo.age });
      setReplaceOnType(true);
      setFocusToken((t) => t + 1);
    }
  }, [
    farmId,
    flock?.id,
    flock?.placementDate,
    house?.placementDate,
    flock?.projectedCatchDate,
    flock?.targetMarketAge,
    house?.houseFlockId,
    asOfDateKey,
    jumpToken,
  ]);

  useLayoutEffect(() => {
    const pending = pendingJumpRef.current;
    if (!pending) return;
    const { age, field } = pending;
    const tryFocus = () => focusMortalityAge(age, field);
    if (tryFocus()) {
      pendingJumpRef.current = null;
      return;
    }
    // Week panel may need one frame after exclusive expand
    const id = window.setTimeout(() => {
      if (tryFocus()) pendingJumpRef.current = null;
      else {
        window.setTimeout(() => {
          tryFocus();
          pendingJumpRef.current = null;
        }, 120);
      }
    }, 40);
    return () => window.clearTimeout(id);
  }, [rows, expandedWeeks, houseFlockId, focusToken]);

  useEffect(() => {
    return () => cancelScheduledSave();
  }, []);

  const weekGroups = useMemo(() => groupRowsByWeek(rows), [rows]);

  function toggleWeek(week: number) {
    setExpandedWeeks((prev) => {
      const next = new Set(prev);
      if (next.has(week)) next.delete(week);
      else next.add(week);
      return next;
    });
  }

  function updateRow(age: number, patch: Partial<Pick<DayRow, "dailyMortalityCount" | "cullCount">>) {
    setRows((prev) => {
      const next = prev.map((r) => {
        if (r.age !== age) return r;
        const cullCount = patch.cullCount !== undefined ? patch.cullCount : r.cullCount;
        const dailyMortalityCount =
          patch.dailyMortalityCount !== undefined
            ? patch.dailyMortalityCount
            : r.dailyMortalityCount;
        const hasMort = dailyMortalityCount !== "";
        const hasCull = cullCount !== "";
        return {
          ...r,
          cullCount,
          dailyMortalityCount,
          hasEntry: hasMort || hasCull,
        };
      });
      const placementKey = housePlacementDate(house, flock);
      const placement = placementKey ? parseLocalDate(placementKey) : null;
      const catchDate = flock ? resolveCatchDateKey(flock) : null;
      if (placement && catchDate) {
        const todayAge = birdAgeFromPlacement(placement, parseLocalDate(asOfDateKey));
        const catchAge = birdAgeFromPlacement(placement, parseLocalDate(catchDate));
        const maxAge = mortalityGridMaxAge(todayAge, catchAge, next);
        const have = new Set(next.map((row) => row.age));
        for (let extraAge = 0; extraAge <= maxAge; extraAge++) {
          if (have.has(extraAge)) continue;
          next.push({
            age: extraAge,
            mortalityDate: mortalityEntryDateKey(placementKey, extraAge),
            dailyMortalityCount: "",
            cullCount: "",
            hasEntry: false,
          });
        }
        next.sort((a, b) => a.age - b.age);
      }
      rowsRef.current = next;
      return next;
    });
    setSaveStatus("idle");
    scheduleSave();
  }

  function focusAgeInColumn(field: "culls" | "mortality", age: number) {
    if (!rowsRef.current.some((r) => r.age === age)) return;
    const week = flockWeekFromAge(age);
    const row = rowsRef.current.find((r) => r.age === age);
    const value = field === "culls" ? row?.cullCount ?? "" : row?.dailyMortalityCount ?? "";
    setMortField({ kind: field, age });
    // Empty box: first digit starts a new number. Filled box: caret is at the
    // far right so Backspace deletes the last digit.
    setReplaceOnType(value === "");
    setExpandedWeeks((prev) => {
      if (prev.has(week)) return prev;
      const next = new Set(prev);
      next.add(week);
      return next;
    });
    pendingJumpRef.current = { age, field };
    setFocusToken((t) => t + 1);
  }

  function focusPrevInColumn(field: "culls" | "mortality", age: number) {
    focusAgeInColumn(field, age - 1);
  }

  function getActiveValue() {
    if (!activeField) return "";
    const row = rowsRef.current.find((r) => r.age === activeField.age);
    if (!row) return "";
    return activeField.kind === "culls" ? row.cullCount : row.dailyMortalityCount;
  }

  function setActiveValue(next: string) {
    if (!activeField) return;
    if (activeField.kind === "culls") updateRow(activeField.age, { cullCount: next });
    else updateRow(activeField.age, { dailyMortalityCount: next });
  }

  function onDigit(d: string) {
    if (!activeField || !/^[0-9]$/.test(d)) return;
    const current = getActiveValue();
    const next = replaceOnType ? d : current === "0" ? d : `${current}${d}`;
    setReplaceOnType(false);
    setActiveValue(next);
  }

  function onBackspace() {
    if (!activeField) return;
    const current = getActiveValue();
    if (current === "") {
      const prevAge = activeField.age - 1;
      if (rowsRef.current.some((r) => r.age === prevAge)) {
        focusPrevInColumn(activeField.kind, activeField.age);
      }
      return;
    }
    setReplaceOnType(false);
    setActiveValue(current.slice(0, -1));
  }

  function onEnter() {
    if (!activeField) return;
    flushSave();
    const next = nextRowInColumn(rowsRef.current, activeField.age);
    if (next) {
      focusAgeInColumn(activeField.kind, next.age);
    } else {
      setMortField(null);
    }
  }
  const onEnterRef = useRef(onEnter);
  onEnterRef.current = onEnter;
  const onBackspaceRef = useRef(onBackspace);
  onBackspaceRef.current = onBackspace;

  useEffect(() => {
    if (!activeField) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Backspace") {
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        onBackspaceRef.current();
        return;
      }
      if (event.key !== "Enter" && event.key !== "NumpadEnter") return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      onEnterRef.current();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [activeField]);

  function ignoreLeftoverTap() {
    return isKeypadGuardActive() || Boolean(activeField);
  }

  function changeFarm(nextFarmId: string) {
    if (ignoreLeftoverTap()) {
      flushSave();
      setMortField(null);
      return;
    }
    flushSave();
    setFarmId(nextFarmId);
    setPasteOpen(false);
    setSaveStatus("idle");
    setError(null);
    jumpOnHouseLoadRef.current = false;
    pendingJumpRef.current = null;
    setMortField(null);
    setHouseFlockId("");
    setRows([]);
    setExpandedWeeks(new Set());
    openReplica(`/mortality?farmId=${nextFarmId}`);
  }

  function applyPastedMortality(saves: ReturnType<typeof housesToSaveFromPaste>) {
    const currentFlock = flockRef.current;
    if (!currentFlock || saves.length === 0) return;
    flushSave();
    setApplyingPaste(true);
    setError(null);
    try {
      if (!enabled) {
        setError("Farms are not loaded on this phone yet. Paste again after the farm list is on the phone.");
        return;
      }
      for (const save of saves) {
        const house = houses.find((h) => h.houseFlockId === save.house.houseFlockId);
        const payload = {
          flockId: house?.flockId || currentFlock.id,
          houseFlockId: save.house.houseFlockId,
          mortalityCause: "UNKNOWN" as const,
          comments: null,
          isDraft: false,
          entries: save.entries,
          clearDates: [] as string[],
        };
        const queued = queue(
          formWrite("saveMortalitySeries", {
            farmId,
            extra: payload,
          }),
        );
        if (!queued) {
          setError("Could not save pasted mortality on this phone.");
          return;
        }
      }
      const currentSave = saves.find((save) => save.house.houseFlockId === houseFlockId);
      if (currentSave && house && flock) {
        const rebuilt = buildRows(
          housePlacementDate(house, flock),
          resolveCatchDateKey(flock),
          {
            ...house,
            existingEntries: currentSave.entries.map((entry) => ({
              mortalityDate: entry.mortalityDate,
              dailyMortalityCount: entry.dailyMortalityCount,
              cullCount: entry.cullCount,
              birdAgeInDays: entry.birdAgeInDays,
              mortalityCause: "UNKNOWN",
              comments: null,
              isDraft: false,
            })),
          },
          asOfDateKey,
        );
        setRows(rebuilt);
      }
      setPasteOpen(false);
      setSaveStatus("saved");
    } finally {
      setApplyingPaste(false);
    }
  }

  function changeHouse(nextHouseId: string) {
    if (ignoreLeftoverTap()) {
      flushSave();
      setMortField(null);
      return;
    }
    flushSave();
    jumpOnHouseLoadRef.current = true;
    setSaveStatus("idle");
    setError(null);
    // Collapse immediately so only the jump week re-opens after load
    setExpandedWeeks(new Set());
    setMortField(null);
    if (nextHouseId === houseFlockId) {
      setJumpToken((t) => t + 1);
      return;
    }
    setHouseFlockId(nextHouseId);
    openReplica(`/mortality?farmId=${farmId}&houseFlockId=${nextHouseId}`);
  }

  const pasteButton =
    flock && houses.length > 0 ? (
      <button
        type="button"
        onClick={() => {
          if (ignoreLeftoverTap()) return;
          flushSave();
          setMortField(null);
          setPasteOpen((open) => !open);
        }}
        className="rounded-lg bg-stone-800 px-3 py-2 text-sm font-semibold text-white"
      >
        {pasteOpen ? "Close paste" : "Paste mortality"}
      </button>
    ) : null;

  return (
    <div className="space-y-3">
      {farmLocked && farm ? (
        <>
          <BackHeader href={`/farms/${farm.id}`} backLabel="Farm" title="Mortality Entry" />
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 truncate text-lg font-bold text-stone-900">{farm.farmName}</p>
            {pasteButton ? <div className="shrink-0">{pasteButton}</div> : null}
          </div>
        </>
      ) : (
        <PageHeader title="Mortality Entry" actions={pasteButton} />
      )}
      <div className="space-y-2">
        {farmLocked ? null : (
          <div className="-mx-1 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
            <div className="flex w-max flex-nowrap gap-2">
              {farms.map((f) => {
                const active = f.id === farmId;
                const disabled = !f.activeFlock;
                return (
                  <button
                    key={f.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => changeFarm(f.id)}
                    className={cn(
                      "shrink-0 rounded-lg px-3 py-2 text-sm font-semibold whitespace-nowrap",
                      active
                        ? "bg-emerald-700 text-white"
                        : "bg-stone-200 text-stone-800 hover:bg-stone-300",
                      disabled && "cursor-not-allowed opacity-50 hover:bg-stone-200",
                    )}
                  >
                    {f.farmName}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {pasteOpen && farm && flock ? (
          <MortalityPastePanel
            farm={{
              id: farm.id,
              farmName: farm.farmName,
              catchDateKey: resolveCatchDateKey(flock),
              houses: houses.map((h) => ({
                houseFlockId: h.houseFlockId,
                houseNumber: h.houseNumber,
                placementDate: housePlacementDate(h, flock),
                placedBirdCount: h.placedBirdCount,
                existingEntries: h.existingEntries,
              })),
            }}
            farms={farms.map((f) => ({
              id: f.id,
              farmName: f.farmName,
              growerName: f.growerName,
              farmNumber: f.farmNumber,
            }))}
            asOfDateKey={asOfDateKey}
            applying={applyingPaste}
            onCancel={() => setPasteOpen(false)}
            onSwitchFarm={(nextFarmId) => {
              changeFarm(nextFarmId);
              setPasteOpen(true);
            }}
            onApply={(saves) => {
              void applyPastedMortality(saves);
            }}
          />
        ) : null}

        {houses.length > 0 ? (
          <div className="-mx-1 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
            <div className="flex w-max flex-nowrap gap-2">
              {houses.map((h) => (
                <button
                  key={h.houseFlockId}
                  type="button"
                  onClick={() => changeHouse(h.houseFlockId)}
                  className={cn(
                    "shrink-0 rounded-lg px-3 py-2 text-sm font-semibold whitespace-nowrap",
                    h.houseFlockId === houseFlockId
                      ? "bg-emerald-700 text-white"
                      : "bg-stone-200 text-stone-800 hover:bg-stone-300",
                  )}
                >
                  House {h.houseNumber}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {flock && house ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-stone-600">
            <p>
              House <span className="font-semibold">{house.houseNumber}</span> · Placed{" "}
              {formatNumber(house.placedBirdCount)} ·{" "}
              <span className="font-semibold text-stone-900">
                {format(parseLocalDate(housePlacementDate(house, flock)), "EEE M/d")}
              </span>
              {" · "}
              <span className="font-semibold text-stone-900">
                {birdAgeFromPlacement(
                  parseLocalDate(housePlacementDate(house, flock)),
                  parseLocalDate(asOfDateKey),
                )}
                d
              </span>
            </p>
            {saveStatus === "saving" ? (
              <span className="text-stone-500">Saving…</span>
            ) : saveStatus === "saved" ? (
              <span className="font-medium text-emerald-800">Saved</span>
            ) : null}
          </div>
        ) : flock ? (
          <p className="text-sm text-stone-500">Select a house to enter mortality.</p>
        ) : (
          <p className="text-sm text-amber-800">This farm has no active flock or houses.</p>
        )}
      </div>

      {house && rows.length > 0 ? (
        <div className={cn("space-y-2", activeField && "pb-72")}>
          {weekGroups.map((group) => {
            const open = expandedWeeks.has(group.week);
            return (
              <Card key={group.week} className="!p-0 overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    if (isKeypadGuardActive()) return;
                    setMortField(null);
                    toggleWeek(group.week);
                  }}
                  className="flex min-h-11 w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-stone-50"
                  aria-expanded={open}
                >
                  <span className="w-4 shrink-0 text-stone-500" aria-hidden="true">
                    {open ? "▾" : "▸"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="font-bold text-stone-900">Week {group.week}</span>
                    <span className="ml-2 text-sm text-stone-500">
                      Ages {group.ageStart}–{group.ageEnd}
                    </span>
                  </span>
                  <span className="shrink-0 text-sm text-stone-600">
                    Culls <span className="font-semibold text-stone-900">{group.culls}</span>
                    <span className="mx-1.5 text-stone-300">·</span>
                    Loss <span className="font-semibold text-stone-900">{group.loss}</span>
                  </span>
                </button>

                {open ? (
                  <div className="border-t border-stone-100">
                    <div className="flex items-center bg-stone-100 px-2.5 py-1.5 text-[11px] font-extrabold uppercase tracking-wide text-stone-500">
                      <span className="min-w-0 flex-1">Age / Date</span>
                      <span className="w-16 text-center">Culls</span>
                      <span className="w-16 text-center">Mort</span>
                      <span className="w-[4.25rem] text-right">Loss</span>
                    </div>
                    {group.rows.map((row) => {
                      const loss = Number(row.dailyMortalityCount || 0);
                      const cullActive =
                        activeField?.kind === "culls" && activeField.age === row.age;
                      const mortActive =
                        activeField?.kind === "mortality" && activeField.age === row.age;
                      return (
                        <div
                          key={row.age}
                          data-mort-row={row.age}
                          className="flex items-center gap-1 border-t border-stone-100 px-2.5 py-1.5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold leading-tight text-stone-900">
                              {row.age === 0 ? "Day 0" : `Age ${row.age}`}
                            </p>
                            <p className="text-xs leading-tight text-stone-500">
                              {formatDayLabel(row.mortalityDate)}
                              {row.age === 0 ? " · placement" : ""}
                            </p>
                          </div>
                          <button
                            type="button"
                            aria-label={`Culls day ${row.age}`}
                            data-mort-nav={`culls-${row.age}`}
                            onClick={() => focusAgeInColumn("culls", row.age)}
                            className={cn(
                              "h-10 w-16 shrink-0 rounded-lg border bg-white text-center text-base font-semibold tabular-nums text-stone-900",
                              cullActive ? "border-2 border-emerald-700" : "border-stone-300",
                            )}
                          >
                            {row.cullCount}
                          </button>
                          <button
                            type="button"
                            aria-label={`Mortality day ${row.age}`}
                            data-mort-nav={`mortality-${row.age}`}
                            onClick={() => focusAgeInColumn("mortality", row.age)}
                            className={cn(
                              "h-10 w-16 shrink-0 rounded-lg border bg-white text-center text-base font-semibold tabular-nums text-stone-900",
                              mortActive ? "border-2 border-emerald-700" : "border-stone-300",
                            )}
                          >
                            {row.dailyMortalityCount}
                          </button>
                          <div className="flex w-[4.25rem] shrink-0 items-center justify-end pr-0.5">
                            {needsEntry(row, asOfDateKey) ? (
                              <NeedsEntryIcon />
                            ) : mortalityEntered(row) ? (
                              <span className="text-sm font-bold tabular-nums text-stone-900">
                                {loss}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      ) : null}

      {error ? <p className="text-sm font-medium text-red-700">{error}</p> : null}

      {activeField ? (
        <FixedPhoneKeypad
          mort
          onDismiss={() => {
            flushSave();
            setMortField(null);
          }}
        >
          <NumberKeypad
            onDigit={onDigit}
            onBackspace={onBackspace}
            onEnter={onEnter}
            extraAction={
              farmId && house
                ? {
                    label: `Back to House ${house.houseNumber}`,
                    onPress: () => {
                      const params = new URLSearchParams();
                      params.set("focusHouseFlockId", house.houseFlockId);
                      if (house.houseId) params.set("focusHouseId", house.houseId);
                      armKeypadPointerGuard();
                      flushSave();
                      // Close the keypad before the route swap so the tab bar is
                      // already visible on the house page.
                      setMortField(null);
                      openReplica(`/farms/${farmId}?${params.toString()}`);
                    },
                  }
                : undefined
            }
          />
        </FixedPhoneKeypad>
      ) : null}
    </div>
  );
}
