"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const engine = require(path.join(root, "document-import-engine.js"));
const reader = require(path.join(root, "document-reader.js"));
const surveyMaster = JSON.parse(fs.readFileSync(path.join(root, "data", "master-r8.json"), "utf8"));
const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, "data", "consulting-master.js"), "utf8"), context);
const consultingMaster = context.window.CONSULTING_MASTER;
const consultingEngine = require("../consulting-engine.js");
const pack = require("../data/consulting-rule-pack.json");
const marketItems = require("../data/geology-market-items.js");
vm.runInNewContext(fs.readFileSync(path.join(root, "data", "consulting-condition-rules.js"), "utf8"), context);
const conditionRules = context.window.CONSULTING_CONDITION_RULES;
const workByScope = new Map();
for (const preset of [...pack.rules, ...marketItems]) {
  const year = preset.fiscalYear;
  const family = pack.families.find((f) => f.serviceType === preset.serviceType && f.fiscalYear === year && f.familyCode === preset.familyCode);
  const condition = consultingEngine.findConditionRule(preset, conditionRules, year);
  const coverage = consultingEngine.classifyPresetCoverage(preset, condition, family);
  if (!coverage.canCalculate && coverage.status !== "incomplete-rule") continue;
  const scope = year + "/" + (preset.serviceType.startsWith("geology") ? "geology" : preset.serviceType);
  if (!workByScope.has(scope)) workByScope.set(scope, []);
  workByScope.get(scope).push({ ...preset, label: condition?.displayName || preset.label.replace(/\(\)/g, "") });
}
for (const rules of workByScope.values()) {
  for (const rule of rules) {
    const { matches, rule: selected } = engine.matchConsultingTasks(rule.label, rules);
    assert.ok(matches.includes(rule), "作業名の一致候補に含まれない " + rule.id);
    assert.strictEqual(selected, matches.length > 1 ? null : rule, "同名項目は候補選択を経由 " + rule.id);
  }
}
const matchingTasks = [
  { label: "1-1 打合せ等 業務着手時", familyCode: "1-1" },
  { label: "1-10 照査", familyCode: "1-10" },
  { label: "3-4-1 受振点間隔5m", familyCode: "3-4", serviceType: "geologyAnalysis" },
  { label: "3-4-1 受振点間隔5m", familyCode: "3-4", serviceType: "geologyGeneral" }
];
assert.strictEqual(engine.matchConsultingTasks("１－１", matchingTasks).rule, matchingTasks[0]);
assert.strictEqual(engine.matchConsultingTasks("打ち合わせ", matchingTasks).rule, matchingTasks[0]);
assert.strictEqual(engine.matchConsultingTasks("照査", matchingTasks).rule, matchingTasks[1]);
assert.strictEqual(engine.matchConsultingTasks("受振点間隔５ｍ", matchingTasks).matches.length, 2);
assert.strictEqual(engine.matchConsultingTasks("5", matchingTasks).matches.length, 0);
assert.strictEqual(engine.matchConsultingTasks("業務", matchingTasks).matches.length, 0);
const borings = engine.matchConsultingTasks("機械ボーリング Ø６６㎜", workByScope.get("2026/geology"));
assert.ok(borings.matches.length > 1 && !borings.rule && borings.matches.every((rule) => rule.marketOnly && /φ66mm/.test(rule.label)));
assert.ok(engine.matchConsultingTasks("土質ボーリング φ66mm れき混じり土砂", workByScope.get("2026/geology")).rule.marketOnly);
const jurisdictions = [{ code: "36", name: "徳島県" }, { code: "mlit", name: "国土交通省（直轄）" }];

const pages = [{
  pageNumber: 1,
  method: "text",
  text: [
    "令和8年度 業務委託仕様書 徳島県",
    "業務名：○○地区 測量・地質調査・道路設計業務",
    "発注者：徳島県",
    "担当部署：県土整備部",
    "担当者：積算担当",
    "履行場所：徳島県内",
    "履行期間：令和8年4月1日から令和9年3月15日まで",
    "業務番号：TEST-001",
    "公告日：令和8年3月1日",
    "2級基準点測量 新点10点 伐採有り 20点",
    "水準測量 4級水準測量観測(レベル等による) 3.5km",
    "現地測量 (S=1/500) 現地測量(作業計画) 1業務",
    "設計計算 技師（A） 2.5人日",
    "地質解析 主任技師 0.75人日",
    "機械ボーリング 地質調査技師 1.25人日",
    "間接調査費 200,000円"
  ].join("\n")
}];

