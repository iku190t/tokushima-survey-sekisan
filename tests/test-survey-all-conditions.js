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
  const compact = text.replace(/\s/g, "");
  for (const [section, title] of [["11-1", "UAV写真点群測量"], ["11-2", "地上レーザ測量"]]) {
    const entries = master.workItems.filter((item) => item.pointCloudBundle === section + "-2");
    for (const item of entries) {
      const { a, b, unit, precisionMachineShare } = item.expenseFormula;
      assert.equal(unit, 1000);
      assert.equal(item.source.ratioUrl, original.url + "#page=" + (start + 4));
      assert.ok(compact.includes(section + title + "機械経費等(千円)=" + a.toLocaleString("ja-JP") + "×(作業量:km2)+" + b), file + " " + item.code);
      assert.ok(compact.includes(section + title + "機械経費(千円)=機械経費等(千円)×" + precisionMachineShare.toFixed(2)), file + " " + item.code);
    }
  }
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
  if (/^8-4-1-|^11-2-2(?:-|$)/.test(code)) return .07;
  if (/^11-1-2(?:-|$)/.test(code)) return .06;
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

function checkPointCloudSource(bundle, details) {
  const { url } = bundle.source;
  const [documentUrl, page] = url.split("#page=");
  const file = path.join(root, "tmp", "pdfs", "mlit-all", path.basename(documentUrl));
  const original = require("../data/source-audits/mlit-gyoumu-sekisan-documents.json").documents.find((entry) => entry.url === documentUrl);
  assert.equal(require("node:crypto").createHash("sha256").update(fs.readFileSync(file)).digest("hex"), original.sha256);
  const text = require("node:child_process").execFileSync("pdftotext", [
    "-layout", "-W", "578", "-H", "838", "-f", page, "-l", page, file, "-"
  ], { encoding: "utf8" }).normalize("NFKC");
  const rows = text.split("\n").filter((line) => /\d+\.\d/.test(line) && /[内外]\s+1/.test(line) && !/[内外]業計/.test(line))
    .map((line) => line.split(/[内外]\s+1/)[0].match(/\d+\.\d/g).map(Number)).slice(1); // 作業計画を除く
  if (text.includes("縦横断面データファイル作成")) {
    // 改定前は表本体でなく注記にある追加人工。
    const optional = [...text.split("縦横断面データファイル作成")[1].split("編成")[0].matchAll(/測量\S+\s+(\d+\.\d)/g)].map((match) => Number(match[1]));
    rows.splice(rows.length - 1, 0, optional);
  }
  assert.deepEqual(details.map((item) => Object.values(item.laborDays)), rows, url);
}

