"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FixedPhoneKeypad, NumberKeypad, appendKeypadDigit, backspaceKeypadValue } from "@/components/NumberKeypad";
import { useKeypadNav } from "@/components/KeypadNavContext";
import { catchWeightBandFromLbs } from "@/lib/weight/projections";
import { useOffline } from "@/components/OfflineProvider";
import type { WeightFarmPayload } from "@/components/ToolsWeightProjections";
import { Button } from "@/components/ui";
import { chcFromRemaining } from "@/lib/weight/farmHeadCount";
import {
  clearFeedProjectionDraft,
  readFeedProjectionDraft,
  writeFeedProjectionDraft,
} from "@/lib/weight/feedProjectionDraft";
import {
  formatManualWeightCopy,
  manualFeedConsumedPerBird,
  manualProjectedWeightLbs,
  manualWeightToGainLbs,
  parseManualNumber,
  resolveDefaultConsumptionRate,
  resolveDefaultEfc,
} from "@/lib/weight/manualProjection";
import { formatTypedGroupedDigits } from "@/lib/grouped-number";
import { cn } from "@/lib/utils";

type FieldKey = "tf" | "inv" | "chc" | "cr" | "dtk" | "efc";

const FIELDS: Array<{
  key: FieldKey;
  label: string;
  unit: string;
  decimal: boolean;
  tripleZero: boolean;
}> = [
  { key: "tf", label: "Total Feed Delivered", unit: "lb", decimal: false, tripleZero: true },
  { key: "inv", label: "Inventory", unit: "lb", decimal: false, tripleZero: true },
  { key: "chc", label: "Current Head Count", unit: "", decimal: false, tripleZero: true },
  { key: "cr", label: "Consumption Rate", unit: "lb/bird/day", decimal: true, tripleZero: false },
  { key: "dtk", label: "Days to Kill", unit: "days", decimal: true, tripleZero: false },
  { key: "efc", label: "Expected Feed Conversion", unit: "", decimal: true, tripleZero: false },
];