const result = engine.analyze(pages, surveyMaster, consultingMaster, jurisdictions);
assert.strictEqual(result.metadata.projectName, "○○地区 測量・地質調査・道路設計業務", "業務名を抽出する");
assert.strictEqual(result.metadata.fiscalYear, 2026, "令和8年度を西暦年度へ変換する");
assert.strictEqual(result.metadata.jurisdictionCode, "36", "発注機関候補を抽出する");
assert.strictEqual(result.metadata.orderingParty, "徳島県", "発注者を抽出する");
assert.strictEqual(result.metadata.department, "県土整備部", "担当部署を抽出する");
assert.strictEqual(result.metadata.contactName, "積算担当", "担当者を抽出する");
assert.strictEqual(result.metadata.workLocation, "徳島県内", "履行場所を抽出する");
assert.strictEqual(result.metadata.contractPeriod, "令和8年4月1日から令和9年3月15日まで", "履行期間を抽出する");
assert.strictEqual(result.metadata.documentNumber, "TEST-001", "業務番号を抽出する");
assert.strictEqual(result.metadata.documentDate, "令和8年3月1日", "公告日を抽出する");
assert.ok(result.metadata.fields.find((field) => field.key === "projectName" && field.selected), "基本情報を個別確認候補にする");
assert.ok(result.metadata.fields.find((field) => field.key === "jurisdiction" && !field.affectsCalculation && !field.selected && field.label === "見積提出先"), "見積提出先を計算マスターと分離して確認する");
assert.ok(result.metadata.fields.find((field) => field.key === "fiscalYear" && field.affectsCalculation && !field.selected), "金額へ影響する年度マスターは初期選択しない");

const control = result.candidates.find((candidate) => candidate.kind === "survey" && candidate.code === "2-2-1-1");
assert.ok(control, "2級基準点測量をマスターへ対応付ける");
assert.strictEqual(control.quantity, 20, "名称中の標準10点でなく末尾の積算数量20点を使う");

const leveling = result.candidates.find((candidate) => candidate.kind === "survey" && candidate.code === "3-1-4");
assert.ok(leveling, "4級水準測量をマスターへ対応付ける");
assert.strictEqual(leveling.quantity, 3.5, "距離の小数数量を保持する");

const fieldPlan = result.candidates.find((candidate) => candidate.kind === "survey" && candidate.code === "9-1-1");
assert.ok(fieldPlan, "現地測量作業計画をマスターへ対応付ける");
assert.strictEqual(fieldPlan.quantity, 1, "縮尺1/500を数量へ連結しない");

const design = result.candidates.find((candidate) => candidate.kind === "consulting" && candidate.role === "designEngineerA");
assert.ok(design, "設計の技師A人工を抽出する");
assert.strictEqual(design.serviceType, "design");
assert.strictEqual(design.taskName, "設計計算");
assert.strictEqual(design.days, 2.5);

const analysis = result.candidates.find((candidate) => candidate.kind === "consulting" && candidate.taskName === "地質解析");
assert.ok(analysis, "地質解析の人工を抽出する");
assert.strictEqual(analysis.serviceType, "geologyAnalysis");
assert.strictEqual(analysis.days, 0.75);

const geology = result.candidates.find((candidate) => candidate.kind === "consulting" && candidate.role === "geologyEngineer");
assert.ok(geology, "地質一般調査の人工を抽出する");
assert.strictEqual(geology.serviceType, "geologyGeneral");
assert.strictEqual(geology.days, 1.25);

const cost = result.candidates.find((candidate) => candidate.kind === "consultingCost" && candidate.costKey === "geologyIndirect");
assert.ok(cost, "地質の間接調査費を候補化する");
assert.strictEqual(cost.amount, 200000);
assert.strictEqual(cost.selected, false, "金額候補は誤計上防止のため初期選択しない");

