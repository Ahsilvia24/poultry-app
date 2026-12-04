import type { OfflineFormWrite, OfflineFormWriteAction } from "@/lib/offline/types";

export function formDataToParts(formData: FormData) {
  const counts = new Map<string, number>();
  for (const [key] of formData.entries()) {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const fields: Record<string, string> = {};
  const listFields: Record<string, string[]> = {};
  for (const [key, value] of formData.entries()) {
    const text = String(value);
    if ((counts.get(key) ?? 0) > 1) {
      listFields[key] = [...(listFields[key] ?? []), text];
    } else {
      fields[key] = text;
    }
  }
  return { fields, listFields };
}

export function writeToFormData(write: OfflineFormWrite): FormData {
  const formData = new FormData();
  for (const [key, value] of Object.entries(write.fields ?? {})) {
    formData.set(key, value);
  }
  for (const [key, values] of Object.entries(write.listFields ?? {})) {
    for (const value of values) formData.append(key, value);
  }
  return formData;
}

export function localRecordId() {
  return `local-${crypto.randomUUID()}`;
}

export function localCreatedHouseId(farmId: string, houseNumber: number) {
  return `${farmId}-h-${houseNumber}`;
}

export function localCreatedHouseFlockId(flockId: string, houseId: string) {
  return `${flockId}-hf-${houseId}`;
}

export function localCreatedFlockId(farmId: string, flockNumber: string) {
  const slug = flockNumber.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${farmId}-flock-${slug || "1"}`;
}

export function nextLocalFlockId(
  existingIds: ReadonlySet<string>,
  farmId: string,
  flockNumber: string,
  placementDate?: string | null,
) {
  const farmSlug = farmId.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "farm";
  const flockSlug = flockNumber.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "1";
  const dateSlug = (placementDate ?? "").slice(0, 10).replace(/[^0-9]+/g, "");
  const base = dateSlug
    ? `local-flock-${farmSlug}-${flockSlug}-${dateSlug}`
    : `local-flock-${farmSlug}-${flockSlug}`;
  if (!existingIds.has(base)) return base;
  let suffix = 2;
  while (existingIds.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

export function nextLocalHouseFlockId(
  existingIds: ReadonlySet<string>,
  flockId: string,
  houseId: string,
) {
  const base = localCreatedHouseFlockId(flockId, houseId);
  if (!existingIds.has(base)) return base;
  let suffix = 2;
  while (existingIds.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

export function localImportFarmId(key: string) {
  const slug = key.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `local-import-${slug || "farm"}`;
}

export function isLocalRecordId(id: string | undefined) {
  return Boolean(id?.startsWith("local-"));
}

export function formWrite(
  action: OfflineFormWriteAction,
  options: Omit<OfflineFormWrite, "action"> = {},
): OfflineFormWrite {
  return { action, ...options };
}
