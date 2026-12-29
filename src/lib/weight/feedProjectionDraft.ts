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

export function readFeedProjectionDraft(farmId: string): FeedProjectionDraft | null {
  if (!farmId || typeof window === "undefined") return null;
  try {
    return parseFeedProjectionDraft(window.localStorage.getItem(feedProjectionDraftKey(farmId)));
  } catch {
    return null;
  }
}

export function writeFeedProjectionDraft(farmId: string, draft: FeedProjectionDraft) {
  if (!farmId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(feedProjectionDraftKey(farmId), JSON.stringify(draft));
  } catch {
    // Private mode can block storage. The on-screen values still stay for this visit.
  }
}

export function clearFeedProjectionDraft(farmId: string) {
  if (!farmId || typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(feedProjectionDraftKey(farmId));
  } catch {
    // The on-screen clear still applies for this visit.
  }
}
