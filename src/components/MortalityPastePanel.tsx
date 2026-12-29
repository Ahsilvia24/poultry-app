"use client";

import { useEffect, useMemo, useState } from "react";
import { Button, Card, Input, Select, Textarea } from "@/components/ui";
import {
  buildMortalityPasteQc,
  formatPasteDate,
  housesToSaveFromPaste,
  normalizeFarmName,
  parseMortalityPaste,
  type PasteFarmRef,
  type PasteFarmSnapshot,
  type PasteQcRow,
} from "@/lib/mortality/paste";
import { cn } from "@/lib/utils";

const ALIAS_KEY = "poultrytech.mortalityPasteFarmAliases";

function statusClass(status: PasteQcRow["status"]) {
  if (status === "overwrite") return "bg-amber-50";
  if (status === "blocked") return "bg-red-50";
  if (status === "same") return "bg-stone-50";
  return "bg-white";
}

function currentLabel(row: PasteQcRow) {
  return row.currentCount == null ? "—" : String(row.currentCount);
}

function cullLabel(value: number | null) {
  return value == null ? "—" : String(value);
}

function readAliases(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(ALIAS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeAliases(aliases: Record<string, string>) {
  try {
    window.localStorage.setItem(ALIAS_KEY, JSON.stringify(aliases));
  } catch {
    // Phone storage can be full; the current paste can still be confirmed.
  }
}

export function MortalityPastePanel({
  farm,
  farms,
  asOfDateKey,
  applying,
  onCancel,
  onApply,
  onSwitchFarm,
}: {
  farm: PasteFarmSnapshot;
  farms: PasteFarmRef[];
  asOfDateKey: string;
  applying: boolean;
  onCancel: () => void;
  onApply: (saves: ReturnType<typeof housesToSaveFromPaste>) => void;
  onSwitchFarm?: (farmId: string) => void;
}) {
  const [text, setText] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [farmMaps, setFarmMaps] = useState<Record<string, string>>({});
  const [pasteDateKey, setPasteDateKey] = useState("");

  useEffect(() => {
    setFarmMaps(readAliases());
  }, []);

  const parse = useMemo(() => (text.trim() ? parseMortalityPaste(text) : null), [text]);
  const qc = useMemo(() => {
    if (!parse) return null;
    return buildMortalityPasteQc({
      parse,
      selectedFarm: farm,
      farms,
      asOfDateKey,
      farmMaps,
      pasteDateKey: pasteDateKey || null,
    });
  }, [parse, farm, farms, asOfDateKey, farmMaps, pasteDateKey]);

  const dates = useMemo(() => {
    if (!qc) return [];
    return [...new Set(qc.rows.map((row) => row.dateKey))];
  }, [qc]);

  const showCulls = Boolean(qc?.rows.some((row) => row.pastedCulls != null));
  const qcGrid = showCulls
    ? "grid-cols-[2.6rem_2.2rem_1fr_1fr_1fr_1fr_1.5fr]"
    : "grid-cols-[3.2rem_2.4rem_1fr_1fr_1.4fr]";

  function rememberFarm(pasteName: string, farmId: string) {
    const next = { ...farmMaps, [normalizeFarmName(pasteName)]: farmId };
    setFarmMaps(next);
    writeAliases(next);
    setReviewed(false);
  }

  async function pasteFromClipboard() {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) {
        setText(clip);
        setReviewed(false);
      }
    } catch {
      // Keep the box for a manual paste if clipboard access is blocked.
    }
  }

  return (
    <Card className="space-y-3">
      <div>
        <p className="text-base font-extrabold text-stone-900">Paste mortality</p>
        <p className="mt-1 text-sm text-stone-600">
          Paste the farm list for {farm.farmName}. Counts stay on their calendar day and house.
          Culls go in Culls. The day's total goes in Mort. On a Dead/Cull list, Dead is that Mort
          total. On a C/D list, the number after = is the Mort total. A list with no date waits
          for you to pick the day. This review uses the farms already on this phone, including
          with no service.
        </p>
      </div>

      <Textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setReviewed(false);
        }}
        placeholder={"12/25/26\n\nArchey\n1-926\n2-717\n\nMonday 12/28/2026\n1.  28  9"}
        aria-label="Paste daily mortality"
        className="min-h-40 font-mono text-sm"
      />

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" compact onClick={() => void pasteFromClipboard()}>
          Paste from clipboard
        </Button>
        <Button type="button" variant="ghost" compact onClick={onCancel}>
          Cancel
        </Button>
      </div>

      {qc ? (
        <div className="space-y-3">
          {parse?.needsDate ? (
            <label className="block space-y-1">
              <span className="text-sm font-extrabold text-stone-900">Date for this list</span>
              <span className="block text-sm text-stone-600">
                This paste has no date, so it will not be placed on a day until you pick one.
              </span>
              <Input
                type="date"
                compact
                value={pasteDateKey}
                onChange={(e) => {
                  setPasteDateKey(e.target.value);
                  setReviewed(false);
                }}
                aria-label="Date for undated mortality list"
              />
            </label>
          ) : null}

          {qc.farmResolutions.length > 0 ? (
            <div className="space-y-2 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2">
              <p className="text-sm font-extrabold text-stone-900">Farm match</p>
              {qc.farmResolutions.map((row) => (
                <div key={row.pasteName} className="space-y-1">
                  <p className="text-sm text-stone-800">
                    Paste says <span className="font-bold">{row.pasteName}</span>
                    {row.farmName ? (
                      <>
                        {" "}
                        → <span className="font-bold">{row.farmName}</span>
                      </>
                    ) : (
                      " → pick the farm"
                    )}
                  </p>
                  {row.needsConfirm || !row.farmId ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        compact
                        aria-label={`Farm for ${row.pasteName}`}
                        value={row.farmId ?? ""}
                        onChange={(e) => {
                          if (e.target.value) rememberFarm(row.pasteName, e.target.value);
                        }}
                      >
                        <option value="">Choose farm</option>
                        {(row.candidates.length > 0 ? row.candidates : farms).map((choice) => (
                          <option key={choice.id} value={choice.id}>
                            {choice.farmName}
                          </option>
                        ))}
                      </Select>
                      {row.farmId ? (
                        <Button
                          type="button"
                          variant="secondary"
                          compact
                          onClick={() => rememberFarm(row.pasteName, row.farmId!)}
                        >
                          Use {row.farmName}
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {qc.errors.length > 0 ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {qc.errors.map((error) => (
                <p key={error}>{error}</p>
              ))}
            </div>
          ) : null}
          {qc.warnings.length > 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              {qc.warnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          ) : null}

          {qc.matchedFarmId && qc.matchedFarmId !== farm.id && onSwitchFarm ? (
            <Button
              type="button"
              variant="secondary"
              compact
              onClick={() => onSwitchFarm(qc.matchedFarmId!)}
            >
              Open {qc.matchedFarmName}
            </Button>
          ) : null}

          {qc.rows.length > 0 ? (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-stone-800">
                QC · {farm.farmName}
                {qc.farmNameInPaste ? ` · paste says ${qc.farmNameInPaste}` : ""}
              </p>
              {dates.map((dateKey) => {
                const dayRows = qc.rows.filter((row) => row.dateKey === dateKey);
                return (
                  <div key={dateKey} className="overflow-hidden rounded-lg border border-stone-200">
                    <div className="bg-stone-100 px-2.5 py-1.5 text-sm font-extrabold text-stone-800">
                      {formatPasteDate(dateKey)}
                    </div>
                    <div className={cn("grid gap-1 bg-stone-50 px-2 py-1 text-[11px] font-extrabold uppercase tracking-wide text-stone-500", qcGrid)}>
                      <span>House</span>
                      <span>Age</span>
                      <span className="text-right">Mort now</span>
                      <span className="text-right">Mort paste</span>
                      {showCulls ? (
                        <>
                          <span className="text-right">Cull now</span>
                          <span className="text-right">Cull paste</span>
                        </>
                      ) : null}
                      <span>Check</span>
                    </div>
                    {dayRows.map((row, index) => (
                      <div
                        key={`${row.dateKey}-${row.houseNumber}-${index}`}
                        className={cn(
                          "grid gap-1 border-t border-stone-100 px-2 py-1.5 text-sm",
                          qcGrid,
                          statusClass(row.status),
                        )}
                      >
                        <span className="font-bold tabular-nums">{row.houseNumber}</span>
                        <span className="tabular-nums text-stone-600">
                          {row.age == null ? "—" : row.age}
                        </span>
                        <span className="text-right font-semibold tabular-nums">{currentLabel(row)}</span>
                        <span className="text-right font-extrabold tabular-nums">{row.pastedCount}</span>
                        {showCulls ? (
                          <>
                            <span className="text-right tabular-nums text-stone-700">
                              {row.currentCount == null && row.currentCulls === 0 ? "—" : row.currentCulls}
                            </span>
                            <span className="text-right font-extrabold tabular-nums">{cullLabel(row.pastedCulls)}</span>
                          </>
                        ) : null}
                        <span className="pl-1 text-xs leading-tight text-stone-700">{row.note}</span>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          ) : null}

          <label className="flex items-start gap-2 text-sm text-stone-800">
            <input
              type="checkbox"
              className="mt-1"
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
            />
            <span>
              I checked each date, house, current count, paste count, and culls.
              {qc.overwriteCount > 0
                ? ` ${qc.overwriteCount} day${qc.overwriteCount === 1 ? "" : "s"} will replace a saved count.`
                : ""}
            </span>
          </label>

          <Button
            type="button"
            disabled={!qc.canApply || !reviewed || applying}
            onClick={() => onApply(housesToSaveFromPaste(farm, qc))}
          >
            {applying
              ? "Saving…"
              : qc.errors.length > 0
                ? "Fix the errors before applying"
                : qc.farmMapNeedsConfirm
                  ? "Confirm the farm before applying"
                  : `Apply ${qc.applyCount} pasted count${qc.applyCount === 1 ? "" : "s"}`}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
