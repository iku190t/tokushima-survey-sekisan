const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const engine = require(path.join(root, "consulting-engine.js"));
const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, "data", "consulting-condition-rules.js"), "utf8"), context);
const rules = context.window.CONSULTING_CONDITION_RULES;
const preset = { serviceType: "design", label: "2-3-1 道路詳細設計（A）" };
const rule = engine.findConditionRule(preset, rules, 2026);

assert.ok(rule, "道路詳細設計Aに現行補正規則を対応付ける");
assert.strictEqual(rule.status, "verified-rule", "補正規則は出典ページ確認済みとする");
assert.deepStrictEqual(
  engine.classifyPresetCoverage({ ...preset, verificationStatus: "national-reference" }, rule),
  {
    status: "verified-rule",
    canCalculate: true,
    label: "出典付き条件規則を反映",
    note: "表示した補正・控除条件を数量比と標準歩掛へ反映します。案件固有の特記条件は別途照合してください。"
  },
  "出典付き条件規則がある項目だけ自動計算を許可する"
);
assert.deepStrictEqual(Array.from(rule.sources[0].pages), [19, 20], "基準書本体の補正表・適用説明ページを記録する");
assert.strictEqual(engine.findConditionRule({ serviceType: "design", label: "平面交差点詳細設計" }, rules, 2026), null, "別業務へ道路詳細設計補正を誤適用しない");
const preliminaryRule = engine.findConditionRule({ serviceType: "design", label: "2-2-2 道路予備修正設計（A）" }, rules, 2026);
assert.ok(preliminaryRule, "道路予備・予備修正設計A/Bへ共通補正規則を対応付ける");
const preliminaryCorrection = engine.calculateConditionCorrection(preliminaryRule, { terrain: "urban", lanes: "7-8", provisionalPlan: true, specialSlope: true });
assert.strictEqual(preliminaryCorrection.rate, 0.45, "予備設計補正は15%+10%+15%+5%=45%と加算する");
assert.strictEqual(preliminaryCorrection.factor, 1.45);
const conceptRule = engine.findConditionRule({ serviceType: "design", label: "2-1-1 道路概略設計（B）" }, rules, 2026);
assert.ok(conceptRule, "道路概略設計へ地形・暫定・成果分割補正を対応付ける");
assert.strictEqual(engine.calculateConditionCorrection(conceptRule, { terrain: "steep", provisionalPlan: true, splitDeliverables: true }).factor, 1.4, "概略設計は20%+15%+5%=40%補正");

const missing = engine.calculateConditionCorrection(rule, { terrain: "flat" });
assert.strictEqual(missing.valid, false, "必須の車線区分が空なら計算しない");

const corrected = engine.calculateConditionCorrection(rule, {
  terrain: "hilly",
  lanes: "1-2",
  multipleSection: true,
  noAncillary: true,
});
assert.strictEqual(corrected.valid, true);
assert.strictEqual(corrected.rate, 0.15, "補正係数は+10%-5%+20%-10%=+15%と加減算する");
assert.strictEqual(corrected.factor, 1.15, "標準歩掛へ1.15を乗じる");
assert.strictEqual(engine.normalizeDays(28.2 * corrected.factor), 32.43, "職種別人工を補正後に小数第3位へ丸める");
for (const year of [2024, 2025, 2026]) {
  for (const category of ["A", "B"]) {
    const factors = (kind) => {
      const found = engine.findConditionRule({ serviceType: "design", label: `道路${kind}設計（${category}）` }, rules, year);
      assert.ok(found);
      return [0.5, 0.999, 1, 2].map((quantity1) => engine.calculateRuleQuantityMultiplier(engine.calculateStandardQuantity("1km当り", { quantity1 }), found).multiplier);
    };
    assert.deepStrictEqual(factors("詳細"), [0.75, 0.9995, 1, 2], "道路詳細設計の短区間式を1km以上に適用しない");
    assert.deepStrictEqual(factors("予備"), year >= 2026 ? [0.6, 0.9992, 1, 2] : [0.5, 0.999, 1, 2], "予備設計の短区間式は令和8年度から適用");
    assert.deepStrictEqual(factors("予備修正"), [0.5, 0.999, 1, 2], "予備修正設計へ予備設計の短区間式を適用しない");
  }
}

