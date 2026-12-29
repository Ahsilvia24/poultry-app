import { useCallback, useMemo, useState } from "react";
import { ScrollView, Text } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { getFarmDetail, listFarms, updateFarmGrowthRate } from "../../../../src/repos/data";
import { getAppTimeZone } from "../../../../src/lib/appSettings";
import {
  catchWeightProjections,
  DEFAULT_GROWTH_RATE_LBS_PER_DAY,
  resolveGrowthRate,
  weightBandAround,
  weightFromAgeDays,
} from "../../../../src/lib/weight/projections";
import {
  appendSavedWeightProjection,
  catchDayWeightLbs,
  deleteSavedWeightProjection,
  readSavedWeightProjections,
  type SavedWeightProjection,
} from "../../../../src/lib/weight/savedWeightProjections";
import { appScrollProps, colors, styles } from "../../../../src/theme";
import { BackHeader, Card, Chip, PrimaryButton } from "../../../../src/components/ui";
import { SavedWeightProjectionList } from "../../../../src/components/SavedWeightProjectionList";
import { WeightProjectionManualTile } from "../../../../src/components/WeightProjectionManualTile";
import { WeightProjectionTile } from "../../../../src/components/WeightProjectionTile";

function farmTodayKey(timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function paramId(value: string | string[] | undefined) {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default function FarmWeightProjectionScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const farmId = paramId(params.id);
  const [houseId, setHouseId] = useState("");
  const [useAgeOfBird, setUseAgeOfBird] = useState(false);
  const [ageDaysText, setAgeDaysText] = useState("");
  const [enteredRate, setEnteredRate] = useState<number | null>(null);
  const [detailVersion, setDetailVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedWeightProjection[]>([]);
  const timeZone = getAppTimeZone();

  const detail = useMemo(() => {
    if (!farmId) return null;
    try {
      return getFarmDetail(farmId);
    } catch {
      return null;
    }
    // detailVersion forces a refresh after saving growth rate
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farmId, detailVersion]);

  const farmTile = useMemo(() => {
    if (!farmId) return null;
    return listFarms().farms.find((farm) => farm.id === farmId) ?? null;
  }, [farmId, detailVersion]);

  useFocusEffect(
    useCallback(() => {
      setDetailVersion((value) => value + 1);
      if (!farmId) return;
      void readSavedWeightProjections(farmId).then(setSaved);
    }, [farmId]),
  );

  const houses = detail?.houses ?? [];
  const selectedHouse = houses.find((house) => house.id === houseId) ?? houses[0] ?? null;

  const growthRate = (() => {
    if (enteredRate != null) return resolveGrowthRate(enteredRate);
    if (detail?.farm.growthRateLbsPerDay != null) {
      return resolveGrowthRate(detail.farm.growthRateLbsPerDay);
    }
    if (selectedHouse?.growthRateLbsPerDay != null) {
      return resolveGrowthRate(selectedHouse.growthRateLbsPerDay);
    }
    if (detail?.activeFlock) {
      return resolveGrowthRate(detail.activeFlock.growthRateLbsPerDay);
    }
    return DEFAULT_GROWTH_RATE_LBS_PER_DAY;
  })();

  const weightProjectionGroups = (() => {
    if (!detail || growthRate == null || !selectedHouse) return [];
    const catchDate =
      selectedHouse.catchDate ??
      detail.activeFlock?.projectedCatchDate ??
      detail.activeFlock?.resolvedCatchDate ??
      detail.activeFlock?.catchDates?.[0] ??
      null;
    const placement = selectedHouse.placementDate ?? detail.activeFlock?.placementDate ?? null;
    if (!catchDate || !placement) return [];
    return [
      {
        catchDateKey: catchDate,
        projections: catchWeightProjections({
          placementDate: placement,
          catchDate,
          growthRateLbsPerDay: growthRate,
        }),
      },
    ];
  })();

  const currentHeadCount =
    farmTile?.currentHeadCount ??
    (houses.length > 0
      ? houses.reduce((sum, house) => sum + (house.remainingBirdCount ?? 0), 0)
      : null);

  const ageDays = Number(ageDaysText);
  const ageValid = Number.isFinite(ageDays) && ageDays >= 0 && ageDaysText.trim() !== "";
  const growthCatchWeightLbs = useAgeOfBird
    ? ageValid
      ? catchDayWeightLbs(
          weightBandAround({
            dateKey: "1970-01-01",
            ageDays,
            midWeightLbs: weightFromAgeDays(ageDays, growthRate),
            midLabel: "Catch Day",
          }),
        )
      : null
    : catchDayWeightLbs(weightProjectionGroups[0]?.projections);

  function saveProjection(input: {
    weightLbs: number;
    method: "growth" | "feed";
    houseNumber?: number | null;
  }) {
    void appendSavedWeightProjection(farmId, {
      savedOn: farmTodayKey(timeZone),
      weightLbs: input.weightLbs,
      method: input.method,
      houseNumber: input.houseNumber ?? null,
    }).then(setSaved);
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top"]}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[styles.content, { paddingBottom: 40 }]}
        keyboardShouldPersistTaps="always"
        keyboardDismissMode="on-drag"
        {...appScrollProps}
      >
        <BackHeader
          backLabel="Farm"
          title="Weight Projection"
          subtitle={detail?.farm.farmName}
          accessibilityLabel="Back to farm"
          onBack={() =>
            router.replace({
              pathname: "/(tabs)/farms/[id]",
              params: { id: farmId },
            })
          }
        />

        {error ? (
          <Text style={{ color: colors.danger, marginBottom: 12 }}>{error}</Text>
        ) : null}

        {!detail ? (
          <Text style={{ color: colors.muted }}>This farm is not on the phone.</Text>
        ) : (
          <>
            <Card style={{ marginBottom: 12 }}>
              <Text style={{ fontSize: 16, fontWeight: "800", color: colors.text, marginBottom: 10 }}>
                Weight Projection - Growth Rate
              </Text>
              {!useAgeOfBird ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginBottom: 8 }}
                  contentContainerStyle={{ flexDirection: "row", alignItems: "center", paddingRight: 8 }}
                >
                  {houses.map((house) => (
                    <Chip
                      key={house.id}
                      label={`House ${house.houseNumber}`}
                      active={(selectedHouse?.id ?? "") === house.id}
                      onPress={() => setHouseId(house.id)}
                    />
                  ))}
                </ScrollView>
              ) : null}
              {houses.length === 0 ? (
                <Text style={{ color: colors.muted, marginBottom: 8 }}>This farm has no houses.</Text>
              ) : null}
              <WeightProjectionTile
                groups={weightProjectionGroups}
                growthRateLbsPerDay={growthRate}
                embedded
                useAgeOfBird={useAgeOfBird}
                onUseAgeOfBirdChange={setUseAgeOfBird}
                ageDaysText={ageDaysText}
                onAgeDaysChange={setAgeDaysText}
                onSaveGrowthRate={(rate) => {
                  try {
                    setEnteredRate(rate);
                    updateFarmGrowthRate(farmId, rate);
                    setDetailVersion((value) => value + 1);
                    setError(null);
                  } catch (e) {
                    setError(e instanceof Error ? e.message : "Could not save growth rate");
                  }
                }}
              />
              <PrimaryButton
                label="Save"
                onPress={() => {
                  if (growthCatchWeightLbs == null) return;
                  saveProjection({
                    weightLbs: growthCatchWeightLbs,
                    method: "growth",
                    houseNumber: useAgeOfBird ? null : (selectedHouse?.houseNumber ?? null),
                  });
                }}
                style={{ marginTop: 4, opacity: growthCatchWeightLbs == null ? 0.5 : 1 }}
              />
            </Card>

            <Card style={{ marginTop: 12 }}>
              <Text style={{ fontSize: 16, fontWeight: "800", color: colors.text, marginBottom: 10 }}>
                Weight Projection - Feed
              </Text>
              <WeightProjectionManualTile
                farms={[
                  {
                    id: detail.farm.id,
                    farmName: detail.farm.farmName,
                    currentHeadCount,
                  },
                ]}
                onSaveProjection={(weightLbs) => saveProjection({ weightLbs, method: "feed" })}
              />
            </Card>

            <SavedWeightProjectionList
              rows={saved}
              timeZone={timeZone}
              onDelete={(id) => {
                void deleteSavedWeightProjection(farmId, id).then(setSaved);
              }}
            />
          </>
        )}

      </ScrollView>
    </SafeAreaView>
  );
}