const areaItem = surveyMaster.workItems.find((item) => item.code === "7-1-2-1");
const areaConversion = engine.convertSurveyQuantity(6.9, "standard", areaItem);
assert.strictEqual(areaConversion.sourceUnitLabel, "10,000m²", "用地測量の資料単位を標準10,000m²で表示する");
assert.strictEqual(areaConversion.quantity, 69000, "6.9×10,000m²を69,000m²へ換算する");
assert.strictEqual(engine.detectSurveyUnitId("数量 6.9", areaItem), "", "資料に単位がない場合は勝手に基準単位を補わない");
assert.strictEqual(engine.detectSurveyUnitId("数量 6.9 10,000m²", areaItem), "standard", "資料に明記された標準単位だけを検出する");
const scaledAreaResult = engine.analyze([{ pageNumber: 1, method: "text", text: "用地測量 資料調査 公図等の転写 (地積測量図以外の公図等の転写) 10,000m² 6.9" }], surveyMaster, consultingMaster, jurisdictions);
const scaledArea = scaledAreaResult.candidates.find((candidate) => candidate.kind === "survey" && candidate.code === "7-1-2-1");
assert.ok(scaledArea, "10,000m²単位の用地測量行を候補化する");
assert.strictEqual(scaledArea.sourceQuantity, 6.9, "資料上の数量6.9を保持する");
assert.strictEqual(scaledArea.sourceUnitLabel, "10,000m²", "資料上の単位を保持する");
assert.strictEqual(scaledArea.quantity, 69000, "自動候補も実面積69,000m²へ換算する");

const catalog = require("../data/unit-catalog.js");
for (const unit of catalog.definitions) {
  for (const alias of catalog.aliasesFor(unit.id)) {
    const same = { unit: unit.id, standardQuantity: 1 };
    assert.deepStrictEqual(engine.splitSurveyQuantityUnit(alias, same), { unitId: "base", quantityText: "", isStandardUnit: false }, alias);
    assert.strictEqual(engine.splitSurveyQuantityUnit("１２" + alias, same).quantityText, "12", alias);
  }
}
for (const item of surveyMaster.workItems.filter((item) => item.standardQuantity !== 1)) {
  const info = engine.splitSurveyQuantityUnit(item.standardQuantity + item.unit, item);
  assert.deepStrictEqual(info, { unitId: "standard", quantityText: "", isStandardUnit: true }, item.code);
}
for (const text of ["1/500m", "－1.5m", "10,00m", "1-2-3", "1 kg", "100mm", "0.2.3m", "3 4m", "m²", "m^2", "㎡", "㎢", "㎥", "km²"]) {
  assert.strictEqual(engine.splitSurveyQuantityUnit(text, areaItem).quantityText, "", text);
}
for (const text of ["10,000㎡ 6.9", "６．９ １０，０００ｍ²", "6.9×10,000m²", "10, 000m^2当り 6.9"]) {
  assert.deepStrictEqual(engine.splitSurveyQuantityUnit(text, areaItem), { unitId: "standard", quantityText: "6.9", isStandardUnit: true }, text);
}
assert.deepStrictEqual(engine.splitSurveyQuantityUnit("110,000㎡", areaItem), { unitId: "base", quantityText: "110000", isStandardUnit: false });
assert.strictEqual(engine.convertSurveyQuantity(1, "", areaItem).compatible, false);
assert.strictEqual(engine.convertSurveyQuantity(-6.9, "standard", areaItem).quantity, null);
assert.strictEqual(engine.convertSurveyQuantity("0.0009999", "base", areaItem).quantity, 0.0009999);
const analyzeText = (text) => engine.analyze([{ text }], surveyMaster, consultingMaster, jurisdictions);
const commonSurveyRow = "路線測量 横断測量";
// Exercise both common table layouts against every released national survey
// item. Three small standard units can give a non-integral converted amount.
for (const year of [6, 7, 8]) {
  const master = require("../data/master-standard-r" + year + ".json");
  for (const standard of [false, true]) {
    const text = master.workItems.map((item) =>
      [item.code, item.name, (standard ? String(item.standardQuantity) : "") + item.unit, "3"].join(" ")).join("\n");
    const candidates = engine.analyze([{ text }], master, consultingMaster, jurisdictions).candidates;
    const actual = candidates.filter((item) => item.kind === "survey").map((item) => [item.lineIndex, item.code, item.quantity]);
    const expected = master.workItems.map((item, i) => [i, item.code, Number((3 * (standard ? item.standardQuantity : 1)).toFixed(6))]);
    assert.deepStrictEqual(actual, expected, "R" + year + " 測量全項目 " + (standard ? "標準数量・単位" : "単位") + "→数量の順");
  }
}
const repeat = analyzeText([commonSurveyRow + " km 5.5", commonSurveyRow + " km 5.5"].join("\n")).candidates;
assert.deepStrictEqual(repeat.map((row) => [row.lineIndex, row.code, row.quantity]), [[0, "4-1-10", 5.5], [1, "4-1-10", 5.5]]);
assert.strictEqual(analyzeText(commonSurveyRow + " 100m").candidates[0].quantity, 0.1);
for (const text of [commonSurveyRow + " -1km", commonSurveyRow + " 1/500km", commonSurveyRow + " 2 3 km",
  commonSurveyRow + " 5km 6km", commonSurveyRow + " ▲3km", commonSurveyRow + " 100m 3km",
  "間接調査費 -10,000円", "間接調査費 ▲10,000円", "間接調査費 12,34円", "間接調査費 1,000円 2,000円",
  "地質解析 主任技師 -0.75人日", "設計計算 技師A ▲1.5人日",
  "2級基準点測量 新点10点 伐採有り", "用地測量 公図等の転写 10,000m²"]) {
  assert.deepStrictEqual(analyzeText(text).candidates, [], text);
}
for (const text of ["作業計画 1業務", "現地踏査 １ 業務", "設計 1業務", "業務着手時 業務"]) {
  assert.strictEqual(analyzeText(text).metadata.autoProjectName, "", text);
}

