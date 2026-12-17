"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const engine = require(path.join(__dirname, "..", "engine.js"));

const root = path.join(__dirname, "..");
const context = { window: {} };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root, "data", "official-role-prices.js"), "utf8"), context);
vm.runInContext(fs.readFileSync(path.join(root, "data", "national-standard-masters.js"), "utf8"), context);

const masters = JSON.parse(JSON.stringify(context.window.SEKISAN_NATIONAL_STANDARD_MASTERS));
const rolePrices = JSON.parse(JSON.stringify(context.window.OFFICIAL_ROLE_PRICES));

const expected = {
  2024: { overhead: [91.2, 51.7, 371.23, -0.107], secondClass: [3073858, 256634, 333000, 3330000] },
  2025: { overhead: [95.8, 61.4, 288.5, -0.084], secondClass: [3387528, 285250, 367200, 3672000] },
  2026: { overhead: [95.8, 61.4, 288.5, -0.084], secondClass: [3448507, 290555, 373900, 3739000] }
};

assert.strictEqual(masters.length, 3, "全国標準参考は令和6・7・8年度の3マスター");
assert.deepStrictEqual(masters.map((master) => master.fiscalYear).sort(), [2024, 2025, 2026]);

for (const master of masters) {
  const year = master.fiscalYear;
  assert.strictEqual(master.id, `standard-r${year - 2018}-${year}`);
  assert.strictEqual(master.jurisdictionCode, "mlit");
  assert.strictEqual(master.verificationStatus, "standard-reference", `${year}: 県版検証済みとは表示しない`);
  assert.strictEqual(master.scopeStatus, "national-standard-reference");
  assert.strictEqual(master.walkYear, year);
  assert.strictEqual(master.rateYear, year);
  assert.strictEqual(master.rounding.businessPriceUnit, 10000, `${year}: 全国標準の業務価格は1万円単位`);
  const price = (costs, adjustBusinessPrice = true) => engine.calculateEstimate({
    lines: [], costs, options: { adjustBusinessPrice, taxRate: .1 }
  }, master).totals;
  const estimate = price({ other: 1000000, inspection: 100000 });
  assert.strictEqual(estimate.businessPrice % 10000, 0);
  assert.strictEqual(estimate.businessPrice, estimate.directMeasurement + estimate.overhead);
  assert.strictEqual(estimate.adjustmentSkipped, false);
  if (year === 2026) {
    assert.deepStrictEqual([estimate.overheadBeforeAdjustment, estimate.adjustment, estimate.overhead, estimate.businessPrice, estimate.total],
      [904000, 4000, 900000, 2000000, 2200000]);
    assert.strictEqual(price({ other: 1000000, inspection: 100000 }, false).businessPrice, 2004000, "端数調整を外したときは原額");
  }
  for (const costs of [{ inspection: 3800 }, { other: 1000 }]) {
    const small = price(costs);
    assert.strictEqual(small.adjustmentSkipped, true, "諸経費から調整できない場合は警告対象");
    assert.strictEqual(small.businessPrice, small.directMeasurement + small.overheadBeforeAdjustment);
  }
  assert.strictEqual(master.workItems.length, year === 2026 ? 145 : 150, `${year}: 点群個別工程を含む作業項目`);
  assert.strictEqual(master.audit.standardItemCount, master.workItems.length);
  assert.ok(master.audit.method.includes("国土交通省"), `${year}: 国交省資料による全国標準参考として表示する`);
  assert.ok(master.audit.limitations.some((text) => text.includes("独自歩掛")), `${year}: 地域差分の限界を明記`);
  assert.ok(master.audit.limitations.some((text) => text.includes("原表ページは未対応")), `${year}: 現行全編の項目別ページが未対応であることを明記する`);
  assert.ok(master.sourceLinks.some((source) => source.url.includes("mlit.go.jp/tec/content/")), `${year}: 国交省基準PDFを出典表示`);
  assert.ok(master.sourceLinks.some((source) => source.label.includes("技術者単価")), `${year}: 国交省技術者単価を出典表示`);
  assert.ok(master.sourceLinks.every((source) => source.url.includes("mlit.go.jp")), `${year}: 出典を国交省公式資料だけにする`);
  assert.ok(master.workItems.every((item) => item.pointCloudBundle
    ? item.source.url.startsWith("https://www.mlit.go.jp/tec/content/") && item.source.url.endsWith("#page=" + item.source.standardPage)
    : !item.source?.standardPage && !item.source?.ratioPage), `${year}: 県版全編のページ番号を全国標準へ流用しない`);

  assert.deepStrictEqual(
    [master.overhead.lowerRate, master.overhead.upperRate, master.overhead.a, master.overhead.b],
    expected[year].overhead,
    `${year}: 年度別諸経費率`
  );
  for (const [role, definition] of Object.entries(master.roles)) {
    assert.strictEqual(definition.price, rolePrices[year].roles[role], `${year}: ${role} の全国測量技術者単価`);
  }
  const item = master.workItems.find((entry) => entry.code === "2-2-1-1");
  const result = engine.calculateItem({ masterItem: item, quantity: 10, correctionRate: 0 }, master, {});
  assert.deepStrictEqual(
    [result.standardDirect, result.standardPrecision, result.totalUnitPrice, result.total],
    expected[year].secondClass,
    `${year}: 2級基準点測量10点の固定値`
  );

  const work = (code) => master.workItems.find((entry) => entry.code === code);
  const calculate = (code, quantity, conditionValue, correctionSelections) => engine.calculateItem({
    masterItem: work(code), quantity, conditionValue, correctionSelections
  }, master);
  if (year === 2024) {
    // 公表単価表の丸め順を再現する合成例。保存数量はm²、査定単価は10,000m²当り。
    const examples = [
      // コード、数量、変化率、精度込み単価、金額、直接人件費
      ["7-1-2-1", 17300, .5, 77320, 133763, 129871],
      ["7-1-2-7", 22700, 0, 36100, 81947, 81152],
      ["7-1-3-1", 11400, .3, 450900, 514026, 451896],
      ["7-1-7-3", 10800, .2, 113300, 122364, 113832]
    ];
    for (const [code, quantity, correctionRate, price, amount, labor] of examples) {
      const line = engine.calculateItem({ masterItem: work(code), quantity, correctionRate }, master);
      assert.deepStrictEqual([line.totalUnitPrice, line.total, line.labor], [price, amount, labor], code);
      assert.strictEqual(line.priceQuantity, 10000);
    }
  }
  for (let grade = 1; grade <= 4; grade++) {
    const code = "3-1-" + grade;
    const rule = work(code).correctionRules.find((entry) => entry.id === "levelRegion");
    assert.strictEqual(rule.options.length, grade < 3 ? 16 : 23, "水準測量は3級・4級だけ道路外を適用");
    const rateFor = (label) => rule.options.find((option) => option.label === label)?.rate;
    assert.strictEqual(rateFor("道路上／耕地／平地"), -0.1);
    assert.strictEqual(rateFor("道路上／森林／平地"), undefined, "空欄は0%ではない");
    assert.strictEqual(rateFor("道路外／森林／高山地"), grade < 3 ? undefined : 0.9);
    for (const option of rule.options) {
      const result = calculate(code, 1, undefined, { levelRegion: option.rate });
      assert.strictEqual(result.correctionFactor, Math.round((1 + option.rate) * 10) / 10);
      assert.ok(result.directWork > 0);
    }
  }
  assert.ok(work("3-2-1").correctionRules.every((rule) => rule.id !== "levelRegion"), "水準点設置に観測の補正は掛けない");
  const routeCrossSection = work("4-1-10");
  const widthInterval = routeCrossSection.correctionRules.find((rule) => rule.id === "crossSectionWidthInterval");
  assert.strictEqual(widthInterval.type, "matrix", `${year}: 路線横断測量の幅・間隔表を2次元条件として収録`);
  assert.deepStrictEqual(widthInterval.dimensions.map((dimension) => dimension.options.length), [16, 5], `${year}: 測量幅16区分・測点間隔5区分`);
  assert.strictEqual(Object.keys(widthInterval.rates).length, 80, `${year}: 幅×間隔80組合せを漏れなく収録`);
  assert.strictEqual(widthInterval.rates["45-75|20"], 0, `${year}: 標準60m・20mは変化率0`);
  assert.strictEqual(widthInterval.rates["lt45|10"], 0.6, `${year}: 表4.3左上の変化率`);
  assert.strictEqual(widthInterval.rates["250-300|100"], 0.1, `${year}: 表4.3右下の変化率`);
  for (const rate of Object.values(widthInterval.rates)) {
    assert.strictEqual(calculate("4-1-10", 1, undefined, { crossSectionWidthInterval: rate }).correctionFactor, Math.round((1 + rate) * 10) / 10);
  }
  const routeApplicability = {
    "4-1-1": [], "4-1-2": ["region", "traffic"], "4-1-3": ["region", "traffic"], "4-1-4": ["region"],
    "4-1-5": ["region"], "4-1-6": ["region", "traffic", "curves"], "4-1-7": ["region", "traffic", "curves", "interval"],
    "4-1-8": ["region", "traffic"], "4-1-9": ["region", "traffic"], "4-1-10": ["region", "traffic", "curves", "crossSectionWidthInterval"],
    "4-1-11": ["region", "traffic"], "4-1-12": ["region", "traffic"], "4-1-13": ["region", "traffic"]
  };
  for (const [code, ruleIds] of Object.entries(routeApplicability)) {
    const routeItem = master.workItems.find((entry) => entry.code === code);
    assert.deepStrictEqual(routeItem.correctionRules.map((rule) => rule.id), ruleIds, `${year}: ${code}を路線測量変化率適用表どおりに割当`);
  }

  const capped = calculate("5-1-2", 10);
  assert.ok(calculate("5-1-2", 9).directWork < capped.directWork);
  for (const length of [10.001, 15, 30]) {
    const result = calculate("5-1-2", length);
    assert.deepStrictEqual([result.quantity, result.appliedQuantity, result.directWork, result.labor, result.machine],
      [length, 10, capped.directWork, capped.labor, capped.machine], "現地踏査では実延長を保存し10kmの歩掛が上限");
  }
  assert.strictEqual(calculate("5-1-2", 30.001).total, 0);
  for (const [code, baseWidth, max] of [["5-1-6", 400, 800], ["5-1-8", 100, 100], ["5-1-9", 100, 200]]) {
    const riverCrossSection = master.workItems.find((entry) => entry.code === code);
    assert.strictEqual(riverCrossSection.conditionFormula.default, baseWidth, `${year}: ${code}の標準測量幅`);
    assert.strictEqual(riverCrossSection.conditionFormula.a, 1 / baseWidth, `${year}: ${code}の幅比例係数`);
    assert.strictEqual(calculate(code, 10, baseWidth / 2).conditionFactor, 0.5);
    assert.ok(calculate(code, 10, max).directWork > 0);
    assert.strictEqual(calculate(code, 10, max + 0.1).total, 0);
    assert.strictEqual(calculate(code, 10, 0).total, 0);
  }
  const flat = calculate("5-1-6", 10, 450);
  assert.strictEqual(flat.conditionFactor, 1.13, "国交省5-2-3の計算例（450m ÷ 400m）");
  assert.strictEqual(calculate("5-1-6", 10, 2).conditionFactor, 0.01);
  assert.strictEqual(calculate("5-1-6", 10, 1.9).total, 0);
  for (const width of [450.1, 600, 800]) {
    const result = calculate("5-1-6", 10, width);
    assert.deepStrictEqual([result.conditionValue, result.appliedConditionValue, result.total, result.labor, result.precision],
      [width, 450, flat.total, flat.labor, flat.precision], "平地は実幅を保持して幅450mの歩掛で計算");
  }
  for (const [code, max] of [["6-2-1", 400], ["6-3-1", 400], ["6-4-1", 1500]]) {
    for (const suffix of ["-1", "-2"]) {
      assert.ok(calculate(code + suffix, 10, max).total > 0);
      assert.strictEqual(calculate(code + suffix, 10, max + 0.1).total, 0);
      assert.strictEqual(calculate(code + suffix, 10, null).total, 0);
    }
  }
  for (const code of ["7-3-2", "7-1-7-1", "7-1-7-3"]) {
    const scale = work(code).correctionRules.find((entry) => entry.id === "scale");
    assert.strictEqual(scale.options.find((opt) => opt.label === "縮尺1/1000").rate, code === "7-3-2" ? -0.2 : -0.1);
  }
  for (const masterItem of master.workItems) {
    const base = { masterItem, quantity: masterItem.standardQuantity, manualUnitPrice: 100000 };
    const line = engine.calculateItem(base, master);
    assert.ok(Number.isSafeInteger(line.total) && line.total > 0, `${year}: ${masterItem.code}の標準数量で正の金額`);
    assert.strictEqual(line.total, line.directWork + line.precision);
    if (line.totalUnitPrice != null) {
      assert.strictEqual(line.total, engine.floorYen(line.totalUnitPrice * line.appliedQuantity / line.priceQuantity));
    }
    assert.strictEqual(line.directWork, line.labor + line.machine + line.communication + line.material + line.roundingAdjustment);
    for (const blank of [undefined, null, "", 0, "abc", -1, Infinity]) {
      assert.strictEqual(engine.calculateItem({ ...base, quantity: blank }, master).total, 0, `${year}: ${masterItem.code}の空欄・不正数量を計上しない`);
    }
    assert.strictEqual(engine.calculateItem({ ...base, inputPending: true }, master).total, 0);
  }
  assert.ok(master.workItems.filter((entry) => /幅|間隔/.test(entry.standard || "")).every((entry) => entry.conditionFormula || entry.correctionRules.some((rule) => rule.type === "matrix")), `${year}: 標準欄に幅・間隔がある全項目へ入力規則を接続`);
}

console.log("OK: nationwide R6-R8 standard reference master checks passed");
