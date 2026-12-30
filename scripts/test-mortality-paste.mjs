import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");

const {
  parseMortalityPaste,
  buildMortalityPasteQc,
  resolvePasteFarmName,
} = await import(join(root, "src/lib/mortality/paste.ts"));
const mobile = await import(join(root, "mobile/src/lib/mortalityPaste.ts"));

const sample = `12/25/26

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

const parsed = parseMortalityPaste(sample);
assert.deepEqual(parsed.errors, []);
assert.equal(parsed.days[0].dateKey, "2026-12-25");
assert.equal(parsed.days[1].farms[0].houses[0].count, 172);

const mobileParsed = mobile.parseMortalityPaste(sample);
assert.equal(mobileParsed.days[0].dateKey, parsed.days[0].dateKey);
assert.equal(mobileParsed.days[1].farms[0].houses[3].count, 478);

for (const parse of [parseMortalityPaste, mobile.parseMortalityPaste]) {
  const farmFirst = parse("Sugar loaf creek\n12/29/26 \nH1: 82\nH2: 77");
  assert.deepEqual(farmFirst.errors, []);
  assert.equal(farmFirst.days[0].farms[0].farmName, "Sugar loaf creek");
  assert.deepEqual(farmFirst.days[0].farms[0].houses.map((h) => h.count), [82, 77]);
}

for (const parse of [parseMortalityPaste, mobile.parseMortalityPaste]) {
  for (const today of ["2026-12-30", "2027-01-02"]) {
    const pairs = parse("Dec 30\n1-27,2-28,3-29,4-36", today);
    assert.deepEqual(pairs.errors, []);
    assert.deepEqual(pairs.days.map((day) => day.dateKey), ["2026-12-30"]);
    assert.deepEqual(
      pairs.days[0].farms[0].houses.map((h) => [h.houseNumber, h.count]),
      [[1, 27], [2, 28], [3, 29], [4, 36]],
    );
  }
}

// The app keeps its own copy of the parser. Everything after the calendar helpers must match the website.
const parserBody = (rel) => {
  const source = read(rel);
  return source.slice(source.indexOf("export type PastedHouseCount"));
};
assert.equal(parserBody("mobile/src/lib/mortalityPaste.ts"), parserBody("src/lib/mortality/paste.ts"));
for (const panel of ["src/components/MortalityPastePanel.tsx", "mobile/src/components/MortalityPastePanel.tsx"]) {
  assert.match(read(panel), /parseMortalityPaste\(text, asOfDateKey\)/);
}

const farms = [
  { id: "farm-archey", farmName: "Archey Farms", growerName: "Archey" },
  { id: "oak", farmName: "Oak Hollow" },
];
assert.equal(resolvePasteFarmName("Archey", farms).farmId, "farm-archey");
assert.equal(mobile.resolvePasteFarmName("Arch", farms).farmId, "farm-archey");

const selected = {
  id: "farm-archey",
  farmName: "Archey Farms",
  catchDateKey: "2027-01-20",
  houses: [1, 2, 3, 4].map((houseNumber) => ({
    houseFlockId: `hf-${houseNumber}`,
    houseNumber,
    placementDate: "2026-12-10",
    placedBirdCount: 25000,
    existingEntries: [],
  })),
};

const qc = buildMortalityPasteQc({
  parse: parsed,
  selectedFarm: selected,
  farms,
  asOfDateKey: "2026-12-29",
  farmMaps: { archey: "farm-archey" },
});
assert.equal(qc.canApply, true);
assert.equal(qc.rows.find((row) => row.dateKey === "2026-12-25" && row.houseNumber === 3)?.pastedCount, 1158);
assert.equal(qc.rows.find((row) => row.dateKey === "2026-12-26" && row.houseNumber === 1)?.age, 16);

const webForm = read("src/components/MortalityEntryForm.tsx");
const mobileForm = read("mobile/app/(tabs)/mortality.tsx");
assert.match(webForm, /Paste mortality/);
assert.match(webForm, /PageHeader title="Mortality Entry" actions=\{pasteButton\}/);
assert.match(webForm, /<BackHeader href=\{`\/farms\/\$\{farm\.id\}`\} backLabel="Farm" title="Mortality Entry" \/>/);
assert.match(webForm, /\{farmLocked \? null : \(\s*<div[^>]*>\s*<div[^>]*>\s*\{farms\.map/);
assert.match(mobileForm, /onBack=\{backToFarm\}/);
assert.match(mobileForm, /\{farmLocked \? null : \(\s*<ChipScroller>\s*\{payload\?\.farms\.map/);
assert.match(read("src/components/OfflineNav.tsx"), /initialPasteOpen=\{params.get\("paste"\) === "1"\}/);
assert.match(webForm, /saveMortalitySeries/);
assert.doesNotMatch(
  webForm.slice(webForm.indexOf("function applyPastedMortality"), webForm.indexOf("function changeHouse")),
  /saveMortalityHouseSeriesAction/,
);
assert.match(mobileForm, /Paste mortality/);
assert.match(mobileForm, /saveHouseMortalitySeries/);
assert.match(read("src/components/MortalityPastePanel.tsx"), /Farm match/);
assert.match(read("mobile/src/components/MortalityPastePanel.tsx"), /Farm match/);
assert.doesNotMatch(read("src/components/MortalityPastePanel.tsx"), /Paste the farm list/);
assert.doesNotMatch(read("src/components/MortalityPastePanel.tsx"), /I checked each date/);
assert.doesNotMatch(read("mobile/src/components/MortalityPastePanel.tsx"), /I checked each date/);
assert.match(read("src/components/MortalityPastePanel.tsx"), /max-w-full/);
assert.doesNotMatch(read("mobile/src/components/MortalityPastePanel.tsx"), /Paste the farm list/);
assert.doesNotMatch(read("src/components/MortalityPastePanel.tsx"), /placeholder=/);
assert.doesNotMatch(
  read("mobile/src/components/MortalityPastePanel.tsx").slice(
    0,
    read("mobile/src/components/MortalityPastePanel.tsx").indexOf("Paste from clipboard"),
  ),
  /placeholder=/,
);
assert.match(read("src/lib/offline/applyWrites.ts"), /saveMortalitySeries/);

console.log("mortality-paste: ok");
