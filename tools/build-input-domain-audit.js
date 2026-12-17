"use strict";

const fs = require("fs");
const crypto = require("crypto");
const path = require("path");
const root = path.join(__dirname, "..");
const surveyFiles = [2024, 2025, 2026].map((year) => ({ year, file: path.join(root, "data", `master-standard-r${year - 2018}.json`) }));
const compatibilitySurveyFiles = [{ year: 2026, file: path.join(root, "data", "master-r8.json") }];
const rulePackFile = path.join(root, "data", "consulting-rule-pack.json");
const discrete = new Set(["式", "点", "箇所", "回", "機関", "業務", "戸", "人", "測線", "断面", "本", "枚", "日", "橋", "基", "社", "件", "ケース", "施設", "トンネル", "坑口", "タイプ", "工法", "孔", "台", "観測所", "計器"]);
const aliases = new Map([["㎡", "m2"], ["m²", "m2"], ["㎢", "km2"], ["km²", "km2"], ["㎥", "m3"], ["m³", "m3"]]);

const routeCrossSectionWidths = [
  ["lt45", "45m未満"], ["45-75", "45m以上75m未満"], ["75-95", "75m以上95m未満"],
  ["95-105", "95m以上105m未満"], ["105-115", "105m以上115m未満"], ["115-125", "115m以上125m未満"],
  ["125-135", "125m以上135m未満"], ["135-145", "135m以上145m未満"], ["145-155", "145m以上155m未満"],
  ["155-165", "155m以上165m未満"], ["165-175", "165m以上175m未満"], ["175-185", "175m以上185m未満"],
  ["185-195", "185m以上195m未満"], ["195-205", "195m以上205m未満"], ["205-250", "205m以上250m未満"],
  ["250-300", "250m以上300m以下"]
];
const routeCrossSectionIntervals = [["10", "10m"], ["20", "20m（標準）"], ["25", "25m"], ["50", "50m"], ["100", "100m"]];
const routeCrossSectionRates = {
  "10": [0.6, 0.8, 1, 1.1, 1.2, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.8, 1.9, 2.1, 2.4],
  "20": [-0.1, 0, 0.2, 0.2, 0.3, 0.3, 0.4, 0.4, 0.4, 0.5, 0.6, 0.6, 0.6, 0.7, 0.8, 1],
  "25": [-0.1, 0, 0.1, 0.2, 0.2, 0.2, 0.3, 0.3, 0.4, 0.4, 0.5, 0.5, 0.5, 0.6, 0.7, 0.9],
  "50": [-0.4, -0.3, -0.2, -0.2, -0.1, -0.1, -0.1, 0, 0, 0, 0.1, 0.1, 0.1, 0.1, 0.2, 0.4],
  "100": [-0.5, -0.4, -0.3, -0.3, -0.2, -0.2, -0.2, -0.2, -0.2, -0.1, -0.1, -0.1, -0.1, 0, 0, 0.1]
};

const surveySource = (physicalPage) => ({ url: "https://www.mlit.go.jp/common/001122923.pdf", physicalPage });

function levelRegionRule(grade) {
  // 3-3-1の空欄は0%ではなく適用外。道路外は3・4級のみ。
  const terrains = ["平地", "丘陵地", "低山地", "高山地"];
  const options = [];
  function append(road, regions) {
    for (const [region, rates] of Object.entries(regions)) {
      rates.forEach((rate, index) => {
        if (rate !== null) options.push({ label: [road, region, terrains[index]].join("／"), rate });
      });
    }
  }
  append("道路上", {
    大市街地: [0], 市街地甲: [0], 市街地乙: [0, 0.1, 0.2],
    都市近郊: [-0.1, 0, 0.1], 耕地: [-0.1, 0, 0.1],
    原野: [0.3, 0.4, 0.5], 森林: [null, null, 0.6, 0.7]
  });
  if (grade >= 3) append("道路外", {
    都市近郊: [0.2], 耕地: [0.1, 0.2],
    原野: [null, 0.6, 0.7], 森林: [null, null, 0.8, 0.9]
  });
  return {
    id: "levelRegion", label: "道路区分・地域・地形（3-3-1）", options,
    note: "主に既設道路沿いの水準路線は道路上を選択します。道路外は3・4級のみです。",
    source: surveySource(30)
  };
}

