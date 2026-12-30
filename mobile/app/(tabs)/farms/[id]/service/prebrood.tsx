import { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  type ScrollView as ScrollViewType,
} from "react-native";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { DatePickerField } from "../../../../../src/components/DatePickerField";
import {
  PairFields,
  SectionTitle,
  TextField,
  YesNoField,
  CommentsField,
  CompactHouseValueGrid,
} from "../../../../../src/components/serviceForms/fields";
import { BackHeader, Card } from "../../../../../src/components/ui";
import { withSavedServiceTech } from "../../../../../src/lib/appSettings";
import { withPrebroodLoggedHours } from "../../../../../src/lib/generator";
import {
  getFarmGeneratorServiceDate,
  getLatestGeneratorHours,
  setFarmGeneratorServiceDate,
} from "../../../../../src/repos/data";
import { checklistBottomPadding } from "../../../../../src/lib/serviceForms/commentsScroll";
import { createPrebroodDraft, hydratePrebroodForm } from "../../../../../src/lib/serviceForms/defaults";
import { formatServiceShortDate } from "../../../../../src/lib/serviceForms/format";
import {
  checklistGeneratorServiceDate,
  withFarmGeneratorServiceDate,
} from "../../../../../src/lib/serviceForms/generatorServiceDate";
import { applyLiveHouseMetrics, prefillHouseRows } from "../../../../../src/lib/serviceForms/prefill";
import type { PrebroodForm } from "../../../../../src/lib/serviceForms/types";
import { useKeyboardInset } from "../../../../../src/lib/useKeyboardInset";
import {
  readInProgressDraft,
  useAutosaveServiceFormDraft,
  useCompleteServiceForm,
  useEditVisitIdParam,
  useExistingServiceForm,
  useRefreshDraftHouseMetrics,
  useServiceFarmContext,
  goToServiceFarm,
} from "../../../../../src/lib/serviceForms/useServiceFarm";
import { colors, styles } from "../../../../../src/theme";

