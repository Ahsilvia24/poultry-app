import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { getDefaultConsumptionRate, getDefaultEfc } from "../lib/appSettings";
import { catchWeightBandFromLbs } from "../lib/weight/projections";
import {
  manualFeedConsumedPerBird,
  manualProjectedWeightLbs,
  manualWeightToGainLbs,
  parseManualNumber,
} from "../lib/weight/manualProjection";
import {
  clearFeedProjectionDraft,
  readFeedProjectionDraft,
  writeFeedProjectionDraft,
} from "../lib/weight/feedProjectionDraft";
import { formatTypedGroupedDigits } from "../lib/grouped-number";
import { colors } from "../theme";
import { Chip, PrimaryButton } from "./ui";
import {
  NumberKeypad,
  appendKeypadDigit,
  backspaceKeypadValue,
} from "./NumberKeypad";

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

function chcFromRemaining(remaining: number | null | undefined): string {
  if (remaining == null || !Number.isFinite(remaining)) return "";
  return String(Math.round(Math.max(0, remaining)));
}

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
  onSaveProjection,
}: {
  farms?: Array<{ id: string; farmName: string; currentHeadCount: number | null }>;
  /** Farm page only. Saves today’s catch-day weight. */
  onSaveProjection?: (weightLbs: number) => void;
} = {}) {
  const [tf, setTf] = useState("");
  const [inv, setInv] = useState("");
  const [chc, setChc] = useState("");
  const [cr, setCr] = useState(() => String(getDefaultConsumptionRate()));
  const [dtk, setDtk] = useState("");
  const [efc, setEfc] = useState(() => String(getDefaultEfc()));
  const [active, setActive] = useState<FieldKey | null>(null);
  const [replaceOnType, setReplaceOnType] = useState(false);
  const [farmId, setFarmId] = useState("");
  const [draftReady, setDraftReady] = useState(false);
  const loadedFarmId = useRef("");
  const draftDirty = useRef(false);

  useEffect(() => {
    if (farmId || farms.length !== 1) return;
    const only = farms[0];
    if (!only) return;
    setFarmId(only.id);
  }, [farmId, farms]);

  useEffect(() => {
    if (!farmId || loadedFarmId.current === farmId) return;
    let cancelled = false;
    const farm = farms.find((row) => row.id === farmId);
    void readFeedProjectionDraft(farmId).then((draft) => {
      if (cancelled) return;
      if (draft) {
        setTf(draft.tf);
        setInv(draft.inv);
        setChc(draft.chc);
        setCr(draft.cr);
        setDtk(draft.dtk);
        setEfc(draft.efc);
      } else {
        setTf("");
        setInv("");
        setDtk("");
        setChc(chcFromRemaining(farm?.currentHeadCount));
        setCr(String(getDefaultConsumptionRate()));
        setEfc(String(getDefaultEfc()));
      }
      loadedFarmId.current = farmId;
      draftDirty.current = false;
      setDraftReady(true);
    });
    return () => {
      cancelled = true;
    };
    // Farm list identity changes on parent renders. Load once per farm.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farmId]);

  useEffect(() => {
    if (!draftReady || !draftDirty.current || !farmId || loadedFarmId.current !== farmId) return;
    void writeFeedProjectionDraft(farmId, { tf, inv, chc, cr, dtk, efc });
  }, [draftReady, farmId, tf, inv, chc, cr, dtk, efc]);

  const values: Record<FieldKey, string> = { tf, inv, chc, cr, dtk, efc };
  const setters: Record<FieldKey, (next: string) => void> = {
    tf: setTf,
    inv: setInv,
    chc: setChc,
    cr: setCr,
    dtk: setDtk,
    efc: setEfc,
  };

  const projected = useMemo(() => {
    const totalFeedLbs = parseManualNumber(tf);
    const inventoryLbs = parseManualNumber(inv);
    const currentHeadCount = parseManualNumber(chc);
    const consumptionRateLbsPerBirdDay = parseManualNumber(cr);
    const daysToKillValue = parseManualNumber(dtk);
    const expectedFeedConversion = parseManualNumber(efc);
    if (
      totalFeedLbs == null ||
      inventoryLbs == null ||
      currentHeadCount == null ||
      consumptionRateLbsPerBirdDay == null ||
      daysToKillValue == null ||
      expectedFeedConversion == null
    ) {
      return null;
    }
    return manualProjectedWeightLbs({
      totalFeedLbs,
      inventoryLbs,
      currentHeadCount,
      consumptionRateLbsPerBirdDay,
      daysToKill: daysToKillValue,
      expectedFeedConversion,
    });
  }, [tf, inv, chc, cr, dtk, efc]);

  const band = projected != null ? catchWeightBandFromLbs(projected) : null;
  const catchWeightLbs = band?.find((row) => row.key === "catch")?.weightLbs ?? null;
  const fcpb = (() => {
    const totalFeedLbs = parseManualNumber(tf);
    const inventoryLbs = parseManualNumber(inv);
    const currentHeadCount = parseManualNumber(chc);
    if (totalFeedLbs == null || inventoryLbs == null || currentHeadCount == null) return null;
    return manualFeedConsumedPerBird({ totalFeedLbs, inventoryLbs, currentHeadCount });
  })();
  const weightToGainLbs = (() => {
    const consumptionRateLbsPerBirdDay = parseManualNumber(cr);
    const daysToKillValue = parseManualNumber(dtk);
    const expectedFeedConversion = parseManualNumber(efc);
    if (
      consumptionRateLbsPerBirdDay == null ||
      daysToKillValue == null ||
      expectedFeedConversion == null
    ) {
      return null;
    }
    return manualWeightToGainLbs({
      consumptionRateLbsPerBirdDay,
      daysToKill: daysToKillValue,
      expectedFeedConversion,
    });
  })();
  const activeMeta = FIELDS.find((f) => f.key === active) ?? null;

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
    setCr(String(getDefaultConsumptionRate()));
    setEfc(String(getDefaultEfc()));
    draftDirty.current = false;
    if (farmId) void clearFeedProjectionDraft(farmId);
  }

  function formatCalc(value: number | null) {
    return value == null ? "—" : value.toFixed(2);
  }

  return (
    <View>
      {farms.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginBottom: 8 }}
          contentContainerStyle={{ gap: 8 }}
        >
          {farms.map((farm) => (
            <Chip
              key={farm.id}
              label={farm.farmName}
              active={farmId === farm.id}
              onPress={() => selectFarm(farm.id)}
            />
          ))}
        </ScrollView>
      ) : null}

      {FIELDS.map((field) => {
        const raw = values[field.key];
        const selected = active === field.key;
        return (
          <View key={field.key}>
            <Pressable
              onPress={() => {
                setActive(field.key);
                setReplaceOnType(raw.trim() !== "");
              }}
              style={{
                flexDirection: "row",
                alignItems: "baseline",
                justifyContent: "space-between",
                paddingVertical: 8,
                borderBottomWidth: 1,
                borderBottomColor: "#f5f5f4",
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: "700", color: colors.muted }}>
                {field.label}
              </Text>
              <Text
                style={{
                  fontSize: 16,
                  fontWeight: "800",
                  color: selected ? colors.accentDark : colors.text,
                  textDecorationLine: "underline",
                }}
              >
                {selected ? editingField(field.key, raw) : formatField(field.key, raw)}
                {!selected && raw.trim() !== "" && field.unit ? (
                  <Text style={{ fontSize: 12, fontWeight: "600", color: colors.muted }}>
                    {" "}
                    {field.unit}
                  </Text>
                ) : null}
              </Text>
            </Pressable>
            {field.key === "dtk" ? (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "baseline",
                  justifyContent: "space-between",
                  paddingVertical: 8,
                  borderBottomWidth: 1,
                  borderBottomColor: "#f5f5f4",
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: "700", color: colors.muted }}>
                  Weight to Gain
                </Text>
                <Text style={{ fontSize: 16, fontWeight: "800", color: colors.text }}>
                  {formatCalc(weightToGainLbs)}
                  {weightToGainLbs != null ? (
                    <Text style={{ fontSize: 12, fontWeight: "600", color: colors.muted }}> lb</Text>
                  ) : null}
                </Text>
              </View>
            ) : null}
            {field.key === "efc" ? (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "baseline",
                  justifyContent: "space-between",
                  paddingVertical: 8,
                  borderBottomWidth: 1,
                  borderBottomColor: "#f5f5f4",
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: "700", color: colors.muted }}>
                  Feed Consumed Per Bird
                </Text>
                <Text style={{ fontSize: 16, fontWeight: "800", color: colors.text }}>
                  {formatCalc(fcpb)}
                  {fcpb != null ? (
                    <Text style={{ fontSize: 12, fontWeight: "600", color: colors.muted }}> lb</Text>
                  ) : null}
                </Text>
              </View>
            ) : null}
          </View>
        );
      })}

      {band ? (
        <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
          {band.map((p) => (
            <View
              key={p.key}
              style={{
                flex: 1,
                backgroundColor: "#fafaf9",
                borderRadius: 10,
                paddingHorizontal: 10,
                paddingVertical: 10,
              }}
            >
              <Text style={{ fontSize: 12, color: colors.muted }}>{p.label}</Text>
              <Text
                style={{ fontSize: 16, fontWeight: "800", color: colors.text, marginTop: 2 }}
              >
                {p.weightLbs.toFixed(2)} lb
              </Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={{ marginTop: 12, fontSize: 13, color: colors.muted }}>
          Tap the numbers to calculate
        </Text>
      )}

      {onSaveProjection ? (
        <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
          <PrimaryButton label="Clear" secondary onPress={clearFeedFields} style={{ flex: 1 }} />
          <PrimaryButton
            label="Save"
            onPress={() => {
              if (catchWeightLbs == null || catchWeightLbs <= 0) return;
              onSaveProjection(catchWeightLbs);
            }}
            style={{
              flex: 1,
              opacity: catchWeightLbs != null && catchWeightLbs > 0 ? 1 : 0.5,
            }}
          />
        </View>
      ) : null}

      {active && activeMeta ? (
        <View style={{ marginTop: 12 }}>
          <NumberKeypad
            onDigit={(d) => {
              const current = values[active];
              const next = appendKeypadDigit(
                replaceOnType ? "" : current,
                d,
                activeMeta.decimal,
              );
              setReplaceOnType(false);
              draftDirty.current = true;
              setters[active](next);
            }}
            onBackspace={() => {
              draftDirty.current = true;
              setters[active](backspaceKeypadValue(values[active]));
              setReplaceOnType(false);
            }}
            onEnter={() => setActive(null)}
            allowDecimal={activeMeta.decimal}
            allowTripleZero={activeMeta.tripleZero}
          />
        </View>
      ) : null}
    </View>
  );
}