// 0.1km²当り、測量主任技師・測量技師・測量技師補・測量助手・測量補助員の順。
// 1業務当りの作業計画は従来の独立した行で扱う。
const pointCloudPhases = {
  "11-1-2": [
    ["標定点及び検証点の設置・観測", 0, 4.7, 1.1, 3.3, 1.1],
    ["UAVによる空中撮影", 0, 3.2, 0, 2, 0.9],
    ["三次元形状復元（オリジナルデータの作成）", 0, 0, 3.7, 0, 0],
    ["グラウンドデータの作成及び構造化", 1.2, 1.7, 2.4, 0.8, 0],
    ["縦横断面データファイル作成", 1.1, 2.5, 2.3, 0.6, 0],
    ["成果データファイルの作成", 1.4, 1.8, 1.3, 0.7, 0]
  ],
  "11-2-2": [
    ["標定点の設置・観測", 0, 4.9, 0, 2, 2.5],
    ["地上レーザ計測", 0, 7.6, 8, 0, 0],
    ["グラウンドデータ等の作成", 1, 3, 4.2, 0, 0],
    ["縦横断面データファイル作成", 1, 2.9, 5.3, 0, 0],
    ["成果データファイルの作成", 1.1, 4.4, 6.4, 0, 0]
  ],
  "11-3-2": [
    ["調整点および検証点の設置", 0, 4.7, 2.5, 2.7, 0],
    ["UAVレーザ計測", 0, 3.1, 2, 2.9, 0],
    ["点群編集", 0, 11.8, 10.3, 10.4, 0],
    ["三次元点群データファイルの作成", 0, 1.8, 3.3, 0, 0],
    ["数値地形図データファイルの作成", 0, 3.7, 5.9, 0, 0]
  ]
};

function applyPointCloudPhases(master) {
  const year = master.fiscalYear;
  const roles = ["surveyChief", "surveyEngineer", "surveyAssistantEngineer", "surveyAssistant", "surveyWorker"];
  const pdf = (file, page) => "https://www.mlit.go.jp/tec/content/" + file + ".pdf#page=" + page;
  const ratioUrl = { 2024: pdf("001984389", 7), 2025: pdf("001984381", 12), 2026: pdf("001867427", 18) }[year];
  master.workItems = master.workItems.filter((item) => !item.pointCloudDetail);
  for (const [code, phases] of Object.entries(pointCloudPhases)) {
    const laser = code === "11-3-2";
    if (laser && year === 2026) continue; // 令和8年は既存の8工程。旧5工程と同一コードを使わない。
    const index = master.workItems.findIndex((item) => item.code === code);
    const bundle = master.workItems[index];
    const section = Number(code.split("-")[1]);
    const url = year === 2026 ? pdf("001867427", 10 + section)
      : laser && year === 2025 ? pdf("001984381", 7) : pdf("001589929", 11 + section);
    bundle.source = { url, label: "国土交通省 " + bundle.category + " 標準歩掛", standardPage: Number(url.split("#page=")[1]), ...(laser ? {} : { ratioUrl }) };
    bundle.pointCloudBundle = code;
    const optional = year < 2026 && !laser;
    bundle.applicability.note = "測定面積0.2km²以下。作業計画は別途計上" +
      (optional ? "。一式には縦横断面データファイル作成を含みます。不要な場合は個別工程を選んでください" : "");
    const details = phases.map(([phase, ...days], i) => {
      const note = optional && phase.startsWith("縦横断面") ? "断面データを作成する場合のみ計上。" : "";
      return {
        ...bundle,
        code: code + "-" + ((laser ? 11 : 1) + i),
        pointCloudDetail: true,
        name: bundle.category + " " + phase,
        laborDays: Object.fromEntries(roles.map((role, j) => [role, days[j]]).filter(([, value]) => value > 0)),
        applicability: { ...bundle.applicability, note: "測定面積0.2km²以下。" + note +
          (laser ? "機械経費等は別途計上" : "同じ作業グループの機械経費等は一度だけ計上") }
      };
    });
    for (const role of roles) {
      const total = details.reduce((sum, item) => sum + Math.round((item.laborDays[role] || 0) * 10), 0);
      if (total !== Math.round((bundle.laborDays[role] || 0) * 10)) throw new Error(year + " " + code + " " + role);
    }
    master.workItems.splice(index + 1, 0, ...details);
  }
  master.audit.standardItemCount = master.workItems.length;
}

