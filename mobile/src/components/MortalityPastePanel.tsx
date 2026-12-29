import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from "expo-clipboard";
import { colors, styles } from "../theme";
import { Card } from "./ui";
import {
  buildMortalityPasteQc,
  formatPasteDate,
  housesToSaveFromPaste,
  normalizeFarmName,
  parseMortalityPaste,
  parseMortalityPasteDate,
  type PasteFarmRef,
  type PasteFarmSnapshot,
  type PasteQcRow,
} from "../lib/mortalityPaste";

const ALIAS_KEY = "poultrytech.mortalityPasteFarmAliases";

function currentLabel(row: PasteQcRow) {
  return row.currentCount == null ? "—" : String(row.currentCount);
}

function rowBackground(status: PasteQcRow["status"]) {
  if (status === "overwrite") return "#fffbeb";
  if (status === "blocked") return "#fef2f2";
  if (status === "same") return "#fafaf9";
  return "#fff";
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
  const [pasteDateText, setPasteDateText] = useState("");
  const pasteDateKey = parseMortalityPasteDate(pasteDateText);

  useEffect(() => {
    void AsyncStorage.getItem(ALIAS_KEY).then((raw) => {
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw) as Record<string, string>;
        if (parsed && typeof parsed === "object") setFarmMaps(parsed);
      } catch {
        // Ignore a bad local alias cache.
      }
    });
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
      pasteDateKey,
    });
  }, [parse, farm, farms, asOfDateKey, farmMaps, pasteDateKey]);

  const dates = useMemo(() => {
    if (!qc) return [];
    return [...new Set(qc.rows.map((row) => row.dateKey))];
  }, [qc]);

  const showCulls = Boolean(qc?.rows.some((row) => row.pastedCulls != null));

  function rememberFarm(pasteName: string, farmId: string) {
    const next = { ...farmMaps, [normalizeFarmName(pasteName)]: farmId };
    setFarmMaps(next);
    void AsyncStorage.setItem(ALIAS_KEY, JSON.stringify(next));
    setReviewed(false);
  }

  async function pasteFromClipboard() {
    try {
      const clip = await Clipboard.getStringAsync();
      if (clip.trim()) {
        setText(clip);
        setReviewed(false);
      }
    } catch {
      // Keep the box for a manual paste if clipboard access is blocked.
    }
  }

  return (
    <Card style={{ marginBottom: 10, gap: 10 }}>
      <Text style={{ fontWeight: "800", fontSize: 16, color: colors.text }}>Paste mortality</Text>
      <Text style={{ color: colors.muted, fontSize: 14 }}>
        Paste the farm list for {farm.farmName}. Counts stay on their calendar day and house. Culls
        go in Culls. The day's total goes in Mort. On a Dead/Cull list, Dead is that Mort total. On
        a C/D list, the number after = is the Mort total. A list with no date waits for you to pick
        the day. This review uses the farms already on this phone, including with no service.
      </Text>
      <TextInput
        value={text}
        onChangeText={(value) => {
          setText(value);
          setReviewed(false);
        }}
        placeholder={"12/25/26\n\nArchey\n1-926\n2-717\n\nMonday 12/28/2026\n1.  28  9"}
        placeholderTextColor={colors.muted}
        multiline
        textAlignVertical="top"
        accessibilityLabel="Paste daily mortality"
        style={{
          minHeight: 140,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: 10,
          padding: 10,
          fontSize: 14,
          color: colors.text,
          backgroundColor: "#fff",
        }}
      />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Pressable
          onPress={() => void pasteFromClipboard()}
          style={{
            backgroundColor: "#e7e5e4",
            borderRadius: 10,
            paddingHorizontal: 12,
            paddingVertical: 10,
          }}
        >
          <Text style={{ fontWeight: "700" }}>Paste from clipboard</Text>
        </Pressable>
        <Pressable onPress={onCancel} style={{ paddingHorizontal: 12, paddingVertical: 10 }}>
          <Text style={{ fontWeight: "700", color: colors.muted }}>Cancel</Text>
        </Pressable>
      </View>

      {qc ? (
        <View style={{ gap: 10 }}>
          {parse?.needsDate ? (
            <View style={{ gap: 6 }}>
              <Text style={{ fontWeight: "800", color: colors.text }}>Date for this list</Text>
              <Text style={{ color: colors.muted, fontSize: 14 }}>
                This paste has no date, so it will not be placed on a day until you enter one.
              </Text>
              <TextInput
                value={pasteDateText}
                onChangeText={(value) => {
                  setPasteDateText(value);
                  setReviewed(false);
                }}
                placeholder="12/28/26"
                placeholderTextColor={colors.muted}
                accessibilityLabel="Date for undated mortality list"
                style={{
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 10,
                  fontSize: 16,
                  color: colors.text,
                  backgroundColor: "#fff",
                }}
              />
            </View>
          ) : null}

          {qc.farmResolutions.length > 0 ? (
            <View
              style={{
                borderWidth: 1,
                borderColor: colors.border,
                borderRadius: 10,
                padding: 10,
                gap: 8,
                backgroundColor: "#fafaf9",
              }}
            >
              <Text style={{ fontWeight: "800" }}>Farm match</Text>
              {qc.farmResolutions.map((row) => (
                <View key={row.pasteName} style={{ gap: 6 }}>
                  <Text style={{ color: colors.text }}>
                    Paste says {row.pasteName}
                    {row.farmName ? ` → ${row.farmName}` : " → pick the farm"}
                  </Text>
                  {row.needsConfirm || !row.farmId
                    ? (row.candidates.length > 0 ? row.candidates : farms).map((choice) => (
                        <Pressable
                          key={choice.id}
                          onPress={() => rememberFarm(row.pasteName, choice.id)}
                          style={{
                            borderWidth: 1,
                            borderColor: row.farmId === choice.id ? colors.accentDark : colors.border,
                            borderRadius: 8,
                            paddingHorizontal: 10,
                            paddingVertical: 8,
                            backgroundColor: "#fff",
                          }}
                        >
                          <Text style={{ fontWeight: "700" }}>Use {choice.farmName}</Text>
                        </Pressable>
                      ))
                    : null}
                </View>
              ))}
            </View>
          ) : null}

          {qc.errors.map((error) => (
            <Text key={error} style={{ color: colors.danger, fontSize: 14 }}>
              {error}
            </Text>
          ))}
          {qc.warnings.map((warning) => (
            <Text key={warning} style={{ color: colors.warn, fontSize: 14 }}>
              {warning}
            </Text>
          ))}

          {qc.matchedFarmId && qc.matchedFarmId !== farm.id && onSwitchFarm ? (
            <Pressable
              onPress={() => onSwitchFarm(qc.matchedFarmId!)}
              style={{
                backgroundColor: colors.accentDark,
                borderRadius: 10,
                paddingVertical: 10,
                alignItems: "center",
              }}
            >
              <Text style={{ color: "#fff", fontWeight: "800" }}>Open {qc.matchedFarmName}</Text>
            </Pressable>
          ) : null}

          {dates.map((dateKey) => {
            const dayRows = qc.rows.filter((row) => row.dateKey === dateKey);
            return (
              <View
                key={dateKey}
                style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 10, overflow: "hidden" }}
              >
                <Text
                  style={{
                    fontWeight: "800",
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    backgroundColor: "#f5f5f4",
                  }}
                >
                  {formatPasteDate(dateKey)}
                </Text>
                <View
                  style={{
                    flexDirection: "row",
                    paddingHorizontal: 8,
                    paddingVertical: 6,
                    backgroundColor: "#fafaf9",
                  }}
                >
                  <Text style={[styles.muted, { width: 42, fontWeight: "800", fontSize: 11 }]}>Hs</Text>
                  <Text style={[styles.muted, { width: 36, fontWeight: "800", fontSize: 11 }]}>Age</Text>
                  <Text style={[styles.muted, { flex: 1, textAlign: "right", fontWeight: "800", fontSize: 11 }]}>
                    Mort
                  </Text>
                  <Text style={[styles.muted, { flex: 1, textAlign: "right", fontWeight: "800", fontSize: 11 }]}>
                    Paste
                  </Text>
                  <Text style={[styles.muted, { flex: 1.3, fontWeight: "800", fontSize: 11, paddingLeft: 8 }]}>
                    Check
                  </Text>
                </View>
                {dayRows.map((row, index) => (
                  <View
                    key={`${row.dateKey}-${row.houseNumber}-${index}`}
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 6,
                      backgroundColor: rowBackground(row.status),
                      borderTopWidth: 1,
                      borderTopColor: "#f5f5f4",
                      gap: 2,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center" }}>
                      <Text style={{ width: 42, fontWeight: "800" }}>{row.houseNumber}</Text>
                      <Text style={{ width: 36, color: colors.muted }}>{row.age == null ? "—" : row.age}</Text>
                      <Text style={{ flex: 1, textAlign: "right", fontWeight: "700" }}>{currentLabel(row)}</Text>
                      <Text style={{ flex: 1, textAlign: "right", fontWeight: "800" }}>{row.pastedCount}</Text>
                      <Text style={{ flex: 1.3, paddingLeft: 8, fontSize: 12, color: colors.text }}>{row.note}</Text>
                    </View>
                    {showCulls ? (
                      <Text style={{ fontSize: 12, color: colors.muted, paddingLeft: 42 }}>
                        Culls now {row.currentCount == null && row.currentCulls === 0 ? "—" : row.currentCulls}
                        {" · "}
                        paste {row.pastedCulls == null ? "—" : row.pastedCulls}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
            );
          })}

          <Pressable
            onPress={() => setReviewed((value) => !value)}
            style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}
          >
            <Text style={{ fontWeight: "800" }}>{reviewed ? "☑" : "☐"}</Text>
            <Text style={{ flex: 1, color: colors.text }}>
              I checked each date, house, current count, paste count, and culls.
              {qc.overwriteCount > 0
                ? ` ${qc.overwriteCount} day${qc.overwriteCount === 1 ? "" : "s"} will replace a saved count.`
                : ""}
            </Text>
          </Pressable>

          <Pressable
            disabled={!qc.canApply || !reviewed || applying}
            onPress={() => onApply(housesToSaveFromPaste(farm, qc))}
            style={{
              backgroundColor: colors.accentDark,
              borderRadius: 10,
              minHeight: 48,
              alignItems: "center",
              justifyContent: "center",
              opacity: !qc.canApply || !reviewed || applying ? 0.45 : 1,
            }}
          >
            <Text style={{ color: "#fff", fontWeight: "800" }}>
              {applying
                ? "Saving…"
                : qc.errors.length > 0
                  ? "Fix the errors before applying"
                  : qc.farmMapNeedsConfirm
                    ? "Confirm the farm before applying"
                    : `Apply ${qc.applyCount} pasted count${qc.applyCount === 1 ? "" : "s"}`}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </Card>
  );
}