const ocrResult = engine.analyze([{ ...pages[0], method: "ocr" }], surveyMaster, consultingMaster, jurisdictions);
assert.ok(ocrResult.warnings.some((warning) => warning.includes("OCR")), "OCRページは原文照合警告を出す");

const circledOcrText = [
  "令 和 ⑧ 年 度 業 務 委 託 仕 様 書",
  "発 注 機 関 : 徳 島 県",
  "業 務 名 : 〇 〇 地 区 測 量 ・ 地 質 調 査 ・ 道 路 設 計 業 務",
  "② 級 基 準 点 測 量 新 点 ⑩ 点 伐 採 有 り ⑳ 点",
  "水 準 測 量 ④ 紐 水 準 測 量 観 渡 ( レ ベ ル 等 に よ る ) ③.⑤km",
  "現 地 測 量 (S=①/⑤00) 現 地 測 量 ( 作 業 計 画 ) ① 業 務",
  "設 計 計 算 技 師 (A) ②.⑤ 人 日",
  "機 械 ボー リ ン グ 地 質 調 査 技 師 ①.②⑤ 人 日",
  "間 接 調 査 費 ⑳0.000 円"
].join("\n");
const circledResult = engine.analyze([{ pageNumber: 1, method: "ocr", text: circledOcrText }], surveyMaster, consultingMaster, jurisdictions);
assert.strictEqual(circledResult.metadata.fiscalYear, 2026, "OCR丸数字の令和年度を正規化する");
assert.strictEqual(circledResult.metadata.orderingParty, "徳島県", "OCR文字間隔を正規化して発注機関を基本情報候補にする");
assert.ok(circledResult.candidates.some((candidate) => candidate.kind === "survey" && candidate.code === "2-2-1-1" && candidate.quantity === 20), "OCR丸数字の基準点数量を正規化する");
assert.ok(circledResult.candidates.some((candidate) => candidate.kind === "survey" && candidate.unit === "km" && candidate.quantity === 3.5 && candidate.confidence === "low" && !candidate.selected), "等級文字を誤認した水準測量も低確信度候補として残す");
assert.ok(circledResult.candidates.some((candidate) => candidate.kind === "survey" && candidate.code === "9-1-1" && candidate.quantity === 1), "OCR縮尺を数量へ連結しない");
assert.ok(circledResult.candidates.some((candidate) => candidate.kind === "consulting" && candidate.role === "designEngineerA" && candidate.days === 2.5), "OCR丸数字の設計人工を正規化する");
assert.ok(circledResult.candidates.some((candidate) => candidate.kind === "consulting" && candidate.role === "geologyEngineer" && candidate.days === 1.25), "OCR丸数字の地質人工を正規化する");
assert.ok(circledResult.candidates.some((candidate) => candidate.kind === "consultingCost" && candidate.amount === 200000 && !candidate.selected), "OCRの点区切り金額は低確信度の未選択候補にする");