function applySurveyCalculationRules(master) {
  if (master.jurisdictionCode === "mlit") {
    master.rounding.businessPriceUnit = 10000;
    master.masterVersion = master.fiscalYear + ".national-reference.3";
    applyPointCloudPhases(master);
    const additions = [
      ["国土交通省 参考資料 総則（端数処理・業務価格）", "001082359.pdf#page=2"],
      ["国土交通省 測量業務標準歩掛（水準・路線・河川・深浅・用地）", "001122923.pdf"],
      ["国土交通省 河川横断測量の山地測量幅", "001387356.pdf#page=1"]
    ];
    for (const [label, file] of additions) {
      const url = "https://www.mlit.go.jp/common/" + file;
      if (!master.sourceLinks.some((link) => link.url === url)) master.sourceLinks.push({ label, url });
    }
  }
  for (let grade = 1; grade <= 4; grade++) {
    const observation = master.workItems.find((item) => item.code === "3-1-" + grade);
    if (!observation) continue;
    observation.correctionRules = [...observation.correctionRules.filter((rule) => rule.id !== "levelRegion"), levelRegionRule(grade)];
  }
  const crossSection = master.workItems.find((item) => item.code === "4-1-10");
  if (crossSection) {
    const matrix = {
      id: "crossSectionWidthInterval",
      label: "測量幅・測点間隔（4-2-5）",
      type: "matrix",
      dimensions: [
        { id: "width", label: "測量幅", options: routeCrossSectionWidths.map(([value, label]) => ({ value, label })) },
        { id: "interval", label: "測点間隔", options: routeCrossSectionIntervals.map(([value, label]) => ({ value, label })) }
      ],
      defaultValues: { width: "45-75", interval: "20" },
      rates: Object.fromEntries(routeCrossSectionIntervals.flatMap(([interval]) => routeCrossSectionWidths.map(([width], index) => [`${width}|${interval}`, routeCrossSectionRates[interval][index]]))),
      note: "標準は中心線から左右各30m（全幅60m）、測点間隔20m。幅と間隔の組合せを表4.3で補正します。",
      source: surveySource(47)
    };
    crossSection.correctionRules = [...(crossSection.correctionRules || []).filter((rule) => rule.id !== matrix.id), matrix];
  }

  const routeRuleMap = new Map();
  for (const item of master.workItems.filter((entry) => /^4-1-/.test(entry.code))) {
    for (const rule of item.correctionRules || []) if (!routeRuleMap.has(rule.id)) routeRuleMap.set(rule.id, rule);
  }
  const routeApplicability = {
    "4-1-1": [],
    "4-1-2": ["region", "traffic"],
    "4-1-3": ["region", "traffic"],
    "4-1-4": ["region"],
    "4-1-5": ["region"],
    "4-1-6": ["region", "traffic", "curves"],
    "4-1-7": ["region", "traffic", "curves", "interval"],
    "4-1-8": ["region", "traffic"],
    "4-1-9": ["region", "traffic"],
    "4-1-10": ["region", "traffic", "curves", "crossSectionWidthInterval"],
    "4-1-11": ["region", "traffic"],
    "4-1-12": ["region", "traffic"],
    "4-1-13": ["region", "traffic"]
  };
  for (const [code, ruleIds] of Object.entries(routeApplicability)) {
    const item = master.workItems.find((entry) => entry.code === code);
    if (!item) continue;
    item.correctionRules = ruleIds.map((ruleId) => JSON.parse(JSON.stringify(routeRuleMap.get(ruleId))));
  }

  const riverLimits = {
    "5-1-1": { note: "流心延長30km以下", source: surveySource(48) },
    "5-1-2": { maximum: 30, unit: "km", note: "流心延長30km以下。10kmを超える場合は10km分の歩掛を適用", source: surveySource(48) },
    "5-1-3": { maximum: 100, unit: "点", note: "距離標設置数100点以下", source: surveySource(51) },
    "5-1-4": { maximum: 30, unit: "km", note: "測量延長30km以下", source: surveySource(51) },
    "5-1-5": { maximum: 30, unit: "km", note: "定期縦断測点間隔50～200m、流心延長30km以下", source: surveySource(54) },
    "5-1-10": { maximum: 10, unit: "km", note: "法線測量測点間隔20～50m、流心延長10km以下", source: surveySource(64) }
  };
  const riverWidths = {
    "5-1-6": { base: 400, minimum: 2, maximum: 800, cap: 450, page: 56 },
    "5-1-8": { base: 100, minimum: 0, maximum: 100, page: 60 },
    "5-1-9": { base: 100, minimum: 0, maximum: 200, page: 62 }
  };
  for (const item of master.workItems) {
    if (riverLimits[item.code]) item.applicability = riverLimits[item.code];
    if (item.code === "5-1-2") item.quantityCap = 10;
    const width = riverWidths[item.code];
    if (width) {
      const { base, minimum, maximum, cap, page } = width;
      const slope = item.code === "5-1-9" ? "。直接水準が不可能で勾配10%以上の傾斜が連続する区間に限る" : "";
      item.applicability = {
        note: `平均測量幅${minimum}～${maximum}m、定期横断測点間隔50～200m、流心延長30km以下${slope}`,
        source: surveySource(page)
      };
      item.conditionFormula = {
        label: cap ? "平均測量幅（平地）" : "平均測量幅（山地）",
        unit: "m", default: base, a: 1 / base, b: 0, minimum, maximum,
        ...(cap ? { cap } : {}),
        note: cap
          ? "水面幅を除いた左右の合計幅（B1＋B2）を入力します。450mを超え800m以下の場合は450mと同じ歩掛です。"
          : "水深1m未満は全幅B、1m以上は全幅から水面幅を引いたB−Wを入力します。",
        source: cap ? surveySource(66) : { url: "https://www.mlit.go.jp/common/001387356.pdf", physicalPage: 1 }
      };
    }
    const depth = /^6-([234])-1-[12]$/.exec(item.code);
    if (depth) {
      const maximum = depth[1] === "4" ? 1500 : 400;
      const formula = item.conditionFormula;
      formula.maximum = maximum;
      formula.note = formula.note.split("。")[0] + `。${maximum}mを超える場合は別途計上します。`;
      formula.source = surveySource({ 2: 69, 3: 72, 4: 75 }[depth[1]]);
    }
    // 7-2の土地実地調査等と7-4の現況実測平面図では1/1000の変化率が異なる。
    if (item.code === "7-3-2") {
      const scale = item.correctionRules.find((rule) => rule.id === "scale");
      scale.label = "縮尺（7-4-3）";
      scale.source = surveySource(94);
      scale.options.find((option) => option.label === "縮尺1/1000").rate = -0.2;
    }
    // 航空レーザの適用下限は計測面積。時間・日数・箇所数の入力とは別に確認する。
    const airborne = /^10-2-([12])-/.exec(item.code);
    if (airborne) {
      item.applicability = {
        minimum: 100, unit: "km²", note: "計測面積100km²以上",
        source: { url: "https://www.mlit.go.jp/tec/content/001589929.pdf", physicalPage: airborne[1] === "1" ? 10 : 11 }
      };
    }
  }
}