const pack = require("../data/consulting-rule-pack.json");
const sourceWindow = {};
for (const name of ["consulting-master", "official-role-prices"]) {
  vm.runInNewContext(fs.readFileSync(path.join(root, "data", name + ".js"), "utf8"), { window: sourceWindow });
}
const master = sourceWindow.CONSULTING_MASTER;
const prices = sourceWindow.OFFICIAL_ROLE_PRICES;
for (const year of [2024, 2025, 2026]) {
  const byName = (type, pattern) => pack.rules.find((preset) => preset.fiscalYear === year && preset.serviceType === type && pattern.test(preset.label));
  const toRule = (preset) => engine.findConditionRule(preset, rules, year);
  const road = byName("design", /2-3-1 道路詳細/);
  const row = { id: "stored", serviceType: "design", role: "designLead", days: 999, standardWalk: {
    id: road.id, fiscalYear: year, conditionsConfirmed: true, quantities: [{ key: "quantity1", quantity: 2 }],
    conditionValues: { terrain: "flat", lanes: "3-4" }
  } };
  const resolved = engine.resolveEstimateLine(row, year, master, prices[year].roles, road, toRule(road));
  assert.strictEqual(resolved.line.days, road.roles.designLead * 2, "保存した人工をそのまま使わず延長・補正から再計算する");
  assert.strictEqual(row.days, 999, "読み込み元を破壊しない");
  assert.ok(engine.resolveEstimateLine(row, year - 1, master, prices[year].roles, road, toRule(road)).reason);
  row.standardWalk.conditionValues = {};
  assert.ok(engine.resolveEstimateLine(row, year, master, prices[year].roles, road, toRule(road)).reason);
  const terrain = toRule(byName("design", /4-1-1 サービスエリア/));
  assert.strictEqual(engine.calculateConditionCorrection(terrain, { terrain: "steep" }).factor, 1.3);
  assert.strictEqual(engine.calculateConditionCorrection(terrain, {}).valid, false);
  const quantity2 = engine.calculateStandardQuantity("1km当り", { quantity1: 2 });
  for (const [method, factor] of [[/3-5-1.*後片付け$/, 1.49], [/3-5-1.*表2/, 1.67]]) {
    const rock = byName("geologyGeneral", method);
    assert.strictEqual(engine.calculateRuleQuantityMultiplier(quantity2, toRule(rock)).multiplier, factor);
  }
  for (const [pattern, count, expected, metric, max] of [
    [/5-2 計画準備/, 7, 1.7, "surfaceArea", 0.6],
    [/5-5-1/, 4, 2.7, "surfaceArea", 0.6],
    [/5-5-2/, 5, 2.2, "surfaceArea", 0.6],
    [/5-5-3/, 8, 1.6, "totalLength", 4],
    [/5-5-4 .*対策工法選定$/, 3, 2, "surfaceArea", 0.6],
    [/5-5-4 .*報告書作成$/, 7, 1.5, null, null]
  ]) {
    const rule = toRule(byName("geologyAnalysis", pattern));
    const id = rule.inputs[0].id;
    const values = { [id]: String(count), [metric]: max };
    assert.strictEqual(engine.calculateConditionCorrection(rule, values).factor, expected);
    assert.strictEqual(engine.calculateConditionCorrection(rule, { ...values, [id]: String(count + 1) }).valid, false);
    if (metric) assert.strictEqual(engine.calculateConditionCorrection(rule, { ...values, [metric]: max + 0.001 }).valid, false);
  }
}

