/** Default consumption rate (lb/bird/day) on the manual weight tile. */
export const DEFAULT_CONSUMPTION_RATE = 0.45;

/** Default expected feed conversion on the manual weight tile. */
export const DEFAULT_EXPECTED_FEED_CONVERSION = 1.75;

export function resolveDefaultConsumptionRate(value?: number | null): number {
  if (value == null || !Number.isFinite(value) || value <= 0) return DEFAULT_CONSUMPTION_RATE;
  return value;
}

export function resolveDefaultEfc(value?: number | null): number {
  if (value == null || !Number.isFinite(value) || value <= 0) return DEFAULT_EXPECTED_FEED_CONVERSION;
  return value;
}

/**
 * Manual catch-weight projection from feed:
 *   still = CR × DTK
 *   FCPB = (TF − INV) / CHC
 *   projected = (FCPB + still) / EFC
 */
export function parseManualNumber(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return null;
  return n;
}

const COPY_PLACEHOLDER = "##";

function copyField(raw: string): string {
  const t = raw.trim();
  return t === "" ? COPY_PLACEHOLDER : t;
}

/** Custom WP clipboard text. One field per line. WP is catch-day weight only. */
export function formatManualWeightCopy(input: {
  catchWeightLbs: number | null;
  tf: string;
  inv: string;
  chc: string;
  cr: string;
  dtk: string;
  efc: string;
}): string {
  const wp =
    input.catchWeightLbs != null && Number.isFinite(input.catchWeightLbs)
      ? input.catchWeightLbs.toFixed(2)
      : COPY_PLACEHOLDER;
  return [
    `WP: ${wp}`,
    `TFD: ${copyField(input.tf)}`,
    `INV: ${copyField(input.inv)}`,
    `CHC: ${copyField(input.chc)}`,
    `CR: ${copyField(input.cr)}`,
    `DTK: ${copyField(input.dtk)}`,
    `EFC: ${copyField(input.efc)}`,
  ].join("\n");
}

export function manualProjectedWeightLbs(input: {
  totalFeedLbs: number;
  inventoryLbs: number;
  currentHeadCount: number;
  consumptionRateLbsPerBirdDay: number;
  daysToKill: number;
  expectedFeedConversion: number;
}): number | null {
  const {
    totalFeedLbs,
    inventoryLbs,
    currentHeadCount,
    consumptionRateLbsPerBirdDay,
    daysToKill,
    expectedFeedConversion,
  } = input;
  if (
    !Number.isFinite(totalFeedLbs) ||
    !Number.isFinite(inventoryLbs) ||
    !Number.isFinite(currentHeadCount) ||
    !Number.isFinite(consumptionRateLbsPerBirdDay) ||
    !Number.isFinite(daysToKill) ||
    !Number.isFinite(expectedFeedConversion)
  ) {
    return null;
  }
  if (currentHeadCount <= 0 || expectedFeedConversion <= 0) return null;
  if (totalFeedLbs < 0 || inventoryLbs < 0) return null;
  if (consumptionRateLbsPerBirdDay < 0 || daysToKill < 0) return null;
  const still = consumptionRateLbsPerBirdDay * daysToKill;
  const fcpb = (totalFeedLbs - inventoryLbs) / currentHeadCount;
  if (fcpb < 0) return null;
  return (fcpb + still) / expectedFeedConversion;
}

/** Feed consumed per bird: (TFD − INV) / CHC. */
export function manualFeedConsumedPerBird(input: {
  totalFeedLbs: number;
  inventoryLbs: number;
  currentHeadCount: number;
}): number | null {
  const { totalFeedLbs, inventoryLbs, currentHeadCount } = input;
  if (
    !Number.isFinite(totalFeedLbs) ||
    !Number.isFinite(inventoryLbs) ||
    !Number.isFinite(currentHeadCount)
  ) {
    return null;
  }
  if (currentHeadCount <= 0 || totalFeedLbs < 0 || inventoryLbs < 0) return null;
  const fcpb = (totalFeedLbs - inventoryLbs) / currentHeadCount;
  if (fcpb < 0) return null;
  return fcpb;
}

/** Pounds still to gain before catch: (CR × DTK) / EFC. */
export function manualWeightToGainLbs(input: {
  consumptionRateLbsPerBirdDay: number;
  daysToKill: number;
  expectedFeedConversion: number;
}): number | null {
  const { consumptionRateLbsPerBirdDay, daysToKill, expectedFeedConversion } = input;
  if (
    !Number.isFinite(consumptionRateLbsPerBirdDay) ||
    !Number.isFinite(daysToKill) ||
    !Number.isFinite(expectedFeedConversion)
  ) {
    return null;
  }
  if (consumptionRateLbsPerBirdDay < 0 || daysToKill < 0 || expectedFeedConversion <= 0) {
    return null;
  }
  return (consumptionRateLbsPerBirdDay * daysToKill) / expectedFeedConversion;
}