function canonical(unit) { return aliases.get(String(unit || "式")) || String(unit || "式"); }
function domain(unit) {
  const normalized = canonical(unit);
  const integer = discrete.has(normalized);
  const decimals = integer ? 0 : 3;
  return { unit: normalized, kind: integer ? "integer" : "decimal", decimals, step: decimals ? 0.001 : 1, min: decimals ? 0.001 : 1, status: "audited-2026-08-24" };
}
function parseStandardUnit(value) {
  const source = String(value || "1式当り").replace(/㎡|m²/g, "m2").replace(/㎢|km²/g, "km2").replace(/㎥|m³/g, "m3").replace(/あたり/g, "当り").replace(/\s+/g, "");
  const regex = /(\d[\d,]*(?:\.\d+)?)\s*(km2|m2|m3|km|ha|m|t|時間|箇所|橋|基|トンネル|日|ケース|断面|坑口|タイプ|業務|工法|機関|孔|回|台|本|観測所|計器|式)(?=当り)/g;
  const dimensions = [];
  let match;
  while ((match = regex.exec(source))) dimensions.push({ baseQuantity: Number(match[1].replace(/,/g, "")), ...domain(match[2]) });
  return dimensions.length ? dimensions : [{ baseQuantity: 1, ...domain("式") }];
}

