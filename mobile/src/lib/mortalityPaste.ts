function appTodayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function calendarDaysBetween(fromKey: string, toKey: string): number {
  const [fy, fm, fd] = fromKey.split("-").map(Number);
  const [ty, tm, td] = toKey.split("-").map(Number);
  const from = Date.UTC(fy!, (fm ?? 1) - 1, fd ?? 1);
  const to = Date.UTC(ty!, (tm ?? 1) - 1, td ?? 1);
  return Math.round((to - from) / 86_400_000);
}

function addCalendarDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  const next = new Date(Date.UTC(y, m - 1, d + days));
  const yy = next.getUTCFullYear();
  const mm = String(next.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(next.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}


export type PastedHouseCount = {
  houseNumber: number;
  /** Full day's loss stored in the Mort column. Culls are not added on top. */
  count: number;
  /** Null when the paste did not include a cull count. */
  cullCount: number | null;
  line: number;
};

export type PastedFarmBlock = {
  farmName: string;
  houses: PastedHouseCount[];
  line: number;
};

export type PastedMortalityDay = {
  dateKey: string;
  rawDate: string;
  line: number;
  farms: PastedFarmBlock[];
};

export type MortalityPasteParse = {
  days: PastedMortalityDay[];
  undatedHouses: PastedHouseCount[];
  /** Farm named above an undated list. Kept so the farm match still runs once a date is picked. */
  undatedFarmName: string;
  needsDate: boolean;
  errors: string[];
  warnings: string[];
};

export type PasteHouseSnapshot = {
  houseFlockId: string;
  houseNumber: number;
  placementDate: string;
  placedBirdCount: number;
  existingEntries: Array<{
    mortalityDate: string;
    dailyMortalityCount: number;
    cullCount: number;
  }>;
};

export type PasteFarmSnapshot = {
  id: string;
  farmName: string;
  houses: PasteHouseSnapshot[];
  catchDateKey?: string | null;
};

export type PasteQcStatus = "new" | "same" | "overwrite" | "blocked";

export type PasteQcRow = {
  dateKey: string;
  houseNumber: number;
  houseFlockId: string | null;
  age: number | null;
  currentCount: number | null;
  pastedCount: number;
  currentCulls: number;
  pastedCulls: number | null;
  status: PasteQcStatus;
  note: string;
};

export type PasteFarmRef = {
  id: string;
  farmName: string;
  growerName?: string | null;
  farmNumber?: string | null;
};

export type PasteFarmMatchKind = "exact" | "alias" | "shorthand" | "ambiguous" | "none" | "manual";

export type PasteFarmResolution = {
  pasteName: string;
  kind: PasteFarmMatchKind;
  farmId: string | null;
  farmName: string | null;
  candidates: Array<{ id: string; farmName: string }>;
  needsConfirm: boolean;
};

export type MortalityPasteQc = {
  farmNameInPaste: string | null;
  matchedFarmId: string | null;
  matchedFarmName: string | null;
  farmResolutions: PasteFarmResolution[];
  farmMapNeedsConfirm: boolean;
  rows: PasteQcRow[];
  errors: string[];
  warnings: string[];
  applyCount: number;
  overwriteCount: number;
  canApply: boolean;
};

const DATE_MDY = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/;
const DATE_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
/** "House 1", "Hse 1", "H1", "H#1" */
const HOUSE_PREFIX = /^(?:house|hse|hs|h)\s*#?\s*(?=\d)/i;
const HOUSE_COUNT = /^(\d{1,2})\s*[-–—:]\s*([\d,]+)$/;
/** "Dec 30", "Dec. 30th", "December 30, 2026" */
const DATE_MONTH_NAME =
  /^(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s*(\d{1,2})(?:st|nd|rd|th)?(?:(?:\s*,\s*|\s+)(\d{4})|\s*,\s*(\d{2}))?\s*[,:]?$/i;
const MONTH_KEYS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const HOUSE_PAIR_START = /^(?:(?:house|hse|hs|h)\s*#?\s*)?\d{1,2}\s*[-–—:]\s*\d/i;
/** A comma separates houses only when another "house-count" follows, so "1-1,158" stays one count. */
const HOUSE_PAIR_COMMA = /\s*,\s*(?=(?:(?:house|hse|hs|h)\s*#?\s*)?\d{1,2}\s*[-–—:]\s*\d)/i;
const GROUPED_COUNT = /^(?:\d+|\d{1,3}(?:,\d{3})+)$/;

export function normalizeFarmName(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function compactFarmKey(name: string) {
  return name.toUpperCase().replace(/[^A-Z0-9]+/g, "");
}

const FARM_NOISE = /\b(FARMS?|LLC|INC|INCORPORATED|CO|COMPANY|POULTRY|BROILERS?)\b/g;

function coreFarmKey(name: string) {
  const stripped = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(FARM_NOISE, " ")
    .replace(/\s+/g, " ")
    .trim();
  return compactFarmKey(stripped || name);
}

function farmTokens(name: string) {
  return name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

function farmInitials(name: string) {
  return farmTokens(name)
    .filter((token) => !/^(FARMS?|LLC|INC|CO|COMPANY|POULTRY|BROILERS?)$/.test(token))
    .map((token) => token[0] ?? "")
    .join("");
}

function farmLabels(farm: PasteFarmRef) {
  return [farm.farmName, farm.growerName ?? "", farm.farmNumber ?? ""].filter((value) => value.trim());
}

function uniqueFarms(farms: PasteFarmRef[]) {
  const seen = new Set<string>();
  return farms.filter((farm) => {
    if (seen.has(farm.id)) return false;
    seen.add(farm.id);
    return true;
  });
}

/**
 * Trace a pasted farm label — including shorthand — to the farms on this phone.
 * Ambiguous shorthand stays unresolved until the tech picks the farm.
 */
export function resolvePasteFarmName(
  pasteName: string,
  farms: PasteFarmRef[],
  farmMaps: Record<string, string> = {},
): PasteFarmResolution {
  const trimmed = pasteName.trim();
  const mappedId = farmMaps[normalizeFarmName(trimmed)] ?? farmMaps[trimmed];
  if (mappedId) {
    const mapped = farms.find((farm) => farm.id === mappedId);
    if (mapped) {
      return {
        pasteName: trimmed,
        kind: "manual",
        farmId: mapped.id,
        farmName: mapped.farmName,
        candidates: [{ id: mapped.id, farmName: mapped.farmName }],
        needsConfirm: false,
      };
    }
  }

  const pasteKey = compactFarmKey(trimmed);
  const pasteCore = coreFarmKey(trimmed);
  const pasteNorm = normalizeFarmName(trimmed);
  if (!pasteKey) {
    return {
      pasteName: trimmed,
      kind: "none",
      farmId: null,
      farmName: null,
      candidates: [],
      needsConfirm: true,
    };
  }

  const tiers: Array<{ kind: PasteFarmMatchKind; farms: PasteFarmRef[] }> = [
    {
      kind: "exact",
      farms: farms.filter((farm) =>
        farmLabels(farm).some((label) => normalizeFarmName(label) === pasteNorm),
      ),
    },
    {
      kind: "exact",
      farms: farms.filter((farm) =>
        farmLabels(farm).some((label) => compactFarmKey(label) === pasteKey),
      ),
    },
    {
      kind: "shorthand",
      farms: farms.filter((farm) =>
        farmLabels(farm).some((label) => coreFarmKey(label) === pasteCore && pasteCore.length >= 3),
      ),
    },
    {
      kind: "shorthand",
      farms: farms.filter((farm) => {
        if (pasteKey.length < 3) return false;
        return farmLabels(farm).some((label) => {
          const compact = compactFarmKey(label);
          const core = coreFarmKey(label);
          return compact.startsWith(pasteKey) || core.startsWith(pasteKey);
        });
      }),
    },
    {
      kind: "shorthand",
      farms: farms.filter((farm) => pasteKey.length >= 2 && farmInitials(farm.farmName) === pasteKey),
    },
    {
      kind: "shorthand",
      farms: farms.filter((farm) => {
        if (pasteKey.length < 4) return false;
        return farmLabels(farm).some((label) => compactFarmKey(label).includes(pasteKey));
      }),
    },
  ];

  for (const tier of tiers) {
    const hits = uniqueFarms(tier.farms);
    if (hits.length === 1) {
      const farm = hits[0]!;
      const exact = normalizeFarmName(farm.farmName) === pasteNorm;
      return {
        pasteName: trimmed,
        kind: exact ? "exact" : tier.kind === "exact" ? "shorthand" : tier.kind,
        farmId: farm.id,
        farmName: farm.farmName,
        candidates: [{ id: farm.id, farmName: farm.farmName }],
        needsConfirm: !exact,
      };
    }
    if (hits.length > 1) {
      return {
        pasteName: trimmed,
        kind: "ambiguous",
        farmId: null,
        farmName: null,
        candidates: hits.map((farm) => ({ id: farm.id, farmName: farm.farmName })),
        needsConfirm: true,
      };
    }
  }

  return {
    pasteName: trimmed,
    kind: "none",
    farmId: null,
    farmName: null,
    candidates: farms.map((farm) => ({ id: farm.id, farmName: farm.farmName })),
    needsConfirm: true,
  };
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function stripWeekdayPrefix(raw: string): { text: string; weekday: number | null } {
  const match = raw.trim().match(/^(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b[,\s]+(.+)$/i);
  if (!match) return { text: raw.trim(), weekday: null };
  return { text: match[2]!.trim(), weekday: WEEKDAYS.indexOf(match[1]!.toLowerCase()) };
}

function weekdayForDateKey(dateKey: string) {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)).getUTCDay();
}

export function parseMortalityPasteDate(raw: string): string | null {
  const text = stripWeekdayPrefix(raw).text;
  const iso = text.match(DATE_ISO);
  if (iso) {
    const key = `${iso[1]}-${iso[2]}-${iso[3]}`;
    return isRealDateKey(key) ? key : null;
  }
  const named = parseMonthNameDate(text);
  if (named) return named.year == null ? null : realDateKey(named.year, named.month, named.day);
  const mdy = text.match(DATE_MDY);
  if (!mdy) return null;
  const month = Number(mdy[1]);
  const day = Number(mdy[2]);
  const yearRaw = Number(mdy[3]);
  const year = mdy[3]!.length === 2 ? (yearRaw >= 70 ? 1900 + yearRaw : 2000 + yearRaw) : yearRaw;
  return realDateKey(year, month, day);
}

function parseMonthNameDate(text: string): { year: number | null; month: number; day: number } | null {
  const match = text.match(DATE_MONTH_NAME);
  if (!match) return null;
  return {
    year: match[3] ? Number(match[3]) : match[4] ? 2000 + Number(match[4]) : null,
    month: MONTH_KEYS.indexOf(match[1]!.slice(0, 3).toLowerCase()) + 1,
    day: Number(match[2]),
  };
}

/**
 * "Dec 30" on its latest calendar day up to today. Losses are never reported ahead,
 * so a December date pasted in January belongs to last year.
 */
function resolveYearlessPasteDate(raw: string, asOfDateKey: string): string | null {
  const named = parseMonthNameDate(stripWeekdayPrefix(raw).text);
  if (!named || named.year != null) return null;
  const thisYear = Number(asOfDateKey.slice(0, 4));
  for (const year of [thisYear, thisYear - 1]) {
    const key = realDateKey(year, named.month, named.day);
    if (key && key <= asOfDateKey) return key;
  }
  return null;
}

function realDateKey(year: number, month: number, day: number): string | null {
  const key = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isRealDateKey(key) ? key : null;
}

function isRealDateKey(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  if (!y || !m || !d) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function parseCount(raw: string): number | null {
  const n = Number(raw.replace(/,/g, "").trim());
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) return null;
  return n;
}

function currentFarm(day: PastedMortalityDay | null): PastedFarmBlock | null {
  if (!day || day.farms.length === 0) return null;
  return day.farms[day.farms.length - 1] ?? null;
}

type ColumnOrder = "dead-cull" | "cull-dead" | "loss-only";

function collapsePasteWhitespace(raw: string) {
  return raw.replace(/[\u00a0\u1680\u2000-\u200b\u202f\u205f\u3000]/g, " ").replace(/[ \t]+/g, " ").trim();
}

function headerOrder(line: string): ColumnOrder | "header" | null {
  // House counts contain digits. Stripping those digits would turn "House 1. 98" into a header.
  if (/\d/.test(line)) return null;
  const normalized = line.toLowerCase().replace(/[^a-z#]+/g, " ").trim();
  if (!normalized) return null;
  if (/^(h|hs|hse|house|no|num|number|#)+$/.test(normalized.replace(/\s+/g, ""))) return "header";
  const hasDead = /\b(dead|mort|mortality|d)\b/.test(normalized);
  const hasCull = /\b(culls?|c)\b/.test(normalized);
  if (hasDead && hasCull) {
    return normalized.indexOf("cull") >= 0 && normalized.indexOf("dead") >= 0
      ? normalized.indexOf("cull") < normalized.indexOf("dead")
        ? "cull-dead"
        : "dead-cull"
      : normalized.trim().startsWith("c")
        ? "cull-dead"
        : "dead-cull";
  }
  if (/^(h ?#|house|dead|cull|mort)/.test(normalized) && !/\d/.test(line)) return "header";
  return null;
}

function mortAndCull(total: number, cull: number) {
  return { count: total, cullCount: cull };
}

function parseHouseLine(
  rawLine: string,
  order: ColumnOrder,
): { houseNumber: number; count: number; cullCount: number | null; checksumError?: string } | null {
  const prefixed = HOUSE_PREFIX.test(rawLine);
  const line = rawLine.replace(HOUSE_PREFIX, "");
  const slash = prefixed && line.match(
    /^(\d{1,2})\s*[-–—:]\s*([\d,]+)\s*\/\s*([\d,]+)(?:\s*=\s*([\d,]+))?$/,
  );
  if (slash) {
    const houseNumber = Number(slash[1]);
    const first = parseCount(slash[2] ?? "");
    const second = parseCount(slash[3] ?? "");
    const total = slash[4] != null ? parseCount(slash[4]) : first != null && second != null ? first + second : null;
    if (first == null || second == null || total == null) return null;
    if (first + second !== total) {
      return {
        houseNumber,
        count: total,
        cullCount: order === "dead-cull" ? second : first,
        checksumError: `House ${houseNumber}: ${first}+${second} does not equal ${total}.`,
      };
    }
    // C/D lists store the total after =. Dead is only used to check C + D.
    const cull = order === "dead-cull" ? second : first;
    return { houseNumber, ...mortAndCull(total, cull) };
  }

  const match = line.match(/^(\d{1,2})[.:]?\s+([\d,]+)(?:\s+([\d,]+))?$/);
  const dashed = line.match(HOUSE_COUNT);
  if (match) {
    const houseNumber = Number(match[1]);
    const first = parseCount(match[2] ?? "");
    const second = match[3] != null ? parseCount(match[3]) : null;
    if (first == null) return null;
    if (second == null) return { houseNumber, count: first, cullCount: null };
    // Dead/Cull tables: Dead is already the Mort total. Culls stay in the Culls column.
    if (order === "cull-dead") return { houseNumber, ...mortAndCull(first + second, first) };
    return { houseNumber, ...mortAndCull(first, second) };
  }
  if (dashed) {
    const houseNumber = Number(dashed[1]);
    const count = parseCount(dashed[2] ?? "");
    if (count == null) return null;
    return { houseNumber, count, cullCount: null };
  }
  return null;
}

/** Split "1-27, 2-28, 3-29" into its houses. Null when the line is not a comma list. */
function parseHouseList(line: string): Array<{ text: string; house: { houseNumber: number; count: number; cullCount: null } | null }> | null {
  if (!HOUSE_PAIR_START.test(line)) return null;
  const parts = line.replace(/[\s,.]+$/, "").split(HOUSE_PAIR_COMMA);
  if (parts.length < 2) return null;
  return parts.map((text) => {
    const pair = text.replace(HOUSE_PREFIX, "").match(HOUSE_COUNT);
    const count = pair && GROUPED_COUNT.test(pair[2]!) ? parseCount(pair[2]!) : null;
    return {
      text,
      house: pair && count != null ? { houseNumber: Number(pair[1]), count, cullCount: null } : null,
    };
  });
}

function pushHouse(
  houses: PastedHouseCount[],
  parsed: { houseNumber: number; count: number; cullCount: number | null; checksumError?: string },
  lineNo: number,
  errors: string[],
) {
  if (!(parsed.houseNumber >= 1 && parsed.houseNumber <= 40)) {
    errors.push(`Line ${lineNo}: house ${parsed.houseNumber} is out of range.`);
    return;
  }
  if (parsed.checksumError) errors.push(`Line ${lineNo}: ${parsed.checksumError}`);
  houses.push({
    houseNumber: parsed.houseNumber,
    count: parsed.count,
    cullCount: parsed.cullCount,
    line: lineNo,
  });
}

/**
 * Parse grower/office mortality text in the dated and house-list formats.
 * `asOfDateKey` is today on the farm calendar. It picks the year for a date like "Dec 30".
 */
export function parseMortalityPaste(text: string, asOfDateKey: string = appTodayKey()): MortalityPasteParse {
  const errors: string[] = [];
  const warnings: string[] = [];
  const days: PastedMortalityDay[] = [];
  const undatedHouses: PastedHouseCount[] = [];
  const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");

  let day: PastedMortalityDay | null = null;
  let order: ColumnOrder = "dead-cull";
  let sawHeader = false;
  /** Farm written above the date. Covers every later day that does not name a farm. */
  let leadingFarm: { name: string; line: number } | null = null;
  let sawFullDate = false;

  function housesForCurrentDay(lineNo: number) {
    if (!day) return undatedHouses;
    let farm = currentFarm(day);
    if (!farm) {
      farm = { farmName: leadingFarm?.name ?? "", houses: [], line: leadingFarm?.line ?? lineNo };
      day.farms.push(farm);
    }
    return farm.houses;
  }

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const raw = lines[i] ?? "";
    const line = collapsePasteWhitespace(raw);
    if (!line) continue;

    const header = headerOrder(line);
    if (header) {
      if (header === "dead-cull" || header === "cull-dead") {
        order = header;
        sawHeader = true;
      }
      continue;
    }

    const fullDateKey = parseMortalityPasteDate(line);
    if (fullDateKey) sawFullDate = true;
    // Next to a full date, text like "May 2" is a farm name.
    const nextLine = lines.slice(i + 1).map(collapsePasteWhitespace).find(Boolean) ?? "";
    const dateKey =
      fullDateKey ??
      (sawFullDate || parseMortalityPasteDate(nextLine) ? null : resolveYearlessPasteDate(line, asOfDateKey));
    if (dateKey) {
      const weekday = stripWeekdayPrefix(line).weekday;
      if (weekday != null && weekdayForDateKey(dateKey) !== weekday) {
        errors.push(
          `Line ${lineNo}: ${line} does not match the calendar weekday for ${formatPasteDate(dateKey)}.`,
        );
      }
      // A farm name with no counts right before a new date heads that date, not the previous one.
      const trailing = currentFarm(day);
      if (day && trailing && trailing.farmName && trailing.houses.length === 0 && day.farms.length > 1) {
        day.farms.pop();
        leadingFarm = { name: trailing.farmName, line: trailing.line };
      }
      day = { dateKey, rawDate: line, line: lineNo, farms: [] };
      days.push(day);
      continue;
    }

    const list = parseHouseList(line);
    if (list) {
      const houses = housesForCurrentDay(lineNo);
      for (const { text: part, house } of list) {
        if (house) pushHouse(houses, house, lineNo, errors);
        else errors.push(`Line ${lineNo}: "${part}" is not one house and its count.`);
      }
      continue;
    }

    const slashLine =
      HOUSE_PREFIX.test(line) && /\d{1,2}\s*[-–—:]\s*[\d,]+\s*\/\s*[\d,]+/.test(line);
    const lineOrder = sawHeader ? order : slashLine ? "cull-dead" : "dead-cull";
    const house = parseHouseLine(line, lineOrder);
    if (house) {
      if (!sawHeader && house.cullCount != null) {
        warnings.push(
          slashLine
            ? `Line ${lineNo}: no C/D header, so the first count is treated as Cull and the second as Dead.`
            : `Line ${lineNo}: no Dead/Cull header, so the first count is treated as Mort and the second as Cull.`,
        );
      }
      pushHouse(housesForCurrentDay(lineNo), house, lineNo, errors);
      continue;
    }

    if (!day) {
      const couldBeFarm =
        /[a-z]/i.test(line) && !HOUSE_PREFIX.test(line) && !/^\d{1,2}[/-]\d/.test(line);
      if (couldBeFarm && !leadingFarm && undatedHouses.length === 0) {
        leadingFarm = { name: line, line: lineNo };
        continue;
      }
      errors.push(`Line ${lineNo}: "${line}" is not a date or house count.`);
      continue;
    }

    const farm = currentFarm(day);
    if (farm && farm.houses.length === 0 && farm.farmName) {
      errors.push(`Line ${lineNo}: unexpected text "${line}" after farm name ${farm.farmName}.`);
      continue;
    }
    day.farms.push({ farmName: line.replace(/\s+/g, " "), houses: [], line: lineNo });
  }

  if (undatedHouses.length > 0 && days.length > 0) {
    errors.push("This paste mixes dated days with house counts that have no date.");
  }

  if (days.length === 0 && undatedHouses.length === 0 && errors.length === 0) {
    errors.push("No mortality counts were found.");
  }

  const seenUndated = new Map<number, number>();
  for (const house of undatedHouses) {
    const prev = seenUndated.get(house.houseNumber);
    if (prev != null) {
      errors.push(`House ${house.houseNumber} is listed twice (lines ${prev} and ${house.line}).`);
    } else {
      seenUndated.set(house.houseNumber, house.line);
    }
  }

  const seenDates = new Map<string, number>();
  for (const block of days) {
    const first = seenDates.get(block.dateKey);
    if (first != null) {
      errors.push(`Date ${block.rawDate} appears more than once (lines ${first} and ${block.line}).`);
    } else {
      seenDates.set(block.dateKey, block.line);
    }
    if (block.farms.length === 0) {
      errors.push(`Line ${block.line}: ${block.rawDate} has no farm or house counts.`);
    }
    for (const farm of block.farms) {
      if (farm.houses.length === 0) {
        errors.push(
          `Line ${farm.line}: ${farm.farmName || "farm"} on ${block.rawDate} has no house counts.`,
        );
      }
      const seenHouses = new Map<number, number>();
      for (const house of farm.houses) {
        const prev = seenHouses.get(house.houseNumber);
        if (prev != null) {
          errors.push(
            `House ${house.houseNumber} is listed twice on ${block.rawDate} (lines ${prev} and ${house.line}).`,
          );
        } else {
          seenHouses.set(house.houseNumber, house.line);
        }
      }
    }
    const seenFarms = new Map<string, number>();
    for (const farm of block.farms) {
      const key = normalizeFarmName(farm.farmName) || "(unnamed)";
      const prev = seenFarms.get(key);
      if (prev != null) {
        errors.push(
          `${farm.farmName || "Unnamed farm"} is listed twice on ${block.rawDate} (lines ${prev} and ${farm.line}).`,
        );
      } else {
        seenFarms.set(key, farm.line);
      }
    }
  }

  const uniqueDates = [...new Set(days.map((d) => d.dateKey))].sort();
  for (let i = 1; i < uniqueDates.length; i++) {
    const prev = uniqueDates[i - 1]!;
    const next = uniqueDates[i]!;
    const gap = calendarDaysBetween(prev, next);
    if (gap > 1) {
      warnings.push(
        `${formatPasteDate(addCalendarDays(prev, 1))} through ${formatPasteDate(addCalendarDays(next, -1))} ${
          gap === 2 ? "is" : "are"
        } missing between pasted days.`,
      );
    }
  }

  return {
    days,
    undatedHouses,
    undatedFarmName: undatedHouses.length > 0 ? (leadingFarm?.name ?? "") : "",
    needsDate: undatedHouses.length > 0 && days.length === 0,
    errors,
    warnings,
  };
}

export function assignUndatedPasteDate(parse: MortalityPasteParse, dateKey: string): MortalityPasteParse {
  if (!parse.needsDate || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return parse;
  return {
    ...parse,
    needsDate: false,
    days: [
      {
        dateKey,
        rawDate: formatPasteDate(dateKey),
        line: 0,
        farms: [{ farmName: parse.undatedFarmName, houses: parse.undatedHouses, line: 0 }],
      },
    ],
  };
}

export function formatPasteDate(dateKey: string) {
  const [y, m, d] = dateKey.split("-").map(Number);
  if (!y || !m || !d) return dateKey;
  return `${m}/${d}/${String(y).slice(2)}`;
}

function existingByDate(house: PasteHouseSnapshot) {
  const map = new Map<string, { dailyMortalityCount: number; cullCount: number }>();
  for (const entry of house.existingEntries) {
    const key = entry.mortalityDate.slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || map.has(key)) continue;
    map.set(key, {
      dailyMortalityCount: entry.dailyMortalityCount,
      cullCount: entry.cullCount,
    });
  }
  return map;
}

function remainingWouldBreak(
  house: PasteHouseSnapshot,
  overlays: Map<string, number>,
): string | null {
  const counts = new Map<string, number>();
  for (const [date, entry] of existingByDate(house)) {
    counts.set(date, entry.dailyMortalityCount);
  }
  for (const [date, count] of overlays) counts.set(date, count);
  const dates = [...counts.keys()].sort();
  let remaining = house.placedBirdCount;
  for (const date of dates) {
    const loss = counts.get(date) ?? 0;
    if (loss > remaining) {
      return `House ${house.houseNumber} on ${formatPasteDate(date)} would exceed remaining birds (${remaining}).`;
    }
    remaining -= loss;
  }
  return null;
}

function namedPasteFarms(parse: MortalityPasteParse) {
  return [
    ...new Set(
      parse.days.flatMap((day) => day.farms.map((farm) => farm.farmName).filter(Boolean)),
    ),
  ];
}

export function buildMortalityPasteQc(input: {
  parse: MortalityPasteParse;
  selectedFarm: PasteFarmSnapshot;
  farms: PasteFarmRef[];
  asOfDateKey: string;
  farmMaps?: Record<string, string>;
  pasteDateKey?: string | null;
}): MortalityPasteQc {
  const parse =
    input.parse.needsDate && input.pasteDateKey
      ? assignUndatedPasteDate(input.parse, input.pasteDateKey)
      : input.parse;
  const errors = [...parse.errors];
  const warnings = [...parse.warnings];
  if (parse.needsDate) {
    errors.push("This paste has no date. Pick the day these counts belong to before applying.");
  }
  const farmMaps = input.farmMaps ?? {};
  const namedFarms = namedPasteFarms(parse);
  const farmResolutions = namedFarms.map((name) =>
    resolvePasteFarmName(name, input.farms, farmMaps),
  );
  const farmNameInPaste =
    namedFarms.length === 1 ? namedFarms[0]! : namedFarms.length > 1 ? namedFarms.join(", ") : null;

  const blocks: Array<{ day: PastedMortalityDay; farm: PastedFarmBlock }> = [];
  for (const day of parse.days) {
    for (const farm of day.farms) {
      if (!farm.farmName) {
        blocks.push({ day, farm });
        continue;
      }
      const resolution = farmResolutions.find((row) => row.pasteName === farm.farmName);
      if (resolution?.farmId === input.selectedFarm.id) blocks.push({ day, farm });
    }
  }

  const selectedResolutions = farmResolutions.filter((row) => row.farmId === input.selectedFarm.id);
  const otherResolutions = farmResolutions.filter(
    (row) => row.farmId && row.farmId !== input.selectedFarm.id,
  );
  const unresolved = farmResolutions.filter((row) => !row.farmId);

  let matchedFarmId: string | null = input.selectedFarm.id;
  let matchedFarmName: string | null = input.selectedFarm.farmName;

  for (const row of unresolved) {
    if (row.kind === "ambiguous") {
      errors.push(
        `"${row.pasteName}" matches more than one farm: ${row.candidates
          .map((farm) => farm.farmName)
          .join(", ")}. Pick the farm before applying.`,
      );
    } else {
      errors.push(`Could not match "${row.pasteName}" to a farm. Pick the farm before applying.`);
    }
  }

  if (namedFarms.length > 0 && selectedResolutions.length === 0 && unresolved.length === 0) {
    const other = otherResolutions[0];
    matchedFarmId = other?.farmId ?? null;
    matchedFarmName = other?.farmName ?? otherResolutions[0]?.pasteName ?? null;
    errors.push(
      other?.farmName
        ? `This paste is for ${other.pasteName} → ${other.farmName}, but ${input.selectedFarm.farmName} is open.`
        : `This paste is for ${namedFarms[0]}, which is not an active farm here.`,
    );
  } else if (otherResolutions.length > 0) {
    warnings.push(
      `Other farms in this paste will be ignored: ${otherResolutions
        .map((row) => `${row.pasteName} → ${row.farmName}`)
        .join(", ")}.`,
    );
  }

  for (const row of selectedResolutions) {
    if (row.needsConfirm) {
      warnings.push(`Paste says "${row.pasteName}". Matched farm: ${row.farmName}. Confirm this mapping.`);
    }
  }

  const farmMapNeedsConfirm = selectedResolutions.some((row) => row.needsConfirm);

  if (blocks.length === 0 && errors.length === 0) {
    errors.push(`No house counts for ${input.selectedFarm.farmName} were found in this paste.`);
  }

  const housesByNumber = new Map(input.selectedFarm.houses.map((house) => [house.houseNumber, house]));
  const overlaysByHouse = new Map<string, Map<string, number>>();
  const rows: PasteQcRow[] = [];

  for (const { day, farm } of blocks) {
    for (const pasted of farm.houses) {
      const house = housesByNumber.get(pasted.houseNumber);
      if (!house) {
        rows.push({
          dateKey: day.dateKey,
          houseNumber: pasted.houseNumber,
          houseFlockId: null,
          age: null,
          currentCount: null,
          pastedCount: pasted.count,
          currentCulls: 0,
          pastedCulls: pasted.cullCount,
          status: "blocked",
          note: `House ${pasted.houseNumber} is not on ${input.selectedFarm.farmName}.`,
        });
        continue;
      }

      const age = calendarDaysBetween(house.placementDate, day.dateKey);
      const existing = existingByDate(house).get(day.dateKey);
      const currentCount = existing ? existing.dailyMortalityCount : null;
      const currentCulls = existing?.cullCount ?? 0;
      const cullsDiffer = pasted.cullCount != null && currentCulls !== pasted.cullCount;
      let status: PasteQcStatus =
        currentCount == null ? "new" : currentCount === pasted.count && !cullsDiffer ? "same" : "overwrite";
      let note =
        status === "new"
          ? pasted.cullCount != null
            ? `Blank day · culls ${pasted.cullCount}`
            : "Blank day"
          : status === "same"
            ? "Already matches"
            : pasted.cullCount != null
              ? `Will replace ${currentCount ?? "—"} / culls ${currentCulls}`
              : `Will replace ${currentCount}`;

      if (age < 0) {
        status = "blocked";
        note = `Before house ${house.houseNumber} placement (${formatPasteDate(house.placementDate)}).`;
      } else if (input.selectedFarm.catchDateKey && day.dateKey > input.selectedFarm.catchDateKey) {
        status = "blocked";
        note = `After catch (${formatPasteDate(input.selectedFarm.catchDateKey)}).`;
      } else if (pasted.cullCount != null && pasted.cullCount > pasted.count) {
        status = "blocked";
        note = `Culls ${pasted.cullCount} are more than the day's loss ${pasted.count}.`;
      } else if (day.dateKey > input.asOfDateKey) {
        note = `${note} · future day`;
      }

      if (status !== "blocked") {
        const overlays = overlaysByHouse.get(house.houseFlockId) ?? new Map<string, number>();
        overlays.set(day.dateKey, pasted.count);
        overlaysByHouse.set(house.houseFlockId, overlays);
      }

      rows.push({
        dateKey: day.dateKey,
        houseNumber: house.houseNumber,
        houseFlockId: house.houseFlockId,
        age,
        currentCount,
        pastedCount: pasted.count,
        currentCulls,
        pastedCulls: pasted.cullCount,
        status,
        note,
      });
    }
  }

  for (const house of input.selectedFarm.houses) {
    const overlays = overlaysByHouse.get(house.houseFlockId);
    if (!overlays || overlays.size === 0) continue;
    const broke = remainingWouldBreak(house, overlays);
    if (!broke) continue;
    errors.push(broke);
    for (const row of rows) {
      if (row.houseFlockId === house.houseFlockId && row.status !== "blocked") {
        row.status = "blocked";
        row.note = broke;
      }
    }
  }

  const missingHouses = input.selectedFarm.houses
    .filter((house) => !rows.some((row) => row.houseNumber === house.houseNumber && row.status !== "blocked"))
    .map((house) => house.houseNumber);
  if (rows.length > 0 && missingHouses.length > 0) {
    warnings.push(`Houses not in this paste stay unchanged: ${missingHouses.join(", ")}.`);
  }

  rows.sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.houseNumber - b.houseNumber);

  const futureDays = [...new Set(rows.filter((row) => row.note.includes("future day")).map((row) => row.dateKey))];
  for (const dateKey of futureDays) warnings.push(`${formatPasteDate(dateKey)} is after today.`);

  if (errors.length > 0) {
    for (const row of rows) {
      if (row.status === "blocked") continue;
      row.status = "blocked";
      row.note = "Fix the errors above before applying.";
    }
  }

  const applyCount = rows.filter((row) => row.status === "new" || row.status === "overwrite").length;
  const overwriteCount = rows.filter((row) => row.status === "overwrite").length;
  const blocked = rows.some((row) => row.status === "blocked");
  const canApply = errors.length === 0 && !blocked && applyCount > 0 && !farmMapNeedsConfirm;

  return {
    farmNameInPaste,
    matchedFarmId,
    matchedFarmName,
    farmResolutions,
    farmMapNeedsConfirm,
    rows,
    errors: uniqueStrings(errors),
    warnings: uniqueStrings(warnings),
    applyCount,
    overwriteCount,
    canApply,
  };
}

function uniqueStrings(values: string[]) {
  return [...new Set(values)];
}

export function mergeHousePasteEntries(
  house: PasteHouseSnapshot,
  rows: PasteQcRow[],
): Array<{
  mortalityDate: string;
  dailyMortalityCount: number;
  cullCount: number;
  birdAgeInDays: number;
}> {
  const byDate = existingByDate(house);
  for (const row of rows) {
    if (row.houseFlockId !== house.houseFlockId) continue;
    if (row.status !== "new" && row.status !== "overwrite") continue;
    const prev = byDate.get(row.dateKey);
    byDate.set(row.dateKey, {
      dailyMortalityCount: row.pastedCount,
      cullCount: row.pastedCulls ?? prev?.cullCount ?? 0,
    });
  }
  return [...byDate.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([mortalityDate, entry]) => ({
      mortalityDate,
      dailyMortalityCount: entry.dailyMortalityCount,
      cullCount: entry.cullCount,
      birdAgeInDays: Math.max(0, calendarDaysBetween(house.placementDate, mortalityDate)),
    }));
}

export function housesToSaveFromPaste(farm: PasteFarmSnapshot, qc: MortalityPasteQc) {
  const ids = new Set(
    qc.rows
      .filter((row) => row.status === "new" || row.status === "overwrite")
      .map((row) => row.houseFlockId)
      .filter((id): id is string => Boolean(id)),
  );
  return farm.houses
    .filter((house) => ids.has(house.houseFlockId))
    .map((house) => ({
      house,
      entries: mergeHousePasteEntries(house, qc.rows),
    }));
}
