import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { getDefaultConsumptionRate, getDefaultEfc } from "../lib/appSettings";
import { catchWeightBandFromLbs } from "../lib/weight/projections";
import { manualProjectedWeightLbs, parseManualNumber } from "../lib/weight/manualProjection";
import {
  readFeedProjectionDraft,
  writeFeedProjectionDraft,
} from "../lib/weight/feedProjectionDraft";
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
  { key: "tf", label: "TF", unit: "lb", decimal: false, tripleZero: true },
  { key: "inv", label: "INV", unit: "lb", decimal: false, tripleZero: true },
  { key: "chc", label: "CHC", unit: "", decimal: false, tripleZero: true },
  { key: "cr", label: "CR", unit: "lb/bird/day", decimal: true, tripleZero: false },
  { key: "dtk", label: "DTK", unit: "days", decimal: true, tripleZero: false },
  { key: "efc", label: "EFC", unit: "", decimal: true, tripleZero: false },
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
  if (key === "tf" || key === "inv" || key === "chc") {
    return Math.round(n).toLocaleString();
  }
  if (key === "dtk") {
    return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
  return n.toLocaleString(undefined, { maximumFractionDigits: 1 });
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
  const activeMeta = FIELDS.find((f) => f.key === active) ?? null;

  function selectFarm(nextFarmId: string) {
    if (nextFarmId === farmId) return;
    setDraftReady(false);
    loadedFarmId.current = "";
    setFarmId(nextFarmId);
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
          <Pressable
            key={field.key}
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
              {selected ? raw || " " : formatField(field.key, raw)}
              {!selected && raw.trim() !== "" && field.unit ? (
                <Text style={{ fontSize: 12, fontWeight: "600", color: colors.muted }}>
                  {" "}
                  {field.unit}
                </Text>
              ) : null}
            </Text>
          </Pressable>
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
        <PrimaryButton
          label="Save"
          onPress={() => {
            if (catchWeightLbs == null || catchWeightLbs <= 0) return;
            onSaveProjection(catchWeightLbs);
          }}
          style={{
            marginTop: 12,
            opacity: catchWeightLbs != null && catchWeightLbs > 0 ? 1 : 0.5,
          }}
        />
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