const summaryTableResult = engine.analyze([{
  pageNumber: 1,
  method: "text",
  text: [
    "業 務 数 量 総 括 表",
    "費目／工種／種別／細別／規格 単位 数量 摘要",
    "令和6-7年度 ○○地区工事用道路外用地調査等業務",
    "用地測量業務 式 1",
    "直接測量費 式 1"
  ].join("\n")
}], surveyMaster, consultingMaster, jurisdictions);
assert.strictEqual(summaryTableResult.metadata.projectName, "令和6-7年度 ○○地区工事用道路外用地調査等業務", "総括表の見出し行を業務名候補にする");
assert.ok(summaryTableResult.metadata.fields.some((field) => field.key === "projectName" && field.confidence === "medium" && field.selected), "ラベルのない業務名は要確認候補として選択する");
assert.ok(summaryTableResult.metadata.fields.some((field) => field.key === "projectName"), "PDF先頭の年度・案件語を含む業務見出しを解析内部で識別する");
assert.strictEqual(summaryTableResult.metadata.autoProjectName, "令和6-7年度 ○○地区工事用道路外用地調査等業務", "1ページ目で末尾が業務の案件名を自動入力候補にする");
assert.strictEqual(summaryTableResult.candidates.length, 0, "総括表の式1を詳細な積算数量へ誤対応させない");

const genericHeadingResult = engine.analyze([{
  pageNumber: 1,
  method: "text",
  text: ["業 務 数 量 総 括 表", "用地測量業務", "直接測量費 式 1"].join("\n")
}], surveyMaster, consultingMaster, jurisdictions);
assert.strictEqual(genericHeadingResult.metadata.autoProjectName, "", "一般的な業務区分名を案件の業務名へ自動反映しない");

const secondPageProjectNameResult = engine.analyze([{
  pageNumber: 1,
  method: "text",
  text: "業 務 数 量 総 括 表\n用地測量業務"
}, {
  pageNumber: 2,
  method: "text",
  text: "令和8年度 ○○地区道路詳細設計業務"
}], surveyMaster, consultingMaster, jurisdictions);
assert.strictEqual(secondPageProjectNameResult.metadata.autoProjectName, "", "2ページ目以降の末尾が業務の文字列は業務名へ自動入力しない");

const explicitProjectNameResult = engine.analyze([{
  pageNumber: 1,
  method: "text",
  text: "業務名：○○地区橋梁補修設計業務\n測量業務"
}], surveyMaster, consultingMaster, jurisdictions);
assert.strictEqual(explicitProjectNameResult.metadata.autoProjectName, "○○地区橋梁補修設計業務", "業務名ラベル付きの末尾が業務の案件名を優先する");

const grouped = reader.textItemsToLines([
  { str: "20点", transform: [1, 0, 0, 1, 180, 700] },
  { str: "2級基準点測量", transform: [1, 0, 0, 1, 20, 700] },
  { str: "別の行", transform: [1, 0, 0, 1, 20, 680] }
]);
assert.strictEqual(grouped, "2級基準点測量 20点\n別の行", "PDF文字要素を座標順で行へ復元する");

const textLayout = reader.textItemsToLayout([
  { str: "2級基準点測量", width: 90, height: 12, transform: [1, 0, 0, 1, 20, 700] },
  { str: "20点", width: 28, height: 12, transform: [1, 0, 0, 1, 180, 700] }
], { scale: 1, width: 500, height: 800, convertToViewportPoint: (x, y) => [x, 800 - y] });
assert.strictEqual(textLayout.length, 2, "PDFの同じ行でも離れた名称セルと数量セルを個別クリック領域にする");
assert.deepStrictEqual(textLayout.map((part) => part.text), ["2級基準点測量", "20点"], "文字ブロックごとの文字を保持する");
assert.ok(textLayout.every((part) => part.contextText === "2級基準点測量 20点"), "数量推定用に同じ横行の全文も保持する");
assert.ok(textLayout[0].left > 0 && textLayout[0].left < 0.1 && textLayout[0].width < 0.25, "PDF座標を文字ブロック比率へ変換する");

