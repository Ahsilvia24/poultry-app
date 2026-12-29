import AsyncStorage from "@react-native-async-storage/async-storage";

export type SavedWeightProjectionMethod = "growth" | "feed";

export type SavedWeightProjection = {
  id: string;
  savedAt: string;
  /** Farm-calendar date the projection was saved, `yyyy-MM-dd`. */
  savedOn: string;
  weightLbs: number;
  method: SavedWeightProjectionMethod;
  houseNumber: number | null;
};

const KEY_PREFIX = "poultry.weightProjection.saved.";
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function savedWeightProjectionsKey(farmId: string) {
  return `${KEY_PREFIX}${farmId}`;
}

export function catchDayWeightLbs(
  projections: Array<{ key?: string; weightLbs: number }> | null | undefined,
): number | null {
  const row = projections?.find((item) => item.key === "catch");
  if (!row || !Number.isFinite(row.weightLbs) || row.weightLbs <= 0) return null;
  return Math.round(row.weightLbs * 100) / 100;
}

function asMethod(value: unknown): SavedWeightProjectionMethod | null {
  return value === "growth" || value === "feed" ? value : null;
}

function asSaved(value: unknown): SavedWeightProjection | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<SavedWeightProjection>;
  const method = asMethod(row.method);
  const weightLbs = typeof row.weightLbs === "number" ? row.weightLbs : Number(row.weightLbs);
  if (
    typeof row.id !== "string" ||
    !row.id ||
    typeof row.savedAt !== "string" ||
    !row.savedAt ||
    typeof row.savedOn !== "string" ||
    !DATE_KEY.test(row.savedOn) ||
    !method ||
    !Number.isFinite(weightLbs) ||
    weightLbs <= 0
  ) {
    return null;
  }
  const houseNumber =
    typeof row.houseNumber === "number" && Number.isFinite(row.houseNumber)
      ? row.houseNumber
      : null;
  return {
    id: row.id,
    savedAt: row.savedAt,
    savedOn: row.savedOn,
    weightLbs: Math.round(weightLbs * 100) / 100,
    method,
    houseNumber,
  };
}

export function parseSavedWeightProjections(raw: string | null | undefined): SavedWeightProjection[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(asSaved)
      .filter((row): row is SavedWeightProjection => row != null)
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return [];
  }
}

export async function readSavedWeightProjections(farmId: string): Promise<SavedWeightProjection[]> {
  if (!farmId) return [];
  try {
    return parseSavedWeightProjections(await AsyncStorage.getItem(savedWeightProjectionsKey(farmId)));
  } catch {
    return [];
  }
}

export async function writeSavedWeightProjections(farmId: string, rows: SavedWeightProjection[]) {
  if (!farmId) return;
  try {
    await AsyncStorage.setItem(savedWeightProjectionsKey(farmId), JSON.stringify(rows));
  } catch {
    // Keep the on-screen list for this visit if storage is unavailable.
  }
}

export async function appendSavedWeightProjection(
  farmId: string,
  input: {
    savedOn: string;
    weightLbs: number;
    method: SavedWeightProjectionMethod;
    houseNumber?: number | null;
    savedAt?: string;
    id?: string;
  },
): Promise<SavedWeightProjection[]> {
  const weightLbs = Math.round(input.weightLbs * 100) / 100;
  const current = await readSavedWeightProjections(farmId);
  if (!farmId || !DATE_KEY.test(input.savedOn) || !Number.isFinite(weightLbs) || weightLbs <= 0) {
    return current;
  }
  const row: SavedWeightProjection = {
    id: input.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    savedAt: input.savedAt ?? new Date().toISOString(),
    savedOn: input.savedOn,
    weightLbs,
    method: input.method,
    houseNumber: input.houseNumber ?? null,
  };
  const next = [row, ...current.filter((item) => item.id !== row.id)];
  await writeSavedWeightProjections(farmId, next);
  return next;
}

export async function deleteSavedWeightProjection(
  farmId: string,
  id: string,
): Promise<SavedWeightProjection[]> {
  const next = (await readSavedWeightProjections(farmId)).filter((row) => row.id !== id);
  await writeSavedWeightProjections(farmId, next);
  return next;
}

export function savedWeightProjectionMethodLabel(method: SavedWeightProjectionMethod) {
  return method === "feed" ? "Feed" : "Growth Rate";
}
