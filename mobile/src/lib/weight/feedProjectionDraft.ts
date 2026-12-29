import AsyncStorage from "@react-native-async-storage/async-storage";

export type FeedProjectionDraft = {
  tf: string;
  inv: string;
  chc: string;
  cr: string;
  dtk: string;
  efc: string;
};

const KEY_PREFIX = "poultry.weightProjection.feed.";

export function feedProjectionDraftKey(farmId: string) {
  return `${KEY_PREFIX}${farmId}`;
}

function asField(value: unknown) {
  return typeof value === "string" ? value : "";
}

export function parseFeedProjectionDraft(raw: string | null | undefined): FeedProjectionDraft | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<FeedProjectionDraft> | null;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      tf: asField(parsed.tf),
      inv: asField(parsed.inv),
      chc: asField(parsed.chc),
      cr: asField(parsed.cr),
      dtk: asField(parsed.dtk),
      efc: asField(parsed.efc),
    };
  } catch {
    return null;
  }
}

export async function readFeedProjectionDraft(farmId: string): Promise<FeedProjectionDraft | null> {
  if (!farmId) return null;
  try {
    return parseFeedProjectionDraft(await AsyncStorage.getItem(feedProjectionDraftKey(farmId)));
  } catch {
    return null;
  }
}

export async function writeFeedProjectionDraft(farmId: string, draft: FeedProjectionDraft) {
  if (!farmId) return;
  try {
    await AsyncStorage.setItem(feedProjectionDraftKey(farmId), JSON.stringify(draft));
  } catch {
    // Keep the on-screen values for this visit if storage is unavailable.
  }
}

export async function clearFeedProjectionDraft(farmId: string) {
  if (!farmId) return;
  try {
    await AsyncStorage.removeItem(feedProjectionDraftKey(farmId));
  } catch {
    // The on-screen clear still applies for this visit.
  }
}