function paramId(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default function PrebroodChecklistScreen() {
  const params = useLocalSearchParams<{ id?: string | string[]; fresh?: string | string[] }>();
  const farmId = paramId(params.id);
  const fresh = paramId(params.fresh) === "1";
  const { detail, farmName, farmNumber, firstFlockNumber } = useServiceFarmContext(farmId);
  const existing = useExistingServiceForm(farmId, "prebrood");
  const editVisitId = useEditVisitIdParam(farmId);
  const { complete, saving, editing, error: completeError } = useCompleteServiceForm(farmId, {
    serviceFormId: existing?.id ?? null,
    existingVisitId: existing ? null : editVisitId,
  });

  const [datePicker, setDatePicker] = useState<"form" | "generator" | null>(null);
  const [farmServiceDate, setFarmServiceDate] = useState(() => {
    try {
      return getFarmGeneratorServiceDate(farmId);
    } catch {
      return "";
    }
  });
  const [form, setForm] = useState<PrebroodForm>(() => {
    if (existing?.payload && typeof existing.payload === "object") {
      return withSavedServiceTech(hydratePrebroodForm(existing.payload as PrebroodForm));
    }
    const draft = readInProgressDraft<PrebroodForm>(farmId, "prebrood", fresh);
    if (draft?.kind === "prebrood") {
      const hydrated = withSavedServiceTech(hydratePrebroodForm(draft));
      if (!hydrated.farmNumber?.trim() && farmNumber) hydrated.farmNumber = farmNumber;
      const dated = withFarmGeneratorServiceDate(hydrated, farmServiceDate);
      return detail ? applyLiveHouseMetrics(dated, detail) : dated;
    }
    return withFarmGeneratorServiceDate(
      createPrebroodDraft({
        farmName,
        farmNumber,
        flockNumber: firstFlockNumber,
        houses: detail ? prefillHouseRows(detail) : [],
      }),
      farmServiceDate,
    );
  });
  const scrollRef = useRef<ScrollViewType>(null);
  const keyboardInset = useKeyboardInset();
  useAutosaveServiceFormDraft(farmId, "prebrood", form, !existing && !saving);
  useRefreshDraftHouseMetrics(farmId, !existing && !saving, setForm);

  function pullLoggedHours(next: PrebroodForm): PrebroodForm {
    if (next.generatorHoursCheckedOk !== "yes" || !farmId) {
      return { ...next, generatorHoursLogged: "" };
    }
    try {
      return withPrebroodLoggedHours(next, getLatestGeneratorHours(farmId));
    } catch {
      return next;
    }
  }

  function patch(p: Partial<PrebroodForm>) {
    setForm((prev) => pullLoggedHours({ ...prev, ...p }));
  }

  function rememberServiceDate(generatorServiceDate: string) {
    try {
      setFarmGeneratorServiceDate(farmId, generatorServiceDate);
    } catch {
      // The checklist still keeps the date.
    }
  }

  function pickServiceDate(generatorServiceDate: string) {
    patch({ generatorServiceDate });
    setFarmServiceDate(generatorServiceDate);
    // A completed checklist only counts once its changes are saved.
    if (!editing) rememberServiceDate(generatorServiceDate);
  }

  function save() {
    if (editing) {
      const date = checklistGeneratorServiceDate(form);
      if (date && date !== checklistGeneratorServiceDate(existing?.payload)) rememberServiceDate(date);
    }
    void complete({ form });
  }

  useFocusEffect(
    useCallback(() => {
      setForm((prev) => pullLoggedHours(prev));
    }, [farmId]),
  );

  function patchHouse(houseNumber: number, p: Partial<PrebroodForm["houses"][number]>) {
    setForm((prev) => ({
      ...prev,
      houses: prev.houses.map((h) =>
        h.houseNumber === houseNumber ? { ...h, ...p } : h,
      ),
    }));
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <KeyboardAvoidingView
        style={styles.screen}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
      <ScrollView
        ref={scrollRef}
        style={styles.screen}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: checklistBottomPadding(Platform.OS, keyboardInset) },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets={Platform.OS !== "web"}
      >
        <BackHeader
          backLabel="Checklists"
          title={editing ? "Edit Prebrood Checklist" : "Prebrood Checklist"}
          accessibilityLabel="Back to checklists"
          onBack={() => goToServiceFarm(farmId)}
        />

        <Card>
          <TextField label="Farm name" value={form.farmName} onChange={(farmName) => patch({ farmName })} />
          <PairFields
            left={
              <TextField label="Farm #" value={form.farmNumber} onChange={(farmNumber) => patch({ farmNumber })} />
            }
            right={
              <TextField label="Flock" value={form.flockNumber} onChange={(flockNumber) => patch({ flockNumber })} />
            }
          />
          <DatePickerField
            label="Date"
            value={form.date}
            expanded={datePicker === "form"}
            onOpen={() => setDatePicker("form")}
            onChange={(date) => patch({ date })}
          />
          <Text style={{ fontWeight: "700", marginBottom: 6 }}>Window</Text>
          <View style={{ flexDirection: "row", gap: 8, marginBottom: 10 }}>
            {(["48", "72"] as const).map((opt) => {
              const active = form.windowHours === opt;
              return (
                <Pressable
                  key={opt}
                  onPress={() => patch({ windowHours: opt })}
                  style={{
                    flex: 1,
                    paddingVertical: 12,
                    borderRadius: 10,
                    backgroundColor: active ? colors.accentDark : "#f5f5f4",
                    alignItems: "center",
                  }}
                >
                  <Text style={{ fontWeight: "800", color: active ? "#fff" : colors.text }}>
                    {opt} Hour
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <TextField
            label="Service tech"
            value={form.serviceTech}
            onChange={(serviceTech) => patch({ serviceTech })}
          />
        </Card>

        <Card style={{ marginTop: 12 }}>
          <SectionTitle title="Feed" />
          <YesNoField label="Feed delivered" value={form.feedDeliveredOk} onChange={(feedDeliveredOk) => patch({ feedDeliveredOk })} />
          <YesNoField label="Feed paper delivered" value={form.feedPaperDeliveredOk} onChange={(feedPaperDeliveredOk) => patch({ feedPaperDeliveredOk })} />
          <YesNoField label="Supplemental feed lids delivered" value={form.supplementalLidsDeliveredOk} onChange={(supplementalLidsDeliveredOk) => patch({ supplementalLidsDeliveredOk })} />

          <SectionTitle title="Light" />
          <YesNoField label="All burnt bulbs replaced" value={form.bulbsReplacedOk} onChange={(bulbsReplacedOk) => patch({ bulbsReplacedOk })} />
          <YesNoField label="Lighting program is present" value={form.lightingProgramOk} onChange={(lightingProgramOk) => patch({ lightingProgramOk })} />

          <SectionTitle title="Air and Litter" />
          <YesNoField label="Moisture removal chart present" value={form.moistureChartOk} onChange={(moistureChartOk) => patch({ moistureChartOk })} />
          <YesNoField
            label="Litter amendment has been applied"
            value={form.litterAmendmentOk}
            onChange={(litterAmendmentOk) =>
              patch({
                litterAmendmentOk,
                litterAmendmentType: litterAmendmentOk === "yes" ? form.litterAmendmentType : "",
              })
            }
          />
          {form.litterAmendmentOk === "yes" ? (
            <View style={{ flexDirection: "row", gap: 8, marginVertical: 8 }}>
              {(["PLT", "Pure7"] as const).map((opt) => {
                const active = form.litterAmendmentType === opt;
                return (
                  <Pressable
                    key={opt}
                    onPress={() => patch({ litterAmendmentType: opt })}
                    style={{
                      flex: 1,
                      paddingVertical: 12,
                      borderRadius: 10,
                      backgroundColor: active ? colors.accentDark : "#f5f5f4",
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ fontWeight: "800", color: active ? "#fff" : colors.text }}>
                      {opt === "Pure7" ? "Pure 7" : opt}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <YesNoField label="Min vent is ON" value={form.minVentOnOk} onChange={(minVentOnOk) => patch({ minVentOnOk })} />
          <YesNoField label="Fans are clean" value={form.fansCleanOk} onChange={(fansCleanOk) => patch({ fansCleanOk })} />
          <YesNoField label="Temperature set to Day 1 target" value={form.tempDay1Ok} onChange={(tempDay1Ok) => patch({ tempDay1Ok })} />
          <YesNoField label="Proper cake out completed" value={form.cakeOutOk} onChange={(cakeOutOk) => patch({ cakeOutOk })} />
          <YesNoField label="Clean out and pad treat" value={form.cleanOutPadTreatOk} onChange={(cleanOutPadTreatOk) => patch({ cleanOutPadTreatOk })} />
          <YesNoField label={'Litter depth adequate (min 4–6")'} value={form.litterDepthOk} onChange={(litterDepthOk) => patch({ litterDepthOk })} />
          <YesNoField label="All heaters on and operational" value={form.heatersOk} onChange={(heatersOk) => patch({ heatersOk })} />
        </Card>

        <SectionTitle title="Ammonia PPM" />
        <Card style={{ marginBottom: 10 }}>
          <Text style={[styles.muted, { marginBottom: 10, lineHeight: 18 }]}>
            Optional — blank is fine.
          </Text>
          <CompactHouseValueGrid
            houses={form.houses}
            getValue={(n) => form.houses.find((h) => h.houseNumber === n)?.ammoniaPpm ?? ""}
            onChange={(houseNumber, ammoniaPpm) => patchHouse(houseNumber, { ammoniaPpm })}
            placeholder="PPM"
          />
        </Card>

        <Card>
          <SectionTitle title="Water" />
          <YesNoField label="Sight tubes clean" value={form.sightTubesOk} onChange={(sightTubesOk) => patch({ sightTubesOk })} />
          <YesNoField label="Water lines sanitized" value={form.waterLinesSanitizedOk} onChange={(waterLinesSanitizedOk) => patch({ waterLinesSanitizedOk })} />

          <SectionTitle title="Sanitation" />
          <YesNoField label="Premise is clean" value={form.premiseCleanOk} onChange={(premiseCleanOk) => patch({ premiseCleanOk })} />
          <YesNoField
            label="Current insecticide has been applied"
            value={form.insecticideOk}
            onChange={(insecticideOk) =>
              patch({
                insecticideOk,
                insecticideType: insecticideOk === "yes" ? form.insecticideType : "",
              })
            }
          />
          {form.insecticideOk === "yes" ? (
            <View style={{ flexDirection: "row", gap: 8, marginVertical: 8 }}>
              {(["CV", "RVO"] as const).map((opt) => {
                const active = form.insecticideType === opt;
                return (
                  <Pressable
                    key={opt}
                    onPress={() => patch({ insecticideType: opt })}
                    style={{
                      flex: 1,
                      paddingVertical: 12,
                      borderRadius: 10,
                      backgroundColor: active ? colors.accentDark : "#f5f5f4",
                      alignItems: "center",
                    }}
                  >
                    <Text style={{ fontWeight: "800", color: active ? "#fff" : colors.text }}>
                      {opt}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <SectionTitle title="Emergency" />
          <YesNoField label="Generator block heater" value={form.blockHeaterOk} onChange={(blockHeaterOk) => patch({ blockHeaterOk })} />
          <YesNoField label="Generator battery maintainer" value={form.batteryMaintainerOk} onChange={(batteryMaintainerOk) => patch({ batteryMaintainerOk })} />
          <YesNoField label="Performed generator test" value={form.generatorTestOk} onChange={(generatorTestOk) => patch({ generatorTestOk })} />
          <YesNoField label="Performed dialer alarm test" value={form.dialerTestOk} onChange={(dialerTestOk) => patch({ dialerTestOk })} />
          <YesNoField
            label="Generator serviced"
            value={form.generatorServicedOk}
            onChange={(generatorServicedOk) =>
              patch({
                generatorServicedOk,
                generatorServiceDate:
                  generatorServicedOk === "yes" ? form.generatorServiceDate || farmServiceDate : "",
              })
            }
          />
          {form.generatorServicedOk === "yes" ? (
            <View style={{ marginBottom: 10 }}>
              <DatePickerField
                label={`Service date (${formatServiceShortDate(form.generatorServiceDate) || "dd MMM yy"})`}
                value={form.generatorServiceDate}
                expanded={datePicker === "generator"}
                onOpen={() => setDatePicker("generator")}
                onChange={pickServiceDate}
              />
            </View>
          ) : null}
          <YesNoField
            label="Generator hours checked"
            value={form.generatorHoursCheckedOk}
            onChange={(generatorHoursCheckedOk) => patch({ generatorHoursCheckedOk })}
          />
          {form.generatorHoursCheckedOk === "yes" && form.generatorHoursLogged ? (
            <Text style={{ color: colors.muted, fontWeight: "600", marginBottom: 8 }}>
              {form.generatorHoursLogged}
            </Text>
          ) : null}
        </Card>

        <CommentsField
          value={form.comments}
          onChange={(comments) => patch({ comments })}
          scrollRef={scrollRef}
        />

        {completeError ? (
          <Text style={{ color: colors.danger, fontWeight: "700", marginTop: 12 }}>
            {completeError}
          </Text>
        ) : null}
        <Pressable
          disabled={saving}
          onPress={save}
          style={{
            marginTop: 16,
            backgroundColor: colors.accentDark,
            borderRadius: 12,
            paddingVertical: 16,
            alignItems: "center",
            opacity: saving ? 0.7 : 1,
          }}
        >
          {saving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={{ color: "#fff", fontWeight: "800", fontSize: 16 }}>
              {editing ? "Save changes · Share PDF" : "Complete · Log visit · Share PDF"}
            </Text>
          )}
        </Pressable>
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