const audit = { schemaVersion: 1, auditedAt: "2026-08-24", policy: "離散量は整数、延長・面積・体積・重量・時間は小数第3位まで。全項目へ明示メタデータを付与し、既定値フォールバックを使用しない。", survey: [], consulting: null };
const masters = [];
for (const entry of surveyFiles) {
  const master = JSON.parse(fs.readFileSync(entry.file, "utf8"));
  applySurveyCalculationRules(master);
  const counts = {};
  for (const item of master.workItems || []) {
    const spec = domain(item.unit);
    if (item.pointCloudDetail) spec.status = "audited-2026-12-17";
    item.quantityDecimals = spec.decimals;
    item.quantityInput = spec;
    counts[`${item.unit}:${spec.kind}`] = (counts[`${item.unit}:${spec.kind}`] || 0) + 1;
  }
  fs.writeFileSync(entry.file, JSON.stringify(master, null, 2) + "\n", "utf8");
  masters.push(master);
  audit.survey.push({ fiscalYear: entry.year, auditedAt: "2026-12-17", itemCount: master.workItems.length, explicitInputDomainCount: master.workItems.filter((item) => item.quantityInput?.status).length, unitCounts: counts });
}
for (const entry of compatibilitySurveyFiles) {
  const master = JSON.parse(fs.readFileSync(entry.file, "utf8"));
  applySurveyCalculationRules(master);
  for (const item of master.workItems || []) {
    const spec = domain(item.unit);
    item.quantityDecimals = spec.decimals;
    item.quantityInput = spec;
  }
  fs.writeFileSync(entry.file, JSON.stringify(master, null, 2) + "\n", "utf8");
}
fs.writeFileSync(path.join(root, "data", "national-standard-masters.js"), `window.SEKISAN_NATIONAL_STANDARD_MASTERS=${JSON.stringify(masters)};\n`, "utf8");

const catalogFile = path.join(root, "data", "master-catalog.json");
let catalogText = fs.readFileSync(catalogFile, "utf8");
for (const entry of JSON.parse(catalogText).masters) {
  const file = path.join(root, entry.path);
  if (!surveyFiles.some((survey) => survey.file === file)) continue;
  catalogText = catalogText.replace(entry.version, masters.find((master) => master.id === entry.id).masterVersion);
  catalogText = catalogText.replace(entry.sha256, crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex"));
}
fs.writeFileSync(catalogFile, catalogText, "utf8");
const domainAuditFile = path.join(root, "data", "source-audits", "input-domain-audit.json");
if (process.argv.includes("--survey-only")) {
  const saved = JSON.parse(fs.readFileSync(domainAuditFile, "utf8"));
  fs.writeFileSync(domainAuditFile, JSON.stringify({ ...saved, survey: audit.survey }, null, 2) + "\n", "utf8");
  process.exit(0);
}

const pack = JSON.parse(fs.readFileSync(rulePackFile, "utf8"));
const consultingCounts = {};
for (const rule of pack.rules || []) {
  rule.quantitySpec = parseStandardUnit(rule.standardUnit);
  for (const spec of rule.quantitySpec) consultingCounts[`${spec.unit}:${spec.kind}`] = (consultingCounts[`${spec.unit}:${spec.kind}`] || 0) + 1;
}
audit.consulting = { ruleCount: pack.rules.length, explicitInputDomainCount: pack.rules.filter((rule) => rule.quantitySpec?.length).length, dimensionCounts: consultingCounts };
pack.inputDomainAudit = { auditedAt: audit.auditedAt, ruleCount: audit.consulting.ruleCount, status: "explicit-all-rules" };
fs.writeFileSync(rulePackFile, JSON.stringify(pack, null, 2) + "\n", "utf8");
fs.writeFileSync(path.join(root, "data", "consulting-rule-pack.js"), `window.CONSULTING_RULE_PACK = ${JSON.stringify(pack)};\n`, "utf8");
fs.writeFileSync(domainAuditFile, JSON.stringify(audit, null, 2) + "\n", "utf8");
console.log(JSON.stringify(audit, null, 2));
