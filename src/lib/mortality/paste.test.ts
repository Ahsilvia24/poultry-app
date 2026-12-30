import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMortalityPasteQc,
  housesToSaveFromPaste,
  parseMortalityPaste,
  parseMortalityPasteDate,
  resolvePasteFarmName,
} from "./paste.ts";

const SAMPLE = `12/25/26

Archey
1-926
2-717
3-1158
4-580

12/26/26

Archey
1-172
2-180
3-506
4-478`;

function farm(overrides?: Partial<{ existing: boolean; houseCount: number }>) {
  const houseCount = overrides?.houseCount ?? 4;
  return {
    id: "farm-archey",
    farmName: "Archey",
    catchDateKey: "2027-01-20",
    houses: Array.from({ length: houseCount }, (_, i) => i + 1).map((houseNumber) => ({
      houseFlockId: `hf-${houseNumber}`,
      houseNumber,
      placementDate: "2026-12-10",
      placedBirdCount: 25000,
      existingEntries: overrides?.existing
        ? [
            {
              mortalityDate: "2026-12-25",
              dailyMortalityCount: houseNumber,
              cullCount: 1,
            },
          ]
        : [],
    })),
  };
}

describe("parseMortalityPaste", () => {
  it("reads the office sample onto calendar days and houses", () => {
    const parsed = parseMortalityPaste(SAMPLE);
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.days.length, 2);
    assert.equal(parsed.days[0]?.dateKey, "2026-12-25");
    assert.equal(parsed.days[1]?.dateKey, "2026-12-26");
    assert.equal(parsed.days[0]?.farms[0]?.farmName, "Archey");
    assert.deepEqual(
      parsed.days[0]?.farms[0]?.houses.map((h) => [h.houseNumber, h.count]),
      [
        [1, 926],
        [2, 717],
        [3, 1158],
        [4, 580],
      ],
    );
    assert.equal(parsed.days[1]?.farms[0]?.houses[2]?.count, 506);
  });

  it("keeps 12/25/26 on Dec 25, not a shifted day", () => {
    assert.equal(parseMortalityPasteDate("12/25/26"), "2026-12-25");
    assert.equal(parseMortalityPasteDate("12/26/2026"), "2026-12-26");
  });

  it("blocks a duplicated date or house instead of stacking counts", () => {
    const parsed = parseMortalityPaste(`${SAMPLE}\n\n12/25/26\n\nArchey\n1-1`);
    assert.ok(parsed.errors.some((e) => /appears more than once/.test(e)));
    const dupHouse = parseMortalityPaste("12/25/26\nArchey\n1-10\n1-11");
    assert.ok(dupHouse.errors.some((e) => /listed twice/.test(e)));
  });

  it("does not treat a missing date header as the next day", () => {
    const parsed = parseMortalityPaste("12/25/26\nArchey\n1-926\nArchey\n1-172");
    assert.ok(parsed.errors.some((e) => /listed twice on 12\/25\/26/.test(e)));
  });

  it("reads weekday Dead/Cull tables onto that calendar day", () => {
    const parsed = parseMortalityPaste(`Monday 12/28/2026

H#.  Dead.  Cull.
1.      28         9
2.      26         8
10.     30        14`);
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.days[0]?.dateKey, "2026-12-28");
    assert.deepEqual(
      parsed.days[0]?.farms[0]?.houses.map((h) => [h.houseNumber, h.count, h.cullCount]),
      [
        [1, 28, 9],
        [2, 26, 8],
        [10, 30, 14],
      ],
    );
  });

  it("reads the full Monday Dead/Cull text with Dead as the Mort total", () => {
    const parsed = parseMortalityPaste(`Monday 12/28/2026

H#.  Dead.  Cull.
1.      28         9
2.      26         8
3.      29        11
4.      24        13
5.      27        12
6.      30        14
7.      29        10
8.      27        11
9.      31        13
10.     30        14`);
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.days[0]?.dateKey, "2026-12-28");
    assert.deepEqual(
      parsed.days[0]?.farms[0]?.houses.map((h) => [h.houseNumber, h.count, h.cullCount]),
      [
        [1, 28, 9],
        [2, 26, 8],
        [3, 29, 11],
        [4, 24, 13],
        [5, 27, 12],
        [6, 30, 14],
        [7, 29, 10],
        [8, 27, 11],
        [9, 31, 13],
        [10, 30, 14],
      ],
    );
  });

  it("reads the full Sunday C/D list with the total as Mort and C as culls", () => {
    const parsed = parseMortalityPaste(`Sunday 12/27/2026
                  C   D
House 1-12/15=27
House 2-11/11=22
House 3-6/9=16
House 4-15/30=45
House 5-28/17=45
House 6-19/17=36
House 7-41/26=67
House 8-25/25=50`);
    assert.ok(parsed.errors.some((e) => /House 3: 6\+9 does not equal 16/.test(e)));
    assert.equal(parsed.days[0]?.dateKey, "2026-12-27");
    assert.deepEqual(
      parsed.days[0]?.farms[0]?.houses.map((h) => [h.houseNumber, h.count, h.cullCount]),
      [
        [1, 27, 12],
        [2, 22, 11],
        [3, 16, 6],
        [4, 45, 15],
        [5, 45, 28],
        [6, 36, 19],
        [7, 67, 41],
        [8, 50, 25],
      ],
    );
    const corrected = parseMortalityPaste(`Sunday 12/27/2026
                  C   D
House 1-12/15=27
House 3-6/9=15`);
    assert.deepEqual(corrected.errors, []);
    assert.deepEqual(
      corrected.days[0]?.farms[0]?.houses.map((h) => [h.houseNumber, h.count, h.cullCount]),
      [
        [1, 27, 12],
        [3, 15, 6],
      ],
    );
  });

  it("reads House C/D totals and checks the added loss", () => {
    const parsed = parseMortalityPaste(`Sunday 12/27/2026
                  C   D
House 1-12/15=27
House 2-11/11=22`);
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.days[0]?.dateKey, "2026-12-27");
    assert.deepEqual(
      parsed.days[0]?.farms[0]?.houses.map((h) => [h.houseNumber, h.count, h.cullCount]),
      [
        [1, 27, 12],
        [2, 22, 11],
      ],
    );
  });

  it("keeps an undated House list off the calendar until a day is chosen", () => {
    const parsed = parseMortalityPaste(`House 1.    98
House 2.    52
House 5.    122`);
    assert.equal(parsed.needsDate, true);
    assert.equal(parsed.undatedHouses[0]?.count, 98);
    assert.equal(parsed.days.length, 0);
  });

  it("blocks a weekday that does not match the date", () => {
    const parsed = parseMortalityPaste("Monday 12/27/2026\nHouse 1. 10");
    assert.ok(parsed.errors.some((e) => /weekday/.test(e)));
  });

  it("blocks a C/D total that does not add up", () => {
    const parsed = parseMortalityPaste("Sunday 12/27/2026\nC D\nHouse 1-12/15=26");
    assert.ok(parsed.errors.some((e) => /does not equal 26/.test(e)));
  });

  it("reads nbsp-padded Dead/Cull rows from a text message", () => {
    const parsed = parseMortalityPaste("Monday 12/28/2026\nH#.\u00a0\u00a0Dead.\u00a0\u00a0Cull.\n1.\u00a0\u00a0\u00a0\u00a0\u00a028\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0 9");
    assert.deepEqual(parsed.errors, []);
    assert.deepEqual(
      parsed.days[0]?.farms[0]?.houses.map((h) => [h.houseNumber, h.count, h.cullCount]),
      [[1, 28, 9]],
    );
  });

  it("reads a farm name above the date with H1: house lines", () => {
    const parsed = parseMortalityPaste("Sugar loaf creek\n12/29/26 \nH1: 82\nH2: 77\nH5: 100");
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.days.length, 1);
    assert.equal(parsed.days[0]?.dateKey, "2026-12-29");
    assert.equal(parsed.days[0]?.farms.length, 1);
    assert.equal(parsed.days[0]?.farms[0]?.farmName, "Sugar loaf creek");
    assert.deepEqual(
      parsed.days[0]?.farms[0]?.houses.map((h) => [h.houseNumber, h.count, h.cullCount]),
      [
        [1, 82, null],
        [2, 77, null],
        [5, 100, null],
      ],
    );
  });

  it("reads the house label styles growers text", () => {
    for (const line of ["H1: 82", "h1 82", "H 1 - 82", "H#1: 82", "Hse 1: 82", "House 1: 82", "House 1. 82", "1: 82"]) {
      const parsed = parseMortalityPaste(`12/29/26\n${line}`);
      assert.deepEqual(parsed.errors, [], line);
      assert.deepEqual(
        parsed.days[0]?.farms[0]?.houses.map((h) => [h.houseNumber, h.count]),
        [[1, 82]],
        line,
      );
    }
  });

  it("keeps a farm name above each date with that date", () => {
    const repeated = parseMortalityPaste("Archey\n12/28/26\nH1: 5\nArchey\n12/29/26\nH1: 6");
    const once = parseMortalityPaste("Archey\n12/28/26\nH1: 5\n12/29/26\nH1: 6");
    for (const parsed of [repeated, once]) {
      assert.deepEqual(parsed.errors, []);
      assert.deepEqual(
        parsed.days.map((d) => d.farms.map((f) => [f.farmName, f.houses[0]?.count])),
        [[["Archey", 5]], [["Archey", 6]]],
      );
    }
    const two = parseMortalityPaste("Archey\n12/28/26\nH1: 5\nOak Hollow\n12/29/26\nH1: 6");
    assert.deepEqual(
      two.days.map((d) => d.farms.map((f) => f.farmName)),
      [["Archey"], ["Oak Hollow"]],
    );
  });

  it("does not take a date without a year for a farm name", () => {
    const parsed = parseMortalityPaste("12/29\nH1: 82");
    assert.ok(parsed.errors.some((e) => /"12\/29" is not a date/.test(e)));
  });

  const pairs = (text: string, today = "2026-12-30") => {
    const parsed = parseMortalityPaste(text, today);
    assert.deepEqual(parsed.errors, [], text);
    return parsed.days.map((d) => [
      d.dateKey,
      ...d.farms.map((f) => [f.farmName, ...f.houses.map((h) => `${h.houseNumber}=${h.count}`)]),
    ]);
  };

  it("reads a month-name date over comma-separated house-loss pairs", () => {
    const parsed = parseMortalityPaste("Dec 30\n1-27,2-28,3-29,4-36", "2026-12-30");
    assert.deepEqual(parsed.errors, []);
    assert.deepEqual(parsed.warnings, []);
    assert.equal(parsed.needsDate, false);
    assert.equal(parsed.days.length, 1);
    assert.equal(parsed.days[0]?.dateKey, "2026-12-30");
    assert.deepEqual(
      parsed.days[0]?.farms.map((f) => [f.farmName, f.houses.map((h) => [h.houseNumber, h.count, h.cullCount])]),
      [
        [
          "",
          [
            [1, 27, null],
            [2, 28, null],
            [3, 29, null],
            [4, 36, null],
          ],
        ],
      ],
    );
  });

  it("allows spacing, dash and line-wrap variations in a pair list", () => {
    const expected = [["2026-12-30", ["", "1=27", "2=28", "3=29", "4=36"]]];
    for (const list of [
      "1-27, 2-28, 3-29, 4-36",
      "1 - 27 , 2 -28 ,3- 29,4 – 36",
      "  1-27,2-28,3-29,4-36,  ",
      "1-27,2-28,\n3-29,4-36",
      "1-27,2-28,3-29,\n4-36",
      "1:27, 2:28, 3:29, 4:36",
      "H1-27, H2-28, House 3-29, h4: 36",
      "1\u00a0-\u00a027,\u00a02-28,3-29,4-36.",
    ]) {
      assert.deepEqual(pairs(`Dec 30\n${list}`), expected, list);
    }
  });

  it("reads the month-name date styles growers text", () => {
    for (const date of [
      "Dec 30",
      "dec 30",
      "DEC. 30",
      "Dec30",
      "Dec 30th",
      "Dec 30:",
      "December 30",
      "Wednesday, Dec 30",
      "Dec 30, 2026",
      "December 30 2026",
      "Dec 30, 26",
    ]) {
      assert.deepEqual(pairs(`${date}\n1-27,2-28`), [["2026-12-30", ["", "1=27", "2=28"]]], date);
    }
    assert.deepEqual(pairs("Sept 5\n1-2", "2026-09-06"), [["2026-09-05", ["", "1=2"]]]);
  });

  it("puts a date without a year on its latest day up to today", () => {
    const dateKey = (date: string, today: string) => parseMortalityPaste(`${date}\n1-27,2-28`, today).days[0]?.dateKey;
    assert.equal(dateKey("Dec 30", "2027-01-02"), "2026-12-30");
    assert.equal(dateKey("Dec 31", "2027-01-01"), "2026-12-31");
    assert.equal(dateKey("Jan 1", "2027-01-01"), "2027-01-01");
    assert.equal(dateKey("Dec 31", "2026-12-30"), "2025-12-31");
    assert.equal(dateKey("Feb 29", "2028-03-01"), "2028-02-29");
    assert.equal(dateKey("Feb 30", "2028-03-01"), undefined);
    assert.deepEqual(pairs("Dec 31\n1-27\nJan 1\n1-28", "2027-01-02"), [
      ["2026-12-31", ["", "1=27"]],
      ["2027-01-01", ["", "1=28"]],
    ]);
  });

  it("checks the weekday against the year it picked", () => {
    const parsed = parseMortalityPaste("Monday Dec 30\n1-27,2-28", "2026-12-30");
    assert.ok(parsed.errors.some((e) => /weekday/.test(e)));
  });

  it("reads pair lists with farm names, several days and full dates", () => {
    assert.deepEqual(pairs("Archey\nDec 29\n1-27,2-28\nDec 30\n1-5,2-6"), [
      ["2026-12-29", ["Archey", "1=27", "2=28"]],
      ["2026-12-30", ["Archey", "1=5", "2=6"]],
    ]);
    assert.deepEqual(pairs("Dec 30\nArchey\n1-27,2-28"), [["2026-12-30", ["Archey", "1=27", "2=28"]]]);
    assert.deepEqual(pairs("12/30/26\n1-27,2-28"), [["2026-12-30", ["", "1=27", "2=28"]]]);
    const undated = parseMortalityPaste("1-27,2-28");
    assert.equal(undated.needsDate, true);
    assert.deepEqual(undated.undatedHouses.map((h) => h.count), [27, 28]);
  });

  it("keeps a thousands comma inside one count", () => {
    assert.deepEqual(pairs("12/30/26\n1-1,158"), [["2026-12-30", ["", "1=1158"]]]);
    assert.deepEqual(pairs("Dec 30\n1-1,158,2-717, 3-2,004"), [
      ["2026-12-30", ["", "1=1158", "2=717", "3=2004"]],
    ]);
  });

  it("blocks a pair list with a broken or repeated house instead of guessing", () => {
    for (const list of ["1-27,28,3-29", "1-27,2-,3-29", "1-27,2-28 3-29", "1-27,,3-29", "1-27,2-28.5", "1-27,1-28", "1-27,41-3"]) {
      assert.ok(parseMortalityPaste(`Dec 30\n${list}`, "2026-12-30").errors.length > 0, list);
    }
  });

  it("still reads a farm named like a month and day beside a full date", () => {
    for (const text of ["May 2\n12/30/26\n1-27", "12/30/26\nMay 2\n1-27"]) {
      assert.deepEqual(pairs(text), [["2026-12-30", ["May 2", "1=27"]]], text);
    }
  });
});

