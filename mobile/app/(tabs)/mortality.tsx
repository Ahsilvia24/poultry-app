import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type TextInput as TextInputType,
  type ScrollView as ScrollViewType,
} from "react-native";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  getMortalityForm,
  getHouseMortalitySeries,
  saveHouseMortalitySeries,
} from "../../src/repos/data";
import {
  birdAgeFromPlacement,
  daysSincePlacement,
  flockWeekFromAge,
  mortalityDatesToClear,
  mortalityEntryDateKey,
} from "../../src/lib/mortality";
import { mortalityGridMaxAge } from "../../src/lib/weeklyMortalityLayout";
import { addDaysKey, todayKey } from "../../src/lib/ids";
import {
  getFarmNavContext,
  setFarmNavContext,
} from "../../src/lib/farmNavContext";
import { useTabScrollToTop } from "../../src/lib/tabScroll";
import { colors, styles } from "../../src/theme";
import { weekJumpScrollDelta } from "../../src/lib/weekJumpScroll";
import { CUSTOM_KEYPAD_HEIGHT } from "../../src/lib/scrollField";
import {
  BackHeader,
  Card,
  Chip,
  PageHeader,
  formatNumber,
} from "../../src/components/ui";
import { MortalityPastePanel } from "../../src/components/MortalityPastePanel";
import { housesToSaveFromPaste } from "../../src/lib/mortalityPaste";

const WEEK_SCROLL_PAD = 8;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SAVE_DEBOUNCE_MS = 500;

function formatDayLabel(dateKey: string) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const date = new Date(y!, (m ?? 1) - 1, d ?? 1, 12, 0, 0, 0);
  return `${WEEKDAYS[date.getDay()]} ${m}/${d}`;
}

type DayRow = {
  age: number;
  mortalityDate: string;
  cullCount: string;
  dailyMortalityCount: string;
  /** True once a saved record exists or the tech edits this day. */
  hasEntry: boolean;
};

function NeedsEntryIcon() {
  return (
    <View
      accessibilityLabel="Mortality needs entry"
      style={{
        width: 22,
        height: 22,
        borderRadius: 11,
        backgroundColor: "#facc15",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Text style={{ fontWeight: "900", fontSize: 13, color: "#713f12", lineHeight: 16 }}>!</Text>
    </View>
  );
}

/** True once mortality (daily loss) has been entered for the day — including 0. */
function mortalityEntered(row: DayRow) {
  return row.dailyMortalityCount !== "";
}

/**
 * Past/today with no mortality total yet — Loss cell shows !.
 * Day 0 is usually left blank (entry starts on day 1), so it never prompts.
 * Culls are optional metadata and do not clear the !.
 */
function needsEntry(row: DayRow, today: string) {
  return row.age > 0 && row.mortalityDate <= today && !mortalityEntered(row);
}

/**
 * First past/today day still missing a mortality total after the last day
 * that has one. If none entered yet, the earliest day that needs entry.
 * When every past/today box is filled, the next empty box after that
 * (usually tomorrow) so the keypad still opens.
 */
function firstUnfilledAfterLastFilled(rows: DayRow[], today: string): DayRow | null {
  let lastFilledAge = -1;
  for (const row of rows) {
    if (mortalityEntered(row)) lastFilledAge = Math.max(lastFilledAge, row.age);
  }
  const afterLast = rows.find((r) => r.age > lastFilledAge && needsEntry(r, today));
  if (afterLast) return afterLast;
  if (lastFilledAge < 0) {
    return rows.find((r) => needsEntry(r, today)) ?? null;
  }
  return rows.find((r) => r.age > lastFilledAge && r.age > 0 && !mortalityEntered(r)) ?? null;
}

type FieldKind = "culls" | "mort";

function displayCullCount(count: number | null | undefined): string {
  if (count == null || !Number.isFinite(count) || count === 0) return "";
  return String(count);
}

function displayMortalityCount(count: number | null | undefined): string {
  if (count == null || !Number.isFinite(count)) return "";
  return String(count);
}

function nextRowInColumn(rows: DayRow[], afterAge: number): DayRow | null {
  return rows.find((r) => r.age === afterAge + 1) ?? null;
}

type ActiveField = {
  kind: FieldKind;
  age: number;
};

function ChipScroller({ children }: { children: React.ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginBottom: 10 }}
      contentContainerStyle={{ flexDirection: "row", alignItems: "center", paddingRight: 8 }}
    >
      {children}
    </ScrollView>
  );
}

function fieldKey(kind: FieldKind, age: number) {
  return `${kind}-${age}`;
}