const fiveCellLayout = reader.textItemsToLayout([
  { str: "用地測量", width: 48, height: 12, transform: [1, 0, 0, 1, 20, 700] },
  { str: "打合せ", width: 36, height: 12, transform: [1, 0, 0, 1, 100, 700] },
  { str: "業務着手時", width: 60, height: 12, transform: [1, 0, 0, 1, 170, 700] },
  { str: "回", width: 12, height: 12, transform: [1, 0, 0, 1, 300, 700] },
  { str: "1", width: 8, height: 12, transform: [1, 0, 0, 1, 360, 700] }
], { scale: 1, width: 500, height: 800, convertToViewportPoint: (x, y) => [x, 800 - y] });
assert.deepStrictEqual(fiveCellLayout.map((part) => part.text), ["用地測量", "打合せ", "業務着手時", "回", "1"], "横一行の5つの表セルを個別選択できる");

const adjacentGlyphLayout = reader.textItemsToLayout([
  { str: "公", width: 12, height: 12, transform: [1, 0, 0, 1, 20, 700] },
  { str: "図", width: 12, height: 12, transform: [1, 0, 0, 1, 32, 700] },
  { str: "等", width: 12, height: 12, transform: [1, 0, 0, 1, 44, 700] }
], { scale: 1, width: 500, height: 800, convertToViewportPoint: (x, y) => [x, 800 - y] });
assert.deepStrictEqual(adjacentGlyphLayout.map((part) => part.text), ["公図等"], "隣接する1文字ずつのPDF要素は語としてまとめる");

const ocrLayout = reader.ocrLinesToLayout({ blocks: [{ paragraphs: [{ lines: [{ text: "水準測量 3.5km", bbox: { x0: 100, y0: 200, x1: 460, y1: 240 } }] }] }] }, 1000, 1400);
assert.strictEqual(ocrLayout.length, 1, "OCR行の座標をクリック領域にする");
assert.strictEqual(ocrLayout[0].text, "水準測量 3.5km", "OCR行の文字を保持する");
assert.ok(ocrLayout[0].top > 0.1 && ocrLayout[0].top < 0.2, "OCR座標をページ比率へ変換する");

const ocrCellLayout = reader.ocrLinesToLayout({ blocks: [{ paragraphs: [{ lines: [{ text: "公図等の転写 10,000㎡ 11", bbox: { x0: 100, y0: 200, x1: 700, y1: 240 }, words: [
  { text: "公図等の転写", bbox: { x0: 100, y0: 200, x1: 260, y1: 240 } },
  { text: "10,000㎡", bbox: { x0: 430, y0: 200, x1: 530, y1: 240 } },
  { text: "11", bbox: { x0: 650, y0: 200, x1: 690, y1: 240 } }
] }] }] }] }, 1000, 1400);
assert.deepStrictEqual(ocrCellLayout.map((part) => part.text), ["公図等の転写", "10,000㎡", "11"], "OCRでも離れた表セルを文字ブロックへ分ける");
assert.ok(ocrCellLayout.every((part) => part.contextText === "公図等の転写 10,000㎡ 11"), "OCR文字ブロックにも同じ横行の全文を保持する");
const paragraphLines = [1, 2].map((n) => ({ lines: [{ words: [{ text: "打合せ", bbox: { x0: 5, x1: 60, y0: n * 80, y1: n * 80 + 15 } }] }] }));
const paragraphs = reader.ocrLinesToLayout({ blocks: [{ paragraphs: paragraphLines }] }, 500, 500);
assert.deepStrictEqual(paragraphs.map((x) => [x.rowIndex, x.contextText]), [[0, "打合せ"], [1, "打合せ"]]);

console.log("OK: document PDF/OCR extraction and review candidate checks passed");
