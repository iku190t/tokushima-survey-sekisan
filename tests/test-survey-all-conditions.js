"use strict";

// 全国標準の全年度・全項目を展開し、条件表の全組合せと適用範囲の境界を検査する。
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const vm = require("node:vm");
const engine = require("../engine.js");
const root = path.resolve(__dirname, "..");
const context = vm.createContext({ window: {} });
for (const file of ["national-standard-masters.js", "verified-work-item-expansions.js"]) {
  vm.runInContext(fs.readFileSync(path.join(root, "data", file), "utf8"), context);
}
const masters = JSON.parse(JSON.stringify(context.window.SEKISAN_NATIONAL_STANDARD_MASTERS));
const expansions = JSON.parse(JSON.stringify(context.window.SEKISAN_VERIFIED_WORK_ITEM_EXPANSIONS));

function compareSourceRates(master) {
  // 国交省の年度別改定表の左側（改正後）だけを横幅595ptで抽出する。
  const [file, start] = {
    2024: ["001984389.pdf", 3], 2025: ["001984381.pdf", 8], 2026: ["001867427.pdf", 14]
  }[master.fiscalYear];
  const source = path.join(root, "tmp", "pdfs", "mlit-all", file);
  const documents = require("../data/source-audits/mlit-gyoumu-sekisan-documents.json").documents;
  const original = documents.find((entry) => entry.url === "https://www.mlit.go.jp/tec/content/" + file);
  const digest = require("node:crypto").createHash("sha256").update(fs.readFileSync(source)).digest("hex");
  assert.equal(digest, original.sha256, file + " 公式資料台帳と照合");
  const text = require("node:child_process").execFileSync("pdftotext", [
    "-layout", "-W", "595", "-H", "842", "-f", String(start), "-l", String(start + 4), source, "-"
  ], { encoding: "utf8" }).normalize("NFKC");
  const seen = new Set();
  const manual = new Set(["8-2-1-2", "8-2-1-3", "10-2-1-3", "10-2-1-4"]);
  let matched = 0;
  for (const page of text.split("\f")) {
    const rates = Array.from(page.matchAll(/([\d.]+)%/g), (match) => Number(match[1]) / 100);
    let offset = 0;
    for (const [, code] of page.matchAll(/^\s*(\d+-\d+-\d+(?:-\d+)?)(?=\s)/gm)) {
      assert.ok(!seen.has(code), file + " " + code);
      seen.add(code);
      const item = master.workItems.find((entry) => entry.code === code);
      if (manual.has(code)) {
        assert.equal(item.pricingMode, "manualUnitPrice");
        continue;
      }
      const actual = [item.machineRate, item.communicationRate, item.materialRate];
      assert.deepEqual(actual, rates.slice(offset, offset + 3), file + " " + code);
      matched++;
      offset += 3;
    }
    assert.equal(offset, rates.length, file + " 作業コード数と率の組数");
  }
  assert.equal(matched, 108);
  assert.equal(seen.size, 112);
  console.log(`OK: ${file} / ${matched * 3} cost rates / 4 manual items`);
}

function values(rule) {
  if (rule.type !== "matrix") {
    assert.ok(rule.options.length);
    assert.equal(new Set(rule.options.map((entry) => entry.label)).size, rule.options.length);
    return rule.options.map((entry) => entry.rate);
  }
  let keys = [""];
  for (const dimension of rule.dimensions) {
    assert.ok(dimension.options.some((opt) => opt.value === rule.defaultValues[dimension.id]));
    keys = keys.flatMap((prefix) => dimension.options.map((opt) => prefix ? prefix + "|" + opt.value : opt.value));
  }
  assert.deepEqual(Object.keys(rule.rates).sort(), [...keys].sort());
  return keys.map((key) => rule.rates[key]);
}

function combinations(item) {
  let selections = [{}];
  for (const rule of item.correctionRules) {
    const rates = values(rule);
    assert.ok(rates.every(Number.isFinite), item.code + " " + rule.label);
    selections = selections.flatMap((base) => rates.map((rate) => ({ ...base, [rule.id]: rate })));
  }
  return selections;
}

// 国交省「測量業務積算基準」表1及び注書きの係数と対象外工程。
// 個別計上対象のレーザ測量は係数を推定しない。
function expectedPrecision(code) {
  if (code === "2-1-1") return .10;
  if (/^[23]-/.test(code)) return .09;
  if (/^4-1-(?:[4-9]|1[0-2])$|^5-1-(?:[3-9]|10)$/.test(code)) return .10;
  if (/^6-[234]-/.test(code)) return .09;
  if (/^7-(?:1-(?:3-1|4-1|5|6|7-[123])|3-[23])$/.test(code)) return .07;
  if (/^8-2-|^8-3-[35]$|^9-1-2$/.test(code)) return .05;
  if (code === "8-3-2") return .02;
  if (/^8-3-1$|^8-4-2-|^10-2-1-/.test(code)) return .03;
  if (/^8-4-1-|^11-2-2$/.test(code)) return .07;
  if (code === "11-1-2") return .06;
  return 0;
}

function checkNumbers(result, label) {
  for (const [name, value] of Object.entries(result)) {
    if (typeof value === "number" && !Number.isFinite(value)) assert.fail(label + " " + name);
  }
  for (const name of ["labor", "machine", "material", "communication", "directWork", "precision", "total"]) {
    assert.ok(Number.isSafeInteger(result[name]) && result[name] >= 0, label + " " + name);
  }
  assert.equal(result.directWork + result.precision, result.total, label);
  assert.equal(result.labor + result.machine + result.communication + result.material + result.roundingAdjustment, result.directWork, label);
}