function MortalityKeypad({
  onDigit,
  onBackspace,
  onEnter,
  onBackToHouse,
  backToHouseLabel,
  onLayout,
}: {
  onDigit: (d: string) => void;
  onBackspace: () => void;
  onEnter: () => void;
  onBackToHouse?: () => void;
  backToHouseLabel?: string;
  onLayout?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;
  const holdDelay = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdTick = useRef<ReturnType<typeof setInterval> | null>(null);

  function stopBackspaceHold() {
    if (holdDelay.current) clearTimeout(holdDelay.current);
    if (holdTick.current) clearInterval(holdTick.current);
    holdDelay.current = null;
    holdTick.current = null;
  }

  function startBackspaceHold() {
    stopBackspaceHold();
    onBackspace();
    holdDelay.current = setTimeout(() => {
      holdTick.current = setInterval(onBackspace, 70);
    }, 380);
  }

  useEffect(() => () => stopBackspaceHold(), []);
  return (
    <View
      onLayout={onLayout}
      style={{
        borderTopWidth: 1,
        borderTopColor: colors.border,
        backgroundColor: "#e7e5e4",
        paddingHorizontal: 8,
        paddingTop: 8,
        // Tabs are hidden while the keypad is open — keep home-indicator padding here
        paddingBottom: Math.max(insets.bottom, 8),
        gap: 8,
      }}
    >
      {onBackToHouse ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={backToHouseLabel ?? "Back to house"}
          onPress={onBackToHouse}
          style={({ pressed }) => ({
            minHeight: 48,
            borderRadius: 10,
            backgroundColor: colors.accentDark,
            alignItems: "center",
            justifyContent: "center",
            paddingHorizontal: 12,
            opacity: pressed ? 0.88 : 1,
          })}
        >
          <Text style={{ color: "#fff", fontWeight: "800", fontSize: 16 }}>
            {backToHouseLabel ?? "Back to house"}
          </Text>
        </Pressable>
      ) : null}
      {[0, 1, 2].map((row) => (
        <View key={row} style={{ flexDirection: "row", gap: 8 }}>
          {keys.slice(row * 3, row * 3 + 3).map((d) => (
            <Pressable
              key={d}
              onPress={() => onDigit(d)}
              style={keypadKey}
            >
              <Text style={keypadKeyText}>{d}</Text>
            </Pressable>
          ))}
        </View>
      ))}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Pressable
          onPressIn={startBackspaceHold}
          onPressOut={stopBackspaceHold}
          style={[keypadKey, keypadActionKey]}
        >
          <Text style={keypadKeyText}>⌫</Text>
        </Pressable>
        <Pressable onPress={() => onDigit("0")} style={keypadKey}>
          <Text style={keypadKeyText}>0</Text>
        </Pressable>
        <Pressable onPress={onEnter} style={[keypadKey, keypadEnterKey]}>
          <Text style={[keypadKeyText, { color: "#fff" }]}>Enter</Text>
        </Pressable>
      </View>
    </View>
  );
}