function checkPointCloud(master) {
  const bundles = master.workItems.filter((item) => item.pointCloudBundle === item.code);
  assert.equal(bundles.length, master.fiscalYear === 2026 ? 2 : 3);
  const calculate = (lines, options) => engine.calculateEstimate({ lines, options }, master);
  for (const bundle of bundles) {
    const details = master.workItems.filter((item) => item.pointCloudDetail && item.pointCloudBundle === bundle.code);
    const label = master.fiscalYear + " " + bundle.code;
    assert.equal(details.length, bundle.code === "11-1-2" ? 6 : 5, label);
    if (process.argv.includes("--source-pdfs")) checkPointCloudSource(bundle, details);
    const group = details.map((masterItem) => ({ masterItem, quantity: .1 }));
    const aggregate = { masterItem: bundle, quantity: .1 };
    const expectedMachine = { "11-1-2": 433500, "11-2-2": 818600, "11-3-2": 0 }[bundle.code];
    assert.equal(calculate(group).totals.machine, expectedMachine, label);
    for (const quantity of [.001, .037, .1, .2]) {
      for (const correctionRate of [0, .17]) {
        for (const useFourSignificantDigits of [true, false]) {
          const options = { useFourSignificantDigits, useElectronicDeliverable: true };
          const lines = group.map((line) => ({ ...line, quantity, correctionRate }));
          const whole = calculate([{ ...aggregate, quantity, correctionRate }], options);
          const result = calculate(lines, options);
          assert.deepEqual(result.totals, whole.totals, label + " 全工程と一式");
          result.lines.forEach((row) => checkNumbers(row, label));
          assert.deepEqual(calculate([...lines].reverse(), options).lines.reverse(), result.lines, label + " 並び替え");
          assert.equal(result.lines.filter((row) => row.sharedExpenseApplied).length, expectedMachine ? 1 : 0, label);
        }
      }
    }
    assert.deepEqual(calculate([aggregate, ...group]), calculate([aggregate]), label + " 一式と個別の二重計上防止");
    assert.ok(engine.pointCloudIssue(group[0], [aggregate, ...group]).includes("一式"));
    assert.equal(calculate([...group, { ...group[0] }]).lines.length, 0, label + " 重複工程");
    assert.equal(calculate([{ ...group[0], quantity: .12 }, group[1]]).lines.length, 0, label + " 異なる測定面積");
    const split = [group[0], { ...group[0], pointCloudGroup: "別工区" }];
    assert.equal(calculate(split).totals.machine, 2 * expectedMachine, label + " 同面積の別作業");
    assert.equal(calculate([aggregate, { ...group[0], pointCloudGroup: "別工区" }]).totals.machine, 2 * expectedMachine, label + " 一式と別工区の個別");
    assert.equal(calculate([{ ...group[0], inputPending: true }, group[1]]).totals.machine, expectedMachine, label + " 未入力除外");
    const corrected = calculate([{ ...group[0], correctionRate: .1 }, group[1]]);
    assert.equal(corrected.totals.machine, expectedMachine, label + " 個別補正");
    assert.deepEqual(corrected.lines.map((line) => line.correctionFactor), [1.1, 1]);
    assert.ok(corrected.totals.directLabor > calculate(group.slice(0, 2)).totals.directLabor);
    if (process.argv.includes("--point-cloud-subsets")) {
      for (let k = 1; k <= 200; k++) {
        for (let mask = 1; mask < 2 ** group.length; mask++) {
          const selected = group.filter((_, i) => mask & (1 << i)).map((line) => ({ ...line, quantity: k / 1000 }));
          const result = calculate(selected);
          assert.equal(result.lines.length, selected.length);
          result.lines.forEach((row) => checkNumbers(row, label));
          if (selected.length === group.length) assert.deepEqual(result.totals, calculate([{ ...aggregate, quantity: k / 1000 }]).totals);
        }
      }
    }
    if (master.fiscalYear === 2026) {
      const first = calculate([group[0]]).lines[0];
      const labor = bundle.code === "11-1-2"
        ? (47 * 52700 + 11 * 41300 + 33 * 37700 + 11 * 29600) / 10
        : (49 * 52700 + 20 * 37700 + 25 * 29600) / 10;
      assert.equal(first.labor, labor);
      assert.equal(first.precision, bundle.code === "11-1-2"
        ? Math.floor((labor + 433500 * .70) * .06) : Math.floor((labor + 818600 * .75) * .07));
    }
  }
}

for (const master of masters) {
  const year = master.fiscalYear;
  checkPointCloud(master);
  if (process.argv.includes("--source-pdfs")) compareSourceRates(master);
  assert.deepEqual(master, require("../data/master-standard-r" + (year - 2018) + ".json"), "画面用と配信用の全項目が一致");
  const items = master.workItems.slice();
  for (const expansion of expansions.filter((entry) => entry.fiscalYear === year)) {
    const index = items.findIndex((item) => item.code === expansion.replaceCode);
    assert.ok(index >= 0);
    items.splice(index, 1, ...expansion.items);
  }
  assert.equal(items.length, year === 2026 ? 152 : 150);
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
    if (!item.pointCloudBundle || item.pointCloudDetail) lines.push({ ...base, correctionSelections: rules[0] });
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