const expanded = pack.rules.concat(rules.additionalPresets(pack.rules));
assert.strictEqual(expanded.length - pack.rules.length, 23 * 3);
assert.strictEqual(rules.additionalPresets(expanded).length, 0, "追加読込で候補が重複しない");
const pages = new Map(require("../data/source-audits/mlit-effective-rule-pages.json").documents.map((doc) => [doc.url, doc.pages]));
for (const year of [2024, 2025, 2026]) {
  const fiscal = expanded.filter((r) => r.fiscalYear === year);
  const totalRows = fiscal.filter((item) => engine.findConditionRule(item, rules, year)?.status === "subtotal");
  assert.strictEqual(totalRows.length, 11);
  for (const item of totalRows) assert.strictEqual(engine.classifyPresetCoverage(item, engine.findConditionRule(item, rules, year)).status, "reference-only");
  const rows = fiscal.flatMap((preset) => {
    const rule = engine.findConditionRule(preset, rules, year);
    if (!rule?.presetOverrides) return [];
    return [{ ...preset, ...rule.presetOverrides, rule, label: rule.displayName, originalLabel: preset.label }];
  });
  const find = (pattern) => {
    const item = rows.find((r) => pattern.test(r.label));
    assert.ok(item, String(pattern));
    return item;
  };
  const auto = rows.filter((r) => r.rule.status === "verified-rule");
  assert.strictEqual(auto.length, 235);
  assert.strictEqual(rows.length - auto.length, 11);
  for (const item of auto) {
    const rule = engine.findConditionRule(item, rules, year);
    assert.strictEqual(rule.id, item.rule.id, "表示名変更後も同じ原表");
    for (const source of rule.sources) assert.ok(source.pages.every((page) => page >= 1 && page <= pages.get(source.url)), source.url);
    const conditionValues = Object.fromEntries(rule.inputs.map((i) => [i.id, i.type === "number-limit" ? Math.max(0.5,i.min || 0) : i.options[0].value]));
    const quantities = engine.parseStandardQuantity(item.standardUnit, item.quantitySpec).dimensions.map((d) => {
      assert.ok(engine.inputDomainForUnit(d.unit).known);
      return { key: d.key, quantity: d.baseQuantity };
    });
    const standardWalk = { id: item.id, fiscalYear: year, conditionsConfirmed: true, quantities, conditionValues, conditionRuleId: rule.id };
    for (const role of Object.keys(item.roles)) {
      const saved = { id: "saved", role, serviceType: item.serviceType, standardWalk, days: 99999 };
      const result = engine.resolveEstimateLine(saved, year, master, prices[year].roles, item, rule);
      assert.ok(result.line?.days > 0 && result.line.days !== saved.days, item.id + " " + role + " " + result.reason);
      assert.strictEqual(result.line.softGround, item.serviceType === "geologyAnalysis");
    }
  }
  const sum = (pattern) => ["designDirector","designLead","designEngineerA","designEngineerB","designEngineerC","designTechnician"].map((role) =>
    engine.normalizeDays(auto.filter((r) => pattern.test(r.label)).reduce((a,r) => a + (r.roles[role] || 0), 0)));
  assert.deepStrictEqual(sum(/砂防堰堤予備/), [0, 7.2, 10.2, 12.2, 10.5, 14.5]);
  assert.deepStrictEqual(sum(/砂防堰堤詳細/), [0, 3.7, 14.8, 28.7, 31, 36.1]);
  assert.deepStrictEqual(sum(/地下横断歩道/), [0, 6.5, 20, 33.4, 28.9, 28.5]);
  assert.deepStrictEqual(sum(/樋門詳細設計 柔構造 (?!加算)/), [2, 12, 25, 64.8, 39.3, 46.5]);
  assert.deepStrictEqual(sum(/樋門詳細設計 剛支持直接基礎 (?!加算)/), [2.5, 10, 24, 45.1, 36.6, 36.5]);
  assert.deepStrictEqual(sum(/護岸詳細設計 片岸/), [0, 2.5, 9.5, 16.8, 12.8, 9]);
  assert.deepStrictEqual(sum(/護岸詳細設計 両岸/), [0, 3, 10.5, 21.7, 16.7, 12.5]);
  const quantity = (item, quantity1, quantity2) => engine.calculateStandardQuantity(item.standardUnit, { quantity1, quantity2 }, item.quantitySpec);
  const multiplier = (item, q, q2) => engine.calculateRuleQuantityMultiplier(quantity(item, q, q2), item.rule).multiplier;
  const correction = (pattern, values) => engine.calculateConditionCorrection(find(pattern).rule, values);
  // 国交省 土木設計業務参考資料の積算例（001122930 pp.49–51、001279053 p.6）。
  const tBridge = find(/3径間連続ポストテンションT桁橋/);
  const bridgeValues = {"count-structure":"1","count-spans":"3","count-prelim":"2","count-shape":"4",bridgeLength:168};
  const upper = (changes) => engine.calculateConditionCorrection(tBridge.rule,{...bridgeValues,...changes});
  assert.strictEqual(upper({}).factor, 2.048);
  const standard = engine.calculateConditionCorrection(tBridge.rule, {"count-structure":"3","count-spans":"3",bridgeLength:168});
  assert.strictEqual(standard.factor,0.6);
  assert.deepEqual(standard.entries,upper({"count-structure":"3"}).entries);
  assert.strictEqual(upper({"count-structure":"2",bridgeLength:160}).factor, 1.31235);
  assert.strictEqual(upper({bridgeLength:253.5}).valid, true);
  assert.strictEqual(upper({bridgeLength:253.501}).valid, false);
  assert.strictEqual(upper({bridgeLength:77.999}).valid, false);
  assert.strictEqual(correction(/単純ポストテンションT桁橋/,{...bridgeValues,"count-structure":"3",bridgeLength:30}).factor, 0.6);
  assert.strictEqual(correction(/逆T式橋台/,{"count-structure":"2"}).factor, 0.7);
  assert.strictEqual(correction(/架設計画$/,{"count-method":"3"}).factor, 2.47);
  for (const structure of ["1","2","3"]) {
    const role = Object.keys(tBridge.roles)[0];
    const standardWalk = {id:tBridge.id, fiscalYear:year, conditionsConfirmed:true, quantities:[{key:"quantity1",quantity:1}],
      conditionValues:{...bridgeValues,"count-structure":structure}, conditionRuleId:tBridge.rule.id};
    const checked = engine.resolveEstimateLine({role,serviceType:"design",standardWalk}, year, master, prices[year].roles,tBridge,tBridge.rule);
    const result = engine.calculateEstimate({lines:[checked.line],fiscalYear:year},master,prices[year].roles);
    const labor = structure === "1" ? engine.floorYen(tBridge.roles[role] * prices[year].roles[role]) : 0;
    assert.strictEqual(result.totals.computerUseLabor,labor);
    assert.strictEqual(result.totals.computerUse,engine.floorYen(labor*2/100));
  }
  const bank = find(/護岸詳細設計 片岸 設計計画/);
  assert.strictEqual(multiplier(bank, 400), 1.5);
  assert.strictEqual(multiplier(bank, 1400), 4);
  assert.strictEqual(quantity(bank, 1400.1).valid, false);
  assert.strictEqual(multiplier(find(/流末処理工/), 35), 3.5);
  assert.strictEqual(correction(/砂防堰堤予備/, { damHeight: 15 }).valid, false);
  assert.strictEqual(correction(/砂防堰堤予備/, { damHeight: 14.999 }).valid, true);
  assert.strictEqual(correction(/地下横断歩道.*数量計算/, { "count-crossing": "1", "count-alignment": "2" }).factor, 0.75);
  assert.strictEqual(correction(/樋門詳細設計 柔構造/, { designFlow: 50, "count-section": "1", "count-channels": "2", "count-length": "6" }).factor, 1.27);
  assert.strictEqual(correction(/樋門詳細設計 柔構造/, { designFlow: 50.1, "count-section": "1", "count-channels": "2", "count-length": "6" }).valid, false);
  for (const [pattern, limit, expected] of [[/現況 地盤破壊/,11,2.65],[/現況 地盤変形/,6,1.53],[/対策後 地盤圧密/,21,2.7],[/対策後 地盤液状化/,8,1.32]]) {
    const item = find(pattern);
    assert.strictEqual(multiplier(item, 1), 1);
    assert.strictEqual(multiplier(item, limit), expected);
    assert.strictEqual(quantity(item, limit + 1).valid, false);
  }
  const water = find(/デジタル自記紙 雨量/);
  assert.strictEqual(water.roles.surveyAssistantEngineer, 0.01);
  assert.strictEqual(water.roles.surveyAssistant, 0.22);
  assert.strictEqual(multiplier(water, 3, 12), 36);
  assert.strictEqual(quantity(water, 3, 1.5).valid, false);
  assert.strictEqual(multiplier(find(/水文資料整理.*報告書/), 1), 10.675);
  assert.strictEqual(multiplier(find(/水文観測所.*報告書/), 10), 20.17);
  assert.strictEqual(multiplier(find(/データベース登録/), 10, 2), 5.7);
  const manual = find(/定期保守点検 雨量計/);
  const line = { serviceType: "planning", role: "surveyAssistant", days: 2, standardWalk: { id: manual.id, fiscalYear: year, coverageStatus: "manual-labor", manualLabor: true, manualBasis: "移動込み" } };
  const validate = () => engine.resolveEstimateLine(line, year, master, prices[year].roles, manual, manual.rule);
  assert.strictEqual(validate().line.costSystem, "survey");
  line.standardWalk.manualBasis = " ";
  assert.ok(validate().reason);
  const electronic = (labor, options = {}) => engine.calculateEstimate({ lines: [{ serviceType: "geologyAnalysis", role: "a", days: 1, softGround: true }], options }, master, { a: labor }).totals;
  assert.strictEqual(electronic(24999).softGroundElectronic, 0);
  assert.strictEqual(electronic(25000).softGroundElectronic, 1000);
  assert.strictEqual(electronic(25000000).softGroundElectronic, 400000);
  assert.strictEqual(electronic(25000000, { softGroundElectronic: false }).electronic, 0);
}
const marketRule = { method: "product", inputs: [0.10, 0.15].map((rate,i) => ({ type: "select-rate", id: "factor"+i, required:true, options:[{value:"yes",rate}] })) };
const marketPreset = { id: "market", fiscalYear: 2026, serviceType: "geologyGeneral", verificationStatus: "verified", marketOnly:true, marketRule, marketUnit:"m" };
const marketLine = { serviceType: "geologyGeneral", lineType: "amount", unitPrice: 101, quantity:10, unit:"m", priceSource:"見積", standardWalk:{ id:"market", fiscalYear:2026, conditionsConfirmed:true, conditionValues:{factor0:"yes",factor1:"yes"} } };
const resolveMarket = () => engine.resolveEstimateLine(marketLine, 2026, master, prices[2026].roles, marketPreset, marketRule);
assert.strictEqual(engine.findConditionRule(marketPreset, rules, 2026), marketRule);
assert.strictEqual(engine.calculateRoleLine(resolveMarket().line, {}, master.serviceTypes).amount, 1280, "補正後の円単価を切り捨ててから数量を掛ける");
marketLine.unit = "km";
assert.ok(resolveMarket().reason);

const inventory = JSON.parse(fs.readFileSync(path.join(root, "data", "source-audits", "mlit-effective-rule-pages.json"), "utf8"));
assert.strictEqual(inventory.effectiveEdition, 2011, "現行系列は平成23年度版を基礎とする");
assert.strictEqual(inventory.effectiveThroughFiscalYear, 2026, "令和8年度改定まで監査する");
assert.strictEqual(inventory.documentCount, 124, "現行系列124文書を索引化する");
assert.strictEqual(inventory.pageCount, 2102, "現行系列2102ページを索引化する");
assert.ok(inventory.ruleSignalPageCounts.correction >= 500, "補正記載ページを人工表とは別に抽出する");
assert.ok(inventory.documents.every((document) => document.edition === 2011), "旧平成14年度版を現行系列へ混在させない");

console.log("consulting condition-rule tests passed");