describe("buildMortalityPasteQc", () => {
  it("still blocks a list for another farm when its name is above the date or undated", () => {
    const input = {
      selectedFarm: { ...farm(), id: "other", farmName: "Oak Hollow" },
      farms: [
        { id: "farm-archey", farmName: "Archey" },
        { id: "other", farmName: "Oak Hollow" },
      ],
      asOfDateKey: "2026-12-29",
      pasteDateKey: "2026-12-29",
    };
    for (const text of ["Archey\n12/29/26\nH1: 82", "Archey\nH1: 82"]) {
      const qc = buildMortalityPasteQc({ ...input, parse: parseMortalityPaste(text) });
      assert.equal(qc.canApply, false, text);
      assert.equal(qc.matchedFarmId, "farm-archey", text);
      assert.equal(qc.rows.length, 0, text);
    }
  });

  it("lines current and pasted counts up by date and house", () => {
    const parsed = parseMortalityPaste(SAMPLE);
    const qc = buildMortalityPasteQc({
      parse: parsed,
      selectedFarm: farm({ existing: true }),
      farms: [{ id: "farm-archey", farmName: "Archey" }],
      asOfDateKey: "2026-12-29",
    });
    assert.equal(qc.canApply, true);
    assert.equal(qc.rows.length, 8);
    const h1d25 = qc.rows.find((r) => r.dateKey === "2026-12-25" && r.houseNumber === 1);
    assert.equal(h1d25?.age, 15);
    assert.equal(h1d25?.currentCount, 1);
    assert.equal(h1d25?.pastedCount, 926);
    assert.equal(h1d25?.status, "overwrite");
    const h3d26 = qc.rows.find((r) => r.dateKey === "2026-12-26" && r.houseNumber === 3);
    assert.equal(h3d26?.currentCount, null);
    assert.equal(h3d26?.pastedCount, 506);
    assert.equal(h3d26?.status, "new");
  });

  it("applies a December pair list pasted in early January to last year", () => {
    const selected = farm();
    const qc = buildMortalityPasteQc({
      parse: parseMortalityPaste("Dec 30\n1-27,2-28,3-29,4-36", "2027-01-02"),
      selectedFarm: selected,
      farms: [{ id: "farm-archey", farmName: "Archey" }],
      asOfDateKey: "2027-01-02",
    });
    assert.equal(qc.canApply, true);
    assert.deepEqual(qc.warnings, []);
    assert.deepEqual(
      housesToSaveFromPaste(selected, qc).map(({ house, entries }) => [
        house.houseNumber,
        entries[0]?.mortalityDate,
        entries[0]?.dailyMortalityCount,
      ]),
      [
        [1, "2026-12-30", 27],
        [2, "2026-12-30", 28],
        [3, "2026-12-30", 29],
        [4, "2026-12-30", 36],
      ],
    );
  });

  it("refuses to apply a paste for a different farm", () => {
    const parsed = parseMortalityPaste(SAMPLE);
    const qc = buildMortalityPasteQc({
      parse: parsed,
      selectedFarm: { ...farm(), id: "other", farmName: "Oak Hollow" },
      farms: [
        { id: "farm-archey", farmName: "Archey" },
        { id: "other", farmName: "Oak Hollow" },
      ],
      asOfDateKey: "2026-12-29",
    });
    assert.equal(qc.canApply, false);
    assert.equal(qc.matchedFarmId, "farm-archey");
    assert.ok(qc.errors.some((e) => /Archey/.test(e) && /Oak Hollow/.test(e)));
  });

  it("traces shorthand paste names to the farm and asks for confirmation", () => {
    const farms = [
      { id: "farm-archey", farmName: "Archey Farms", growerName: "Archey" },
      { id: "other", farmName: "Oak Hollow" },
    ];
    const match = resolvePasteFarmName("Archey", farms);
    assert.equal(match.farmId, "farm-archey");
    assert.equal(match.needsConfirm, true);
    const parsed = parseMortalityPaste(SAMPLE);
    const pending = buildMortalityPasteQc({
      parse: parsed,
      selectedFarm: { ...farm(), farmName: "Archey Farms" },
      farms,
      asOfDateKey: "2026-12-29",
    });
    assert.equal(pending.canApply, false);
    assert.equal(pending.farmMapNeedsConfirm, true);
    const confirmed = buildMortalityPasteQc({
      parse: parsed,
      selectedFarm: { ...farm(), farmName: "Archey Farms" },
      farms,
      asOfDateKey: "2026-12-29",
      farmMaps: { archey: "farm-archey" },
    });
    assert.equal(confirmed.canApply, true);
    assert.equal(confirmed.rows.length, 8);
  });

  it("does not guess when shorthand matches more than one farm", () => {
    const match = resolvePasteFarmName("Arch", [
      { id: "a", farmName: "Archey Farms" },
      { id: "b", farmName: "Archer Place" },
    ]);
    assert.equal(match.kind, "ambiguous");
    assert.equal(match.farmId, null);
    assert.equal(match.candidates.length, 2);
  });

  it("places an undated list on the chosen day only", () => {
    const parsed = parseMortalityPaste("House 1. 98\nHouse 2. 52");
    const waiting = buildMortalityPasteQc({
      parse: parsed,
      selectedFarm: farm(),
      farms: [{ id: "farm-archey", farmName: "Archey" }],
      asOfDateKey: "2026-12-29",
    });
    assert.equal(waiting.canApply, false);
    assert.ok(waiting.errors.some((e) => /no date/.test(e)));
    const qc = buildMortalityPasteQc({
      parse: parsed,
      selectedFarm: farm(),
      farms: [{ id: "farm-archey", farmName: "Archey" }],
      asOfDateKey: "2026-12-29",
      pasteDateKey: "2026-12-28",
    });
    assert.equal(qc.canApply, true);
    assert.equal(qc.rows.every((row) => row.dateKey === "2026-12-28"), true);
    assert.equal(qc.rows.find((row) => row.houseNumber === 1)?.pastedCount, 98);
  });

  it("writes Dead as the Mort total and keeps the cull count", () => {
    const parsed = parseMortalityPaste("Monday 12/28/2026\nH#. Dead. Cull.\n1. 28 9");
    const selected = farm({ houseCount: 10 });
    const qc = buildMortalityPasteQc({
      parse: parsed,
      selectedFarm: selected,
      farms: [{ id: "farm-archey", farmName: "Archey" }],
      asOfDateKey: "2026-12-29",
    });
    const saved = housesToSaveFromPaste(selected, qc);
    const day = saved[0]?.entries.find((entry) => entry.mortalityDate === "2026-12-28");
    assert.equal(day?.dailyMortalityCount, 28);
    assert.equal(day?.cullCount, 9);
  });

  it("applies the Sunday C/D list to the open farm", () => {
    const parsed = parseMortalityPaste(`Sunday 12/27/2026
                  C   D
House 1-12/15=27
House 8-25/25=50`);
    const qc = buildMortalityPasteQc({
      parse: parsed,
      selectedFarm: farm({ houseCount: 8 }),
      farms: [{ id: "farm-archey", farmName: "Archey" }],
      asOfDateKey: "2026-12-29",
    });
    assert.equal(qc.canApply, true);
    assert.equal(qc.rows.find((row) => row.houseNumber === 1)?.pastedCount, 27);
    assert.equal(qc.rows.find((row) => row.houseNumber === 1)?.pastedCulls, 12);
    assert.equal(qc.rows.find((row) => row.houseNumber === 8)?.pastedCount, 50);
    assert.equal(qc.rows.find((row) => row.houseNumber === 8)?.pastedCulls, 25);
  });

  it("blocks every QC row when a date is listed twice", () => {
    const parsed = parseMortalityPaste("12/25/26\nArchey\n1-1\n\n12/25/26\nArchey\n1-2");
    const selected = farm({ existing: true });
    const qc = buildMortalityPasteQc({
      parse: parsed,
      selectedFarm: selected,
      farms: [{ id: "farm-archey", farmName: "Archey" }],
      asOfDateKey: "2026-12-29",
    });
    assert.equal(qc.canApply, false);
    assert.equal(qc.applyCount, 0);
    assert.equal(qc.overwriteCount, 0);
    assert.equal(qc.rows.length, 2);
    assert.ok(qc.rows.every((row) => row.status === "blocked"));
    assert.deepEqual(
      qc.rows.map((row) => row.pastedCount),
      [1, 2],
    );
  });

  it("preserves culls when merging an overwrite", () => {
    const selected = farm({ existing: true });
    const parsed = parseMortalityPaste(SAMPLE);
    const qc = buildMortalityPasteQc({
      parse: parsed,
      selectedFarm: selected,
      farms: [{ id: "farm-archey", farmName: "Archey" }],
      asOfDateKey: "2026-12-29",
    });
    const saved = housesToSaveFromPaste(selected, qc);
    const house1 = saved.find((row) => row.house.houseNumber === 1);
    const day = house1?.entries.find((e) => e.mortalityDate === "2026-12-25");
    assert.equal(day?.dailyMortalityCount, 926);
    assert.equal(day?.cullCount, 1);
    assert.equal(day?.birdAgeInDays, 15);
  });
});