for (const master of masters) {
  const year = master.fiscalYear;
  if (process.argv.includes("--source-pdfs")) compareSourceRates(master);
  assert.deepEqual(master, require("../data/master-standard-r" + (year - 2018) + ".json"), "画面用と配信用の全項目が一致");
  const items = master.workItems.slice();
  for (const expansion of expansions.filter((entry) => entry.fiscalYear === year)) {
    const index = items.findIndex((item) => item.code === expansion.replaceCode);
    assert.ok(index >= 0);
    items.splice(index, 1, ...expansion.items);
  }
  assert.equal(items.length, year === 2026 ? 141 : 134);
  assert.equal(new Set(items.map((item) => item.code)).size, items.length);
  let checks = 0;
  let boundaries = 0;
  const lines = [];
  for (const item of items) {
    const range = item.applicability;
    const formula = item.conditionFormula;
    const label = year + " " + item.code;
    const step = engine.quantityRule(item, master).step;
    const area = range?.unit === "km²" && item.unit !== range.unit;
    if (/^10-2-/.test(item.code)) assert.deepEqual([range.minimum, range.unit], [100, "km²"], label);
    assert.equal(item.precisionEligible ? item.precisionRate : 0, expectedPrecision(item.code), label);
    assert.equal(Boolean(item.manualCostRequired), /^10-2-2-|^11-3-/.test(item.code), label);
    const base = {
      masterItem: item, quantity: item.standardQuantity, manualUnitPrice: 100000,
      workArea: area ? range.minimum : undefined, conditionValue: formula?.default
    };
    assert.ok(base.quantity > 0, label);
    for (const [role, days] of Object.entries(item.laborDays)) {
      assert.ok(Number.isFinite(days) && days >= 0 && master.roles[role]?.price > 0, label + " " + role);
    }
    for (const rate of [item.machineRate, item.communicationRate, item.materialRate, item.precisionRate]) {
      assert.ok(Number.isFinite(rate) && rate >= 0, label);
    }
    for (const spec of [formula, item.quantityFormula, item.expenseFormula].filter(Boolean)) {
      assert.ok(Number.isFinite(spec.a) && Number.isFinite(spec.b), label);
    }
    const rules = combinations(item);
    const precisionRates = item.precisionRateOptions?.map((entry) => entry.rate) || [item.precisionRate];
    assert.ok(precisionRates.length && precisionRates.includes(item.precisionRate), label);
    for (const precisionRate of precisionRates) {
      assert.ok(Number.isFinite(precisionRate) && precisionRate >= 0, label);
      for (const correctionSelections of rules) {
        const result = engine.calculateItem({ ...base, precisionRate, correctionSelections }, master);
        checkNumbers(result, label);
        const percent = Object.values(correctionSelections).reduce((sum, rate) => sum + Math.round(rate * 100), 100);
        assert.equal(result.correctionFactor, percent / 100, label);
        assert.ok(result.total > 0 && result.correctionFactor > 0 && result.quantityFactor > 0, label);
        checks++;
      }
    }
    function checkBoundary(field, value, allowed) {
      const result = engine.calculateItem({ ...base, [field]: value }, master);
      checkNumbers(result, label);
      assert.equal(result.total > 0, allowed, [label, field, value].join(" "));
      boundaries++;
    }
    for (const [field, limits, increment] of [
      [area ? "workArea" : "quantity", range, area ? .001 : step],
      ["conditionValue", formula, .1]
    ]) {
      if (!limits) continue;
      for (const name of ["minimum", "maximum", "cap"]) {
        const limit = limits[name];
        if (limit == null) continue;
        assert.ok(Number.isFinite(limit), label);
        checkBoundary(field, limit, limit > 0);
        checkBoundary(field, limit + (name === "minimum" ? -increment : increment), name === "cap");
      }
    }
    checkBoundary("quantity", 0, false);
    if (formula) checkBoundary("conditionValue", 0, false);
    lines.push({ ...base, correctionSelections: rules[0] });
  }

  for (const { rate: safetyRate } of master.safetyRates) {
    for (const travelMode of ["noLodging", "lodging", "manual"]) {
      const options = { safetyRate, travelMode, useElectronicDeliverable: true };
      const costs = { inspection: 13000, travel: 16500, roundtrip: 44000, lodging: 18000, registration: 2500 };
      const { totals: t } = engine.calculateEstimate({ lines, options, costs }, master);
      assert.ok(Object.values(t).filter((v) => typeof v === "number").every(Number.isFinite));
      assert.equal(t.registration, costs.registration);
      assert.equal(t.lodging, travelMode === "lodging" ? costs.lodging : 0);
      assert.equal(t.safetyBase, t.directMeasurement - t.safety - costs.roundtrip - costs.inspection - costs.registration);
      assert.equal(t.safetyBase, t.directWork + t.precision + t.electronic + t.travel + t.lodging);
      assert.equal(t.overheadBase, t.directMeasurement - costs.inspection);
      assert.equal(t.businessPrice, t.directMeasurement + t.overhead);
      assert.equal(t.businessPrice % 10000, 0);
      assert.equal(t.total, t.businessPrice + t.tax);
      assert.equal(t.travel, travelMode === "manual" ? costs.travel : master.travel[travelMode].maximum);
    }
  }
  console.log(`OK: ${year} / ${items.length} items / ${checks} combinations / ${boundaries} range checks`);
}
