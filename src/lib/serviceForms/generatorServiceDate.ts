type ServicedFields = { generatorServicedOk?: string; generatorServiceDate?: string };

type SavedChecklist = { formDate: string | null; createdAt: string; payload: unknown };

export function isDateKey(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** The service date on a prebrood checklist, or "" when none was picked. */
export function checklistGeneratorServiceDate(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const form = payload as ServicedFields;
  if (form.generatorServicedOk !== "yes") return "";
  return isDateKey(form.generatorServiceDate) ? form.generatorServiceDate : "";
}

/**
 * The farm's generator service date. Farms that have not picked one since the
 * date moved onto the farm use their newest prebrood checklist that has one.
 */
export function farmGeneratorServiceDate(input: {
  saved: string | null | undefined;
  draft?: unknown;
  prebroods: SavedChecklist[];
}): string {
  if (isDateKey(input.saved)) return input.saved;
  const fromDraft = checklistGeneratorServiceDate(input.draft);
  if (fromDraft) return fromDraft;
  const newestFirst = [...input.prebroods].sort(
    (a, b) =>
      (b.formDate ?? "").localeCompare(a.formDate ?? "") || b.createdAt.localeCompare(a.createdAt),
  );
  for (const row of newestFirst) {
    const date = checklistGeneratorServiceDate(row.payload);
    if (date) return date;
  }
  return "";
}

/** Put the farm's date on a checklist that has not been completed yet. */
export function withFarmGeneratorServiceDate<T extends ServicedFields>(form: T, farmDate: string): T {
  return { ...form, generatorServiceDate: form.generatorServicedOk === "yes" ? farmDate : "" };
}