function formatField(key: FieldKey, raw: string) {
  if (raw.trim() === "") return "—";
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  if (key === "cr" || key === "efc") return n.toFixed(3);
  if (key === "tf" || key === "inv" || key === "chc") return formatTypedGroupedDigits(raw);
  if (key === "dtk") {
    return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
  return n.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

function editingField(key: FieldKey, raw: string) {
  if (raw === "") return " ";
  if (key === "tf" || key === "inv" || key === "chc") return formatTypedGroupedDigits(raw);
  return raw;
}

export function WeightProjectionManualTile({
  farms = [],
  onCopyTextChange,
  onSaveProjection,
}: {
  farms?: Array<Pick<WeightFarmPayload, "id" | "farmName" | "currentHeadCount">>;
  onCopyTextChange?: (text: string) => void;
  /** Farm page only. Saves today’s catch-day weight. */
  onSaveProjection?: (weightLbs: number) => void;
} = {}) {
  const { setKeypadOpen } = useKeypadNav();
  const { snapshot } = useOffline();
  const defaultCr = resolveDefaultConsumptionRate(snapshot?.settings?.defaultConsumptionRate);
  const defaultEfc = resolveDefaultEfc(snapshot?.settings?.defaultEfc);
  const [tf, setTf] = useState("");
  const [inv, setInv] = useState("");
  const [chc, setChc] = useState("");
  const [cr, setCr] = useState(() => String(defaultCr));
  const [dtk, setDtk] = useState("");
  const [efc, setEfc] = useState(() => String(defaultEfc));
  const [active, setActive] = useState<FieldKey | null>(null);
  const [replaceOnType, setReplaceOnType] = useState(false);
  const [farmId, setFarmId] = useState("");
  const [draftReady, setDraftReady] = useState(false);
  const seededDefaults = useRef(false);
  const loadedFarmId = useRef("");
  const draftDirty = useRef(false);

  const values: Record<FieldKey, string> = { tf, inv, chc, cr, dtk, efc };
  const setters: Record<FieldKey, (next: string) => void> = {
    tf: setTf,
    inv: setInv,
    chc: setChc,
    cr: setCr,
    dtk: setDtk,
    efc: setEfc,
  };

  useEffect(() => {
    setKeypadOpen(active != null);
  }, [active, setKeypadOpen]);

  useEffect(() => {
    return () => setKeypadOpen(false, { guard: false });
  }, [setKeypadOpen]);

  useEffect(() => {
    if (farmId || farms.length !== 1) return;
    const only = farms[0];
    if (!only) return;
    setFarmId(only.id);
  }, [farmId, farms]);

  useEffect(() => {
    if (!farmId || loadedFarmId.current === farmId) return;
    const farm = farms.find((row) => row.id === farmId);
    const draft = readFeedProjectionDraft(farmId);
    if (draft) {
      setTf(draft.tf);
      setInv(draft.inv);
      setChc(draft.chc);
      setCr(draft.cr);
      setDtk(draft.dtk);
      setEfc(draft.efc);
      seededDefaults.current = true;
    } else {
      setTf("");
      setInv("");
      setDtk("");
      setChc(chcFromRemaining(farm?.currentHeadCount));
      setCr(String(defaultCr));
      setEfc(String(defaultEfc));
      seededDefaults.current = Boolean(snapshot);
    }
    loadedFarmId.current = farmId;
    draftDirty.current = false;
    setDraftReady(true);
    // Farm list identity changes on parent renders. Load once per farm.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farmId]);

  useEffect(() => {
    if (seededDefaults.current) return;
    if (!snapshot) return;
    if (farmId && readFeedProjectionDraft(farmId)) {
      seededDefaults.current = true;
      return;
    }
    setCr(String(defaultCr));
    setEfc(String(defaultEfc));
    seededDefaults.current = true;
  }, [snapshot, defaultCr, defaultEfc, farmId]);

  useEffect(() => {
    if (!draftReady || !draftDirty.current || !farmId || loadedFarmId.current !== farmId) return;
    writeFeedProjectionDraft(farmId, { tf, inv, chc, cr, dtk, efc });
  }, [draftReady, farmId, tf, inv, chc, cr, dtk, efc]);

  const projected = useMemo(() => {
    const totalFeedLbs = parseManualNumber(tf);
    const inventoryLbs = parseManualNumber(inv);
    const currentHeadCount = parseManualNumber(chc);
    const consumptionRateLbsPerBirdDay = parseManualNumber(cr);
    const daysToKill = parseManualNumber(dtk);
    const expectedFeedConversion = parseManualNumber(efc);
    if (
      totalFeedLbs == null ||
      inventoryLbs == null ||
      currentHeadCount == null ||
      consumptionRateLbsPerBirdDay == null ||
      daysToKill == null ||
      expectedFeedConversion == null
    ) {
      return null;
    }
    return manualProjectedWeightLbs({
      totalFeedLbs,
      inventoryLbs,
      currentHeadCount,
      consumptionRateLbsPerBirdDay,
      daysToKill,
      expectedFeedConversion,
    });
  }, [tf, inv, chc, cr, dtk, efc]);

  const band = projected != null ? catchWeightBandFromLbs(projected) : null;
  const catchWeightLbs = band?.find((p) => p.key === "catch")?.weightLbs ?? null;
  const fcpb = (() => {
    const totalFeedLbs = parseManualNumber(tf);
    const inventoryLbs = parseManualNumber(inv);
    const currentHeadCount = parseManualNumber(chc);
    if (totalFeedLbs == null || inventoryLbs == null || currentHeadCount == null) return null;
    return manualFeedConsumedPerBird({ totalFeedLbs, inventoryLbs, currentHeadCount });
  })();
  const weightToGainLbs = (() => {
    const consumptionRateLbsPerBirdDay = parseManualNumber(cr);
    const daysToKill = parseManualNumber(dtk);
    const expectedFeedConversion = parseManualNumber(efc);
    if (
      consumptionRateLbsPerBirdDay == null ||
      daysToKill == null ||
      expectedFeedConversion == null
    ) {
      return null;
    }
    return manualWeightToGainLbs({
      consumptionRateLbsPerBirdDay,
      daysToKill,
      expectedFeedConversion,
    });
  })();
  const copyText = formatManualWeightCopy({
    catchWeightLbs,
    tf,
    inv,
    chc,
    cr,
    dtk,
    efc,
  });
  const activeMeta = FIELDS.find((f) => f.key === active) ?? null;

  useEffect(() => {
    onCopyTextChange?.(copyText);
  }, [copyText, onCopyTextChange]);

  function onDigit(d: string) {
    if (!active) return;
    const current = values[active];
    const next = appendKeypadDigit(replaceOnType ? "" : current, d, activeMeta?.decimal ?? false);
    setReplaceOnType(false);
    draftDirty.current = true;
    setters[active](next);
  }

  function selectFarm(nextFarmId: string) {
    if (nextFarmId === farmId) return;
    setDraftReady(false);
    loadedFarmId.current = "";
    setFarmId(nextFarmId);
  }

  function clearFeedFields() {
    const farm = farms.find((row) => row.id === farmId) ?? farms[0];
    setActive(null);
    setTf("");
    setInv("");
    setDtk("");
    setChc(chcFromRemaining(farm?.currentHeadCount));
    setCr(String(defaultCr));
    setEfc(String(defaultEfc));
    draftDirty.current = false;
    if (farmId) clearFeedProjectionDraft(farmId);
  }

  function formatCalc(value: number | null) {
    return value == null ? "—" : value.toFixed(2);
  }

  return (
    <div className="space-y-3">
      {farms.length > 1 ? (
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" data-wp-feed-farms>
          {farms.map((farm) => {
            const selected = farm.id === farmId;
            return (
              <button
                key={farm.id}
                type="button"
                onClick={() => selectFarm(farm.id)}
                className={cn(
                  "shrink-0 rounded-[10px] px-3.5 py-2.5 text-[15px] font-bold",
                  selected ? "bg-emerald-800 text-white" : "bg-stone-200 text-stone-800",
                )}
              >
                {farm.farmName}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="divide-y divide-stone-100">
        {FIELDS.flatMap((field) => {
          const raw = values[field.key];
          const selected = active === field.key;
          const rows = [
            <button
              key={field.key}
              type="button"
              onClick={() => {
                setActive(field.key);
                setReplaceOnType(raw.trim() !== "");
              }}
              className="flex w-full items-baseline justify-between gap-3 py-2 text-left"
            >
              <span className="text-sm font-semibold text-stone-500">{field.label}</span>
              <span
                className={cn(
                  "font-semibold tabular-nums underline decoration-stone-300 underline-offset-2",
                  selected ? "text-emerald-800 decoration-emerald-700" : "text-stone-900",
                )}
              >
                {selected ? editingField(field.key, raw) : formatField(field.key, raw)}
                {!selected && raw.trim() !== "" && field.unit ? (
                  <span className="ml-1 text-sm font-medium text-stone-400 no-underline">
                    {field.unit}
                  </span>
                ) : null}
              </span>
            </button>,
          ];
          if (field.key === "dtk") {
            rows.push(
              <div key="weight-to-gain" className="flex w-full items-baseline justify-between gap-3 py-2">
                <span className="text-sm font-semibold text-stone-500">Weight to Gain</span>
                <span className="font-semibold tabular-nums text-stone-900">
                  {formatCalc(weightToGainLbs)}
                  {weightToGainLbs != null ? (
                    <span className="ml-1 text-sm font-medium text-stone-400">lb</span>
                  ) : null}
                </span>
              </div>,
            );
          }
          if (field.key === "efc") {
            rows.push(
              <div key="fcpb" className="flex w-full items-baseline justify-between gap-3 py-2">
                <span className="text-sm font-semibold text-stone-500">Feed Consumed Per Bird</span>
                <span className="font-semibold tabular-nums text-stone-900">
                  {formatCalc(fcpb)}
                  {fcpb != null ? (
                    <span className="ml-1 text-sm font-medium text-stone-400">lb</span>
                  ) : null}
                </span>
              </div>,
            );
          }
          return rows;
        })}
      </div>

      {band ? (
        <div className="grid grid-cols-3 gap-2 text-lg">
          {band.map((p) => (
            <div key={p.key} className="rounded-lg bg-stone-50 px-3 py-2">
              <p className="text-sm text-stone-500">{p.label}</p>
              <p className="font-bold text-stone-900">{p.weightLbs.toFixed(2)} lb</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-stone-500">Tap the numbers to calculate</p>
      )}

      {onSaveProjection ? (
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="secondary" onClick={clearFeedFields}>
            Clear
          </Button>
          <Button
            type="button"
            disabled={catchWeightLbs == null || catchWeightLbs <= 0}
            onClick={() => {
              if (catchWeightLbs == null || catchWeightLbs <= 0) return;
              onSaveProjection(catchWeightLbs);
            }}
          >
            Save
          </Button>
        </div>
      ) : null}

      {active && activeMeta ? (
        <FixedPhoneKeypad onDismiss={() => setActive(null)}>
          <NumberKeypad
            onDigit={onDigit}
            onBackspace={() => {
              draftDirty.current = true;
              setters[active](backspaceKeypadValue(values[active]));
              setReplaceOnType(false);
            }}
            onEnter={() => setActive(null)}
            allowDecimal={activeMeta.decimal}
            allowTripleZero={activeMeta.tripleZero}
          />
        </FixedPhoneKeypad>
      ) : null}
    </div>
  );
}
