import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const web = readFileSync(join(root, "src/components/WeightProjectionManualTile.tsx"), "utf8");
const expo = readFileSync(join(root, "mobile/src/components/WeightProjectionManualTile.tsx"), "utf8");
const view = readFileSync(join(root, "src/components/ToolsView.tsx"), "utf8");
const section = readFileSync(join(root, "src/components/CustomWeightProjectionSection.tsx"), "utf8");
const helper = readFileSync(join(root, "src/lib/weight/farmHeadCount.ts"), "utf8");

assert.match(web, /Tap the numbers to calculate/);
assert.match(web, /label: "Total Feed Delivered"/);
assert.match(web, /label: "Inventory"/);
assert.match(web, /label: "Current Head Count"/);
assert.match(web, /label: "Consumption Rate"/);
assert.ok(web.indexOf('label: "Expected Feed Conversion"') < web.indexOf('label: "Consumption Rate"'));
assert.doesNotMatch(web, /lb\/bird\/day/);
assert.match(web, /label: "Days to Kill"/);
assert.match(web, /label: "Expected Feed Conversion"/);
assert.match(web, /Feed Consumed Per Bird/);
assert.match(web, /Weight to Gain/);
assert.match(web, /formatTypedGroupedDigits/);
assert.match(web, /editingField\(field\.key, raw\)/);
assert.doesNotMatch(web, /label: "TFD"/);
assert.doesNotMatch(web, />FCPB</);
assert.match(web, /Clear/);
assert.match(web, /clearFeedProjectionDraft/);
assert.match(expo, /label: "Total Feed Delivered"/);
assert.ok(expo.indexOf('label: "Expected Feed Conversion"') < expo.indexOf('label: "Consumption Rate"'));
assert.doesNotMatch(expo, /lb\/bird\/day/);
assert.match(expo, /Feed Consumed Per Bird/);
assert.match(expo, /Weight to Gain/);
assert.match(expo, /formatTypedGroupedDigits/);
assert.match(expo, /editingField\(field\.key, raw\)/);
assert.doesNotMatch(expo, /label: "TF"/);
assert.doesNotMatch(expo, />FCPB</);
assert.match(expo, /Clear/);
assert.match(expo, /clearFeedProjectionDraft/);
assert.match(web, /formatManualWeightCopy/);
assert.match(web, /onCopyTextChange/);
assert.match(web, /data-wp-feed-farms/);
assert.match(web, /selectFarm/);
assert.match(web, /chcFromRemaining/);
assert.match(web, /readFeedProjectionDraft/);
assert.match(web, /writeFeedProjectionDraft/);
assert.match(web, /overflow-x-auto/);
assert.doesNotMatch(web, /House \{h\.houseNumber\}/);

assert.match(expo, /Tap the numbers to calculate/);
assert.match(expo, /getDefaultConsumptionRate/);
assert.match(expo, /selectFarm/);
assert.match(expo, /Chip/);
assert.doesNotMatch(expo, /House \{h\.houseNumber\}/);

assert.match(view, /title="Weight Projection - Growth Rate"/);
assert.match(view, /<CustomWeightProjectionSection farms=\{weightFarms\} \/>/);

assert.match(section, /title = "Weight Projection - Feed"/);
assert.match(section, /title=\{title\}/);
assert.doesNotMatch(section, /Custom Weight Projection/);

assert.match(helper, /export function sumFarmRemainingHeadCount/);
assert.match(helper, /export function chcFromRemaining/);

const { sumFarmRemainingHeadCount, chcFromRemaining } = await import(
  join(root, "src/lib/weight/farmHeadCount.ts")
);
assert.equal(
  sumFarmRemainingHeadCount([
    { currentHeadCount: 10000 },
    { currentHeadCount: 8500 },
    { currentHeadCount: null },
  ]),
  18500,
);
assert.equal(sumFarmRemainingHeadCount([{ currentHeadCount: null }]), null);
assert.equal(chcFromRemaining(18500.4), "18500");
assert.equal(chcFromRemaining(null), "");

const { formatTypedGroupedDigits } = await import(join(root, "src/lib/grouped-number.ts"));
assert.equal(formatTypedGroupedDigits("200000"), "200,000");
assert.equal(formatTypedGroupedDigits("20000"), "20,000");
assert.equal(formatTypedGroupedDigits("000"), "000");
assert.equal(formatTypedGroupedDigits("237600"), "237,600");
assert.equal(formatTypedGroupedDigits(""), "");
const mobileGrouped = await import(join(root, "mobile/src/lib/grouped-number.ts"));
assert.equal(mobileGrouped.formatTypedGroupedDigits("200000"), "200,000");
assert.equal(mobileGrouped.formatTypedGroupedDigits("000"), "000");

console.log("custom-weight-no-pickers: ok");