function paramValue(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default function MortalityScreen() {
  const navigation = useNavigation();
  const router = useRouter();
  const params = useLocalSearchParams<{
    farmId?: string | string[];
    houseFlockId?: string | string[];
    /** Changes on every Enter mortality tap so same-house re-entry still jumps. */
    jump?: string | string[];
    paste?: string | string[];
  }>();
  const farmIdParam = paramValue(params.farmId);
  const houseFlockIdParam = paramValue(params.houseFlockId);
  const jumpParam = paramValue(params.jump);
  const pasteParam = paramValue(params.paste);
  const [farmId, setFarmId] = useState(farmIdParam);
  const [houseFlockId, setHouseFlockId] = useState(houseFlockIdParam);
  const [payload, setPayload] = useState<ReturnType<typeof getMortalityForm> | null>(null);
  const [rows, setRows] = useState<DayRow[]>([]);
  const [expandedWeeks, setExpandedWeeks] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [pasteOpen, setPasteOpen] = useState(pasteParam === "1");
  const [applyingPaste, setApplyingPaste] = useState(false);
  const [activeField, setActiveField] = useState<ActiveField | null>(null);
  const [selection, setSelection] = useState<{ start: number; end: number } | undefined>();
  const inputRefs = useRef(new Map<string, TextInputType>());
  const rowRefs = useRef(new Map<number, View>());
  const scrollRef = useRef<ScrollViewType>(null);
  const scrollViewportRef = useRef<View>(null);
  const scrollOffsetRef = useRef(0);
  const pendingScrollAgeRef = useRef<number | null>(null);
  const activeFieldRef = useRef<ActiveField | null>(null);
  useTabScrollToTop("mortality", scrollRef);
  const rowsRef = useRef(rows);
  const houseFlockIdRef = useRef(houseFlockId);
  const farmIdRef = useRef(farmId);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveGenRef = useRef(0);
  const jumpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  rowsRef.current = rows;
  houseFlockIdRef.current = houseFlockId;
  farmIdRef.current = farmId;

  /** Persist using refs so we can flush before houseId changes (avoid writing the wrong house). */
  function persistRowsForCurrentHouse() {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const id = houseFlockIdRef.current;
    if (!id) return;
    const snapshot = rowsRef.current;
    if (!snapshot.length) return;
    try {
      saveHouseMortalitySeries({
        houseFlockId: id,
        entries: snapshot
          .filter((r) => r.hasEntry)
          .map((r) => ({
            mortalityDate: r.mortalityDate,
            dailyMortalityCount: Number(r.dailyMortalityCount || 0),
            cullCount: Number(r.cullCount || 0),
            birdAgeInDays: r.age,
          })),
        clearDates: mortalityDatesToClear(
          snapshot.filter((r) => !r.hasEntry).map((r) => r.mortalityDate),
          getHouseMortalitySeries(id).records.map((row) => row.mortality_date),
        ),
      });
    } catch {
      // Best-effort when switching context / unmounting
    }
  }

  function applyPastedMortality(saves: ReturnType<typeof housesToSaveFromPaste>) {
    persistRowsForCurrentHouse();
    setApplyingPaste(true);
    setError(null);
    try {
      for (const save of saves) {
        saveHouseMortalitySeries({
          houseFlockId: save.house.houseFlockId,
          entries: save.entries,
        });
      }
      setPayload(getMortalityForm(todayKey(), undefined));
      if (houseFlockIdRef.current) loadGrid({ jump: false });
      setPasteOpen(false);
      setSaveStatus("saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save pasted mortality on this phone.");
    } finally {
      setApplyingPaste(false);
    }
  }

  // Hide bottom tabs while the custom keypad is open on this screen.
  // `display: "flex"` (not undefined) so a later merge cannot keep "none".
  useEffect(() => {
    const hide = Boolean(activeField) && navigation.isFocused();
    navigation.setOptions({
      tabBarStyle: hide ? { display: "none" } : { display: "flex" },
    });
  }, [activeField, navigation]);

  function clearJumpTimer() {
    if (jumpTimerRef.current) {
      clearTimeout(jumpTimerRef.current);
      jumpTimerRef.current = null;
    }
  }

  function resetKeypad() {
    pendingScrollAgeRef.current = null;
    activeFieldRef.current = null;
    setActiveField(null);
    setSelection(undefined);
    for (const input of inputRefs.current.values()) {
      input.blur();
    }
  }

  function lastAgeInWeek(age: number) {
    const week = flockWeekFromAge(age);
    let last = age;
    for (const r of rowsRef.current) {
      if (flockWeekFromAge(r.age) === week) last = r.age;
    }
    return last;
  }

  function scrollWeekForAge(age: number) {
    const focused = rowRefs.current.get(age);
    const last = rowRefs.current.get(lastAgeInWeek(age)) ?? focused;
    const viewport = scrollViewportRef.current;
    const scroll = scrollRef.current;
    if (!focused || !last || !viewport || !scroll) return false;
    focused.measureInWindow((_fx: number, fy: number, _fw: number, fh: number) => {
      last.measureInWindow((_lx: number, ly: number, _lw: number, lh: number) => {
        viewport.measureInWindow((_vx: number, vy: number, _vw: number, vh: number) => {
          const delta = weekJumpScrollDelta({
            visibleTop: vy + WEEK_SCROLL_PAD,
            visibleBottom: vy + vh - WEEK_SCROLL_PAD,
            focusedTop: fy,
            focusedBottom: fy + fh,
            lastBottom: ly + lh,
          });
          if (Math.abs(delta) < 2) return;
          scroll.scrollTo({
            y: Math.max(0, scrollOffsetRef.current + delta),
            animated: true,
          });
        });
      });
    });
    return true;
  }

  function queueWeekScroll(age: number) {
    pendingScrollAgeRef.current = age;
    const attempt = (triesLeft: number) => {
      const lastAge = lastAgeInWeek(age);
      if (
        rowRefs.current.get(age) &&
        rowRefs.current.get(lastAge) &&
        scrollViewportRef.current &&
        scrollRef.current
      ) {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => scrollWeekForAge(age));
        });
        return;
      }
      if (triesLeft > 0) {
        setTimeout(() => attempt(triesLeft - 1), 50);
      }
    };
    attempt(10);
  }

  function jumpToFirstUnfilled(nextRows: DayRow[]) {
    clearJumpTimer();
    const today = todayKey();
    const jumpTo = firstUnfilledAfterLastFilled(nextRows, today);
    const todayAge = nextRows.find((r) => r.mortalityDate === today)?.age;
    const fallbackWeek =
      todayAge != null
        ? flockWeekFromAge(todayAge)
        : nextRows[0]
          ? flockWeekFromAge(nextRows[0].age)
          : 1;
    const openWeek = jumpTo ? flockWeekFromAge(jumpTo.age) : fallbackWeek;
    // Exclusive accordion: only the jump-target week is open
    setExpandedWeeks(new Set([openWeek]));
    if (!jumpTo) {
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      return;
    }
    const age = jumpTo.age;
    const attempt = (triesLeft: number) => {
      jumpTimerRef.current = setTimeout(() => {
        const input = inputRefs.current.get(fieldKey("mort", age));
        if (input) {
          const field = { kind: "mort" as const, age };
          activeFieldRef.current = field;
          setActiveField(field);
          setSelection({ start: 0, end: 0 }); // empty target — caret at end of blank
          input.focus();
          queueWeekScroll(age);
          return;
        }
        if (triesLeft > 0) attempt(triesLeft - 1);
      }, triesLeft >= 6 ? 50 : 100);
    };
    // Extra retries: re-entering the same house remounts week rows after focus.
    attempt(8);
  }

  const selectedFarm = useMemo(
    () => payload?.farms.find((f) => f.id === farmId) ?? payload?.farms[0] ?? null,
    [payload, farmId],
  );

  /** Opened from a farm, so the page is that farm's only: back arrow, no farm picker. */
  const farmLocked = Boolean(farmIdParam && payload?.farms.some((f) => f.id === farmIdParam));

  const houses = selectedFarm?.activeFlock?.houses ?? [];
  const selectedHouse = houses.find((h) => h.houseFlockId === houseFlockId) ?? null;
  const flockAgeDays = selectedHouse?.placementDate
    ? birdAgeFromPlacement(selectedHouse.placementDate, todayKey())
    : selectedFarm?.activeFlock
      ? birdAgeFromPlacement(selectedFarm.activeFlock.placementDate, todayKey())
      : null;

  const jumpOnLoadRef = useRef(true);

  const loadFarms = useCallback(() => {
    // Flush edits for the house currently on screen before farm/house selection changes.
    persistRowsForCurrentHouse();
    setLoading(true);
    setError(null);
    try {
      const data = getMortalityForm(todayKey(), undefined);
      setPayload(data);
      const ctx = getFarmNavContext();
      // Prefer route params, then last-viewed farm from farm detail / house tile.
      const preferred = farmIdParam || ctx.farmId || farmIdRef.current;
      const farm = data.farms.find((f) => f.id === preferred) ?? data.farms[0] ?? null;
      const nextId = farm?.id ?? "";
      const houses = farm?.activeFlock?.houses ?? [];
      const isValid = (id: string) => houses.some((h) => h.houseFlockId === id);

      setFarmId(nextId);

      let nextHouse = "";
      if (houseFlockIdParam && isValid(houseFlockIdParam)) {
        jumpOnLoadRef.current = true;
        nextHouse = houseFlockIdParam;
      } else if (farmIdParam && !houseFlockIdParam) {
        // Farm-level entry: pick a house explicitly
        jumpOnLoadRef.current = false;
        nextHouse = "";
      } else if (
        ctx.houseFlockId &&
        ctx.farmId === nextId &&
        isValid(ctx.houseFlockId)
      ) {
        jumpOnLoadRef.current = true;
        nextHouse = ctx.houseFlockId;
      } else {
        // Do not auto-select a house
        jumpOnLoadRef.current = false;
        nextHouse = isValid(houseFlockIdRef.current) ? houseFlockIdRef.current : "";
      }
      setHouseFlockId(nextHouse);
      // Sync immediately so Farms-tab return works before the useEffect runs.
      if (nextId) {
        setFarmNavContext({
          farmId: nextId,
          houseFlockId: nextHouse || null,
        });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, [farmIdParam, houseFlockIdParam]);

  const loadGrid = useCallback((opts?: { jump?: boolean; houseFlockId?: string }) => {
    const shouldJump = opts?.jump ?? jumpOnLoadRef.current;
    jumpOnLoadRef.current = true;
    const id = opts?.houseFlockId || houseFlockIdRef.current || houseFlockId;
    if (!id) {
      setRows([]);
      setExpandedWeeks(new Set());
      return;
    }
    try {
      const series = getHouseMortalitySeries(id);
      const catchEnd = series.projectedCatchDate ?? todayKey();
      const todayAge = birdAgeFromPlacement(series.placementDate, todayKey());
      const catchAge = birdAgeFromPlacement(series.placementDate, catchEnd);
      const byDate = new Map<string, (typeof series.records)[number]>();
      for (const record of series.records) {
        const dateKey = record.mortality_date.slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey) && !byDate.has(dateKey)) {
          byDate.set(dateKey, record);
        }
      }
      function rowForAge(age: number): DayRow {
        const mortalityDate = mortalityEntryDateKey(series.placementDate, age);
        const existing = byDate.get(mortalityDate);
        return {
          age,
          mortalityDate,
          // Keep boxes blank until entered; culls 0 is the DB default, not a typed value
          cullCount: existing ? displayCullCount(existing.cull_count) : "",
          dailyMortalityCount: existing ? displayMortalityCount(existing.daily_mortality_count) : "",
          hasEntry: Boolean(existing),
        };
      }
      const known = [...byDate.entries()].map(([dateKey, record]) => ({
        age: daysSincePlacement(series.placementDate, dateKey),
        hasEntry: true,
        dailyMortalityCount: displayMortalityCount(record.daily_mortality_count),
        cullCount: displayCullCount(record.cull_count),
      }));
      const minAge = Math.min(0, ...known.map((row) => row.age));
      const maxAge = mortalityGridMaxAge(todayAge, catchAge, known);
      const next: DayRow[] = [];
      for (let age = minAge; age <= maxAge; age++) next.push(rowForAge(age));
      setRows(next);
      if (shouldJump) jumpToFirstUnfilled(next);
      else {
        clearJumpTimer();
        resetKeypad();
        const today = todayKey();
        const todayAge = next.find((r) => r.mortalityDate === today)?.age;
        const week =
          todayAge != null
            ? flockWeekFromAge(todayAge)
            : next[0]
              ? flockWeekFromAge(next[0].age)
              : 1;
        setExpandedWeeks(new Set([week]));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load grid");
    }
  }, [houseFlockId]);

  const loadGridRef = useRef(loadGrid);
  loadGridRef.current = loadGrid;

  useEffect(() => {
    loadFarms();
  }, [loadFarms]);

  // Landing from farm detail / tab focus: always jump to the entry box when a
  // house is selected — including re-entering the same house (houseFlockId
  // unchanged, so the loadGrid effect alone would not re-run).
  // Important: do NOT depend on loadGrid — its identity changes when the user
  // taps a house chip, which would re-run loadFarms() and clear the selection
  // when sticky farmId params are present without houseFlockId.
  useFocusEffect(
    useCallback(() => {
      resetKeypad();
      loadFarms();
      if (pasteParam === "1") setPasteOpen(true);
      const houseId = houseFlockIdParam || houseFlockIdRef.current;
      let jumpTimer: ReturnType<typeof setTimeout> | undefined;
      if (houseId) {
        jumpOnLoadRef.current = true;
        jumpTimer = setTimeout(() => {
          loadGridRef.current({ jump: true, houseFlockId: houseId });
        }, 60);
      }
      return () => {
        if (jumpTimer) clearTimeout(jumpTimer);
        clearJumpTimer();
        persistRowsForCurrentHouse();
        pendingScrollAgeRef.current = null;
        activeFieldRef.current = null;
        setActiveField(null);
        setSelection(undefined);
        navigation.setOptions({ tabBarStyle: { display: "flex" } });
      };
    }, [farmIdParam, houseFlockIdParam, jumpParam, pasteParam, loadFarms, navigation]),
  );

  useEffect(() => {
    loadGrid();
    setSaveStatus("idle");
    saveGenRef.current += 1;
    return () => clearJumpTimer();
  }, [loadGrid]);

  // Keep Farms-tab return target in sync with the selection on this screen.
  useEffect(() => {
    if (!farmId) return;
    setFarmNavContext({
      farmId,
      houseFlockId: houseFlockId || null,
    });
  }, [farmId, houseFlockId]);

  useEffect(() => {
    return () => {
      persistRowsForCurrentHouse();
    };
  }, []);

  const weekGroups = useMemo(() => {
    const map = new Map<number, DayRow[]>();
    for (const row of rows) {
      const week = flockWeekFromAge(row.age);
      const list = map.get(week) ?? [];
      list.push(row);
      map.set(week, list);
    }
    return Array.from(map.entries())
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
          loss: mortality,
          ageStart: weekRows[0]?.age ?? 0,
          ageEnd: weekRows[weekRows.length - 1]?.age ?? 0,
        };
      });
  }, [rows]);

  function getFieldValue(kind: FieldKind, age: number) {
    const row = rowsRef.current.find((r) => r.age === age);
    if (!row) return "";
    return kind === "culls" ? row.cullCount : row.dailyMortalityCount;
  }

  function flushSave(houseFlockIdOverride?: string) {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const id = houseFlockIdOverride || houseFlockIdRef.current;
    if (!id) return false;
    const gen = ++saveGenRef.current;
    const snapshot = rowsRef.current;
    setSaveStatus("saving");
    setError(null);
    try {
      // Persist entered days (0 is valid); remove days the tech cleared
      saveHouseMortalitySeries({
        houseFlockId: id,
        entries: snapshot
          .filter((r) => r.hasEntry)
          .map((r) => ({
            mortalityDate: r.mortalityDate,
            dailyMortalityCount: Number(r.dailyMortalityCount || 0),
            cullCount: Number(r.cullCount || 0),
            birdAgeInDays: r.age,
          })),
        clearDates: mortalityDatesToClear(
          snapshot.filter((r) => !r.hasEntry).map((r) => r.mortalityDate),
          getHouseMortalitySeries(id).records.map((row) => row.mortality_date),
        ),
      });
      if (gen === saveGenRef.current) setSaveStatus("saved");
      return true;
    } catch (e) {
      if (gen === saveGenRef.current) {
        setSaveStatus("idle");
        setError(e instanceof Error ? e.message : "Save failed");
      }
      return false;
    }
  }

  function scheduleSave() {
    setSaveStatus("idle");
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      flushSave();
    }, SAVE_DEBOUNCE_MS);
  }

  function setFieldValue(kind: FieldKind, age: number, value: string) {
    // Integers only — strip everything that isn't 0-9
    const digits = value.replace(/[^0-9]/g, "");
    setRows((prev) => {
      const next = prev.map((r) => {
        if (r.age !== age) return r;
        const cullCount = kind === "culls" ? digits : r.cullCount;
        const dailyMortalityCount = kind === "mort" ? digits : r.dailyMortalityCount;
        const hasMort = dailyMortalityCount !== "";
        const hasCull = cullCount !== "";
        return {
          ...r,
          cullCount,
          dailyMortalityCount,
          hasEntry: hasMort || hasCull,
        };
      });
      try {
        const series = getHouseMortalitySeries(houseFlockIdRef.current || houseFlockId);
        const catchEnd = series.projectedCatchDate ?? todayKey();
        const todayAge = birdAgeFromPlacement(series.placementDate, todayKey());
        const catchAge = birdAgeFromPlacement(series.placementDate, catchEnd);
        const maxAge = mortalityGridMaxAge(todayAge, catchAge, next);
        const have = new Set(next.map((row) => row.age));
        for (let extraAge = 0; extraAge <= maxAge; extraAge++) {
          if (have.has(extraAge)) continue;
          next.push({
            age: extraAge,
            mortalityDate: mortalityEntryDateKey(series.placementDate, extraAge),
            cullCount: "",
            dailyMortalityCount: "",
            hasEntry: false,
          });
        }
        next.sort((a, b) => a.age - b.age);
      } catch {
        // Keep the edited row even if the house series is not on the phone.
      }
      rowsRef.current = next;
      return next;
    });
    scheduleSave();
  }

  function focusField(kind: FieldKind, age: number) {
    const week = flockWeekFromAge(age);
    // Exclusive accordion when moving to a field (Enter / jump)
    setExpandedWeeks(new Set([week]));
    pendingScrollAgeRef.current = age;
    const field = { kind, age };
    activeFieldRef.current = field;
    setActiveField(field);
    const value = getFieldValue(kind, age);
    const len = value.length;
    setSelection({ start: len, end: len });
    const key = fieldKey(kind, age);
    const attempt = (triesLeft: number) => {
      requestAnimationFrame(() => {
        const input = inputRefs.current.get(key);
        if (input) {
          input.focus();
          queueWeekScroll(age);
          return;
        }
        if (triesLeft > 0) {
          setTimeout(() => attempt(triesLeft - 1), 50);
        }
      });
    };
    attempt(10);
  }

  function onFieldFocus(kind: FieldKind, age: number, value: string) {
    const field = { kind, age };
    activeFieldRef.current = field;
    setActiveField(field);
    queueWeekScroll(age);
    const len = value.length;
    setSelection({ start: len, end: len });
  }

  function onDigit(d: string) {
    const field = activeFieldRef.current ?? activeField;
    if (!field) return;
    if (!/^[0-9]$/.test(d)) return;
    const current = getFieldValue(field.kind, field.age);
    const start = selection?.start ?? current.length;
    const end = selection?.end ?? current.length;
    const next = `${current.slice(0, start)}${d}${current.slice(end)}`.replace(/[^0-9]/g, "");
    setFieldValue(field.kind, field.age, next);
    const caret = Math.min(start + 1, next.length);
    setSelection({ start: caret, end: caret });
  }

  function onBackspace() {
    const field = activeFieldRef.current ?? activeField;
    if (!field) return;
    const current = getFieldValue(field.kind, field.age);
    const start = selection?.start ?? current.length;
    const end = selection?.end ?? current.length;
    if (current === "") {
      const prevAge = field.age - 1;
      if (rowsRef.current.some((r) => r.age === prevAge)) {
        focusField(field.kind, prevAge);
      }
      return;
    }
    let next: string;
    let caret: number;
    if (start !== end) {
      next = `${current.slice(0, start)}${current.slice(end)}`;
      caret = start;
    } else if (start > 0) {
      next = `${current.slice(0, start - 1)}${current.slice(start)}`;
      caret = start - 1;
    } else {
      const prevAge = field.age - 1;
      if (rowsRef.current.some((r) => r.age === prevAge)) {
        focusField(field.kind, prevAge);
        return;
      }
      // Age 0 (or no previous row): delete from the end instead of no-op.
      next = current.slice(0, -1);
      caret = next.length;
    }
    setFieldValue(field.kind, field.age, next);
    setSelection({ start: caret, end: caret });
  }

  function onEnter() {
    if (!activeField) return;
    flushSave();
    const { kind, age } = activeField;
    const next = nextRowInColumn(rowsRef.current, age);
    if (next) {
      focusField(kind, next.age);
    } else {
      pendingScrollAgeRef.current = null;
      activeFieldRef.current = null;
      setActiveField(null);
      inputRefs.current.get(fieldKey(kind, age))?.blur();
    }
  }

  function backToFarm() {
    if (!selectedFarm) return;
    // Must land in SQLite before leaving — don't navigate on failure
    if (selectedHouse && !flushSave(selectedHouse.houseFlockId)) return;
    resetKeypad();
    navigation.setOptions({ tabBarStyle: { display: "flex" } });
    router.navigate({
      pathname: "/(tabs)/farms/[id]",
      params: { id: selectedFarm.id },
    });
  }

  const pasteButton = selectedFarm?.activeFlock ? (
    <Pressable
      onPress={() => {
        persistRowsForCurrentHouse();
        resetKeypad();
        setPasteOpen((open) => !open);
      }}
      style={{
        backgroundColor: "#1c1917",
        borderRadius: 10,
        paddingHorizontal: 12,
        paddingVertical: 10,
      }}
    >
      <Text style={{ color: "#fff", fontWeight: "800" }}>
        {pasteOpen ? "Close paste" : "Paste mortality"}
      </Text>
    </Pressable>
  ) : null;

  if (loading && !payload) {
    return (
      <View style={[styles.screen, { alignItems: "center", justifyContent: "center" }]}>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <View style={{ flex: 1 }}>
        <View ref={scrollViewportRef} style={{ flex: 1 }} collapsable={false}>
        <ScrollView
          ref={scrollRef}
          style={styles.screen}
          contentContainerStyle={[
            styles.content,
            { paddingBottom: activeField ? CUSTOM_KEYPAD_HEIGHT : 40 },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          onScrollBeginDrag={resetKeypad}
          onScroll={(e) => {
            scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={16}
        >
          <Pressable onPress={resetKeypad}>
          {farmLocked && selectedFarm ? (
            <>
              <BackHeader
                backLabel="Farm"
                title="Mortality Entry"
                accessibilityLabel="Back to farm"
                onBack={backToFarm}
              />
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  marginBottom: 12,
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{ flex: 1, minWidth: 0, fontSize: 18, fontWeight: "700", color: colors.text }}
                >
                  {selectedFarm.farmName}
                </Text>
                {pasteButton}
              </View>
            </>
          ) : (
            <PageHeader title="Mortality Entry" actions={pasteButton} />
          )}

          {farmLocked ? null : (
            <ChipScroller>
              {payload?.farms.map((f) => (
                <Chip
                  key={f.id}
                  label={f.farmName}
                  active={farmId === f.id}
                  onPress={() => {
                    persistRowsForCurrentHouse();
                    clearJumpTimer();
                    jumpOnLoadRef.current = false;
                    setFarmId(f.id);
                    setHouseFlockId("");
                    setPasteOpen(false);
                    setFarmNavContext({ farmId: f.id, houseFlockId: null });
                    setRows([]);
                    setExpandedWeeks(new Set());
                    setSaveStatus("idle");
                    resetKeypad();
                  }}
                />
              ))}
            </ChipScroller>
          )}

          {pasteOpen && selectedFarm?.activeFlock ? (
            <MortalityPastePanel
              farm={{
                id: selectedFarm.id,
                farmName: selectedFarm.farmName,
                catchDateKey: selectedFarm.activeFlock.houses[0]
                  ? getHouseMortalitySeries(selectedFarm.activeFlock.houses[0].houseFlockId)
                      .projectedCatchDate
                  : selectedFarm.activeFlock.placementDate,
                houses: selectedFarm.activeFlock.houses.map((h) => {
                  const series = getHouseMortalitySeries(h.houseFlockId);
                  return {
                    houseFlockId: h.houseFlockId,
                    houseNumber: h.houseNumber,
                    placementDate: series.placementDate,
                    placedBirdCount: series.placedBirdCount,
                    existingEntries: series.records.map((record) => ({
                      mortalityDate: record.mortality_date,
                      dailyMortalityCount: record.daily_mortality_count,
                      cullCount: record.cull_count,
                    })),
                  };
                }),
              }}
              farms={(payload?.farms ?? []).map((f) => ({
                id: f.id,
                farmName: f.farmName,
                growerName: f.growerName,
                farmNumber: f.farmNumber,
              }))}
              asOfDateKey={todayKey()}
              applying={applyingPaste}
              onCancel={() => setPasteOpen(false)}
              onSwitchFarm={(nextFarmId) => {
                persistRowsForCurrentHouse();
                setFarmId(nextFarmId);
                setHouseFlockId("");
                setRows([]);
                setPasteOpen(true);
              }}
              onApply={(saves) => applyPastedMortality(saves)}
            />
          ) : null}

          {selectedFarm?.activeFlock ? (
            <ChipScroller>
              {houses.map((h) => (
                <Chip
                  key={h.houseFlockId}
                  label={`House ${h.houseNumber}`}
                  active={houseFlockId === h.houseFlockId}
                  onPress={() => {
                    persistRowsForCurrentHouse();
                    jumpOnLoadRef.current = true;
                    setExpandedWeeks(new Set());
                    resetKeypad();
                    setSaveStatus("idle");
                    if (farmId) {
                      setFarmNavContext({
                        farmId,
                        houseFlockId: h.houseFlockId,
                      });
                    }
                    if (h.houseFlockId === houseFlockId) {
                      loadGrid({ jump: true });
                      return;
                    }
                    setHouseFlockId(h.houseFlockId);
                  }}
                />
              ))}
            </ChipScroller>
          ) : null}

          {selectedHouse && selectedFarm?.activeFlock ? (
            <Text style={{ color: colors.muted, marginBottom: 10, fontSize: 14 }}>
              House <Text style={{ fontWeight: "700", color: colors.text }}>{selectedHouse.houseNumber}</Text>
              {" · Placed "}
              {formatNumber(selectedHouse.placedBirdCount)}
              {" · "}
              <Text style={{ fontWeight: "700", color: colors.text }}>
                {formatDayLabel(
                  selectedHouse.placementDate ?? selectedFarm.activeFlock.placementDate,
                )}
              </Text>
              {" · "}
              <Text style={{ fontWeight: "700", color: colors.text }}>
                {flockAgeDays != null ? `${flockAgeDays}d` : "—"}
              </Text>
              {saveStatus === "saving" ? (
                <Text style={{ color: colors.muted }}>{"  "}Saving…</Text>
              ) : saveStatus === "saved" ? (
                <Text style={{ fontWeight: "700", color: colors.accentDark }}>{"  "}Saved</Text>
              ) : null}
            </Text>
          ) : null}

          {error ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{error}</Text> : null}

          {!selectedFarm?.activeFlock ? (
            <Card>
              <Text>Add an active farm with a flock to enter mortality.</Text>
            </Card>
          ) : !houseFlockId ? (
            <Card>
              <Text style={styles.muted}>Select a house to enter mortality.</Text>
            </Card>
          ) : (
            <>
              <View style={{ gap: 4 }}>
              {weekGroups.map((group) => {
                const open = expandedWeeks.has(group.week);
                return (
                  <Card key={group.week} style={{ padding: 0, overflow: "hidden", marginBottom: 0 }}>
                    <Pressable
                      onPress={() =>
                        setExpandedWeeks((prev) => {
                          const next = new Set(prev);
                          if (next.has(group.week)) next.delete(group.week);
                          else next.add(group.week);
                          return next;
                        })
                      }
                      style={{ paddingHorizontal: 12, paddingVertical: 10 }}
                    >
                      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                        <Text style={{ fontWeight: "800" }}>
                          {open ? "▾" : "▸"} Week {group.week}
                        </Text>
                        <Text style={styles.muted}>
                          Ages {group.ageStart}–{group.ageEnd}
                        </Text>
                      </View>
                      <Text style={[styles.muted, { marginTop: 4 }]}>
                        Culls {group.culls} · Loss {group.loss}
                      </Text>
                    </Pressable>

                    {open ? (
                      <View>
                        <View
                          style={{
                            flexDirection: "row",
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            backgroundColor: "#f5f5f4",
                            borderTopWidth: 1,
                            borderTopColor: colors.border,
                            alignItems: "center",
                          }}
                        >
                          <Text style={[headerCell, { flex: 1.1 }]}>Age / Date</Text>
                          <Text style={[headerCell, { width: 64, textAlign: "center" }]}>Culls</Text>
                          <Text style={[headerCell, { width: 64, textAlign: "center" }]}>Mort</Text>
                          <Text style={[headerCell, { width: 68, textAlign: "right" }]}>Loss</Text>
                        </View>
                        {group.rows.map((row) => {
                          const loss = Number(row.dailyMortalityCount || 0);
                          const cullActive =
                            activeField?.kind === "culls" && activeField.age === row.age;
                          const mortActive =
                            activeField?.kind === "mort" && activeField.age === row.age;
                          const showNeedsEntry = needsEntry(row, todayKey());
                          return (
                            <View
                              key={row.mortalityDate}
                              ref={(r) => {
                                if (r) rowRefs.current.set(row.age, r);
                                else rowRefs.current.delete(row.age);
                              }}
                              collapsable={false}
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                paddingHorizontal: 10,
                                paddingVertical: 6,
                                borderTopWidth: 1,
                                borderTopColor: "#f5f5f4",
                              }}
                            >
                              <View style={{ flex: 1.1 }}>
                                <Text style={{ fontWeight: "700", fontSize: 14 }}>
                                  {row.age === 0 ? "Day 0" : `Age ${row.age}`}
                                </Text>
                                <Text style={{ color: colors.muted, fontSize: 12 }}>
                                  {formatDayLabel(row.mortalityDate)}
                                  {row.age === 0 ? " · placement" : ""}
                                </Text>
                              </View>
                              <TextInput
                                ref={(r) => {
                                  if (r) inputRefs.current.set(fieldKey("culls", row.age), r);
                                  else inputRefs.current.delete(fieldKey("culls", row.age));
                                }}
                                style={[gridInput, cullActive ? gridInputActive : null]}
                                showSoftInputOnFocus={false}
                                caretHidden={false}
                                keyboardType="number-pad"
                                value={row.cullCount}
                                placeholder=""
                                selection={cullActive ? selection : undefined}
                                onSelectionChange={(e) => {
                                  if (cullActive) setSelection(e.nativeEvent.selection);
                                }}
                                onFocus={() => onFieldFocus("culls", row.age, row.cullCount)}
                                onChangeText={(v) => setFieldValue("culls", row.age, v)}
                              />
                              <TextInput
                                ref={(r) => {
                                  if (r) inputRefs.current.set(fieldKey("mort", row.age), r);
                                  else inputRefs.current.delete(fieldKey("mort", row.age));
                                }}
                                style={[gridInput, mortActive ? gridInputActive : null]}
                                showSoftInputOnFocus={false}
                                caretHidden={false}
                                keyboardType="number-pad"
                                value={row.dailyMortalityCount}
                                placeholder=""
                                selection={mortActive ? selection : undefined}
                                onSelectionChange={(e) => {
                                  if (mortActive) setSelection(e.nativeEvent.selection);
                                }}
                                onFocus={() =>
                                  onFieldFocus("mort", row.age, row.dailyMortalityCount)
                                }
                                onChangeText={(v) => setFieldValue("mort", row.age, v)}
                              />
                              <View
                                style={{
                                  width: 68,
                                  alignItems: "flex-end",
                                  justifyContent: "center",
                                  paddingRight: 2,
                                }}
                              >
                                {showNeedsEntry ? (
                                  <NeedsEntryIcon />
                                ) : mortalityEntered(row) ? (
                                  <Text
                                    style={{
                                      fontWeight: "700",
                                      fontSize: 14,
                                      paddingRight: 4,
                                      color: colors.text,
                                    }}
                                  >
                                    {loss}
                                  </Text>
                                ) : null}
                              </View>
                            </View>
                          );
                        })}
                      </View>
                    ) : null}
                  </Card>
                );
              })}
              </View>
            </>
          )}
          </Pressable>
        </ScrollView>
        </View>

        {activeField ? (
          <View
            pointerEvents="box-none"
            style={{ position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 50 }}
          >
          <MortalityKeypad
            onDigit={onDigit}
            onBackspace={onBackspace}
            onEnter={onEnter}
            onLayout={() => {
              const age = pendingScrollAgeRef.current ?? activeFieldRef.current?.age;
              if (age != null) queueWeekScroll(age);
            }}
            backToHouseLabel={
              selectedHouse ? `Back to House ${selectedHouse.houseNumber}` : undefined
            }
            onBackToHouse={
              farmId && selectedHouse
                ? () => {
                    // Must land in SQLite before leaving — don't navigate on failure
                    const saved = flushSave(selectedHouse.houseFlockId);
                    if (!saved) return;
                    resetKeypad();
                    // Farms is about to be focused. Show the tab bar before the
                    // route swap so it is not left hidden with the keypad.
                    navigation.setOptions({ tabBarStyle: { display: "flex" } });
                    setFarmNavContext({
                      farmId,
                      houseFlockId: selectedHouse.houseFlockId,
                    });
                    router.navigate({
                      pathname: "/(tabs)/farms/[id]",
                      params: {
                        id: farmId,
                        focusHouseFlockId: selectedHouse.houseFlockId,
                      },
                    });
                  }
                : undefined
            }
          />
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const headerCell = {
  fontSize: 11,
  fontWeight: "800" as const,
  color: colors.muted,
  textTransform: "uppercase" as const,
};

const gridInput = {
  width: 64,
  minHeight: 40,
  marginHorizontal: 4,
  borderWidth: 1,
  borderColor: "#d6d3d1",
  borderRadius: 8,
  paddingHorizontal: 8,
  textAlign: "center" as const,
  fontSize: 16,
  backgroundColor: "#fff",
  color: colors.text,
};

const gridInputActive = {
  borderColor: colors.accentDark,
  borderWidth: 2,
};

const keypadKey = {
  flex: 1,
  minHeight: 48,
  borderRadius: 10,
  backgroundColor: "#fff",
  alignItems: "center" as const,
  justifyContent: "center" as const,
};

const keypadActionKey = {
  backgroundColor: "#d6d3d1",
};

const keypadEnterKey = {
  backgroundColor: colors.accentDark,
};

const keypadKeyText = {
  fontSize: 22,
  fontWeight: "700" as const,
  color: colors.text,
};
