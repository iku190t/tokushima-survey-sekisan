(() => {
const geologySource = (pages) => ({ label: "平成28年度改定 地質調査業務", url: "https://www.mlit.go.jp/common/001122924.pdf", pages });
const landslideSource = { label: "令和4年度改定 地すべり調査の適用範囲・節番号", url: "https://www.mlit.go.jp/tec/content/001476736.pdf", pages: [6, 9] };
const area = { type: "number-limit", id: "surfaceArea", label: "対象総面積", unit: "km²", limit: 0.6 };
const surveyTypes = "伸縮計・傾斜計・パイプ式歪計・挿入式孔内傾斜計と、同時発注の地表地質・ボーリング・弾性波・電気探査・地下水位・間隙水圧・地下水検層・地下水追跡・室内試験が対象です。すべて既存調査の場合は1種目とします。";
function landslide(code, title, pattern, label, unit, factors, limit, page, note = "") {
  return {
    id: "mlit-landslide-" + code, status: "verified-rule", fiscalYearFrom: 2024, fiscalYearTo: 2026,
    serviceType: "geologyAnalysis", presetLabelPattern: pattern, displayName: "地すべり調査 " + code + " " + title,
    title: "地すべり調査　" + title + "の適用条件",
    inputs: [
      { type: "select-rate", id: "count-" + code, label, required: true, inherit: false,
        options: factors.map((factor, index) => ({ value: String(index + 1), label: (index + 1) + unit, rate: (Math.round(factor * 100) - 100) / 100 })) },
      ...(limit ? [limit] : [])
    ],
    calculationNote: note + "同じ条件の業務数を積算数量に入力してください。表の上限を超える場合は別途積み上げます。",
    sources: [geologySource([page]), landslideSource]
  };
}
// 年度別の原表ページ・表番号・行番号を照合する。合計行や類似名を別の工種として使わない。
const source = (label, file, ...pages) => ({ label, url: "https://www.mlit.go.jp/" + (["00198","00186","00158","00146"].some(prefix=>file.startsWith(prefix)) ? "tec/content/" : "common/") + file + ".pdf", pages });
const choice = (id, label, labels, rates = []) => ({
  type: "select-rate", required: true, id, label, inherit: false,
  options: labels.map((text, i) => ({ value: String(i + 1), label: text, rate: rates[i] || 0 }))
});
const dimension = (unit, baseQuantity = 1, max) => ({ unit, baseQuantity, decimals: unit === "m" ? 3 : 0, ...(max ? { max } : {}) });
const linear = (name, unit, a, b, decimals = 2) => ({ type: "linear", input: "quantity1", name, unit, a, b, decimals, label: a + "×" + name + "＋" + b });
function task(preset, name, quantities, inputs, calculationNote, sources, extra = {}) {
  const standardUnit = quantities.map((entry) => entry.baseQuantity + entry.unit + "当り").join("・");
  const presetOverrides = { standardUnit, quantitySpec: quantities };
  if (extra.roles) presetOverrides.roles = extra.roles;
  if (extra.table) {
    const table = extra.table;
    presetOverrides.source = { url: table.url, filename: table.url.split("/").pop(), page: table.pages[0], confidence: "high", fiscalYear: extra.tableYear };
  }
  return {
    id: "mlit-" + preset.id, serviceType: preset.serviceType, displayName: name, title: name + "の適用条件",
    status: extra.status || "verified-rule", inputs, calculationNote, sources, presetOverrides,
    method: extra.method, quantityFormula: extra.quantityFormula
  };
}

const softMethods = [
  ["地盤破壊（円弧すべり）", 0.165, 0.835, 11], ["地盤変形（簡便法）", 0.106, 0.894, 6],
  ["地盤圧密（一次元解析）", 0.085, 0.915, 21], ["地盤液状化（簡便法）", 0.045, 0.955, 8]
];
function softGround(preset, row) {
  const method = softMethods[row - (row < 8 ? 3 : 8)];
  const name = method ? (row < 8 ? "現況 " : "対策後 ") + method[0] : ({ 1: "解析計画", 2: "現地踏査", 7: "検討対策工法の選定", 12: "最適工法の決定", 13: "照査" })[row];
  if (!name) return null;
  const inputs = [{ type: "number-limit", id: "groundDepth", label: "軟弱地盤の深さ", unit: "m", limit: 60 }];
  if (row === 7 || row === 12) inputs.push(choice("count-method", "選定した工法数", ["1工法", "2工法", "3工法", "4工法", "5工法", "6工法"].slice(row === 12 ? 1 : 0)));
  const table = preset.fiscalYear === 2024 ? geologySource([27]) : source("令和7年度改定 地質調査業務", "001984382", 3);
  const note = "道路・河川関係の軟弱地盤が対象です。深さによる増減や他業務との同時発注による現地踏査の低減は行いません。" +
    (method ? "実際の検討断面数（" + method[3] + "断面まで）から表4.1の総合補正倍率を求め、標準人工に一度だけ掛けます。" : "同じ条件の業務数を入力してください。") +
    "中間打合せは別途計上します。電子成果品作成費は本業務の直接人件費の4％、千円未満切捨て、上限40万円です。";
  return task(preset, "軟弱地盤技術解析 4-2-1 " + name, [method ? dimension("断面", 1, method[3]) : dimension("業務")], inputs, note,
    [table, source("令和6年度改定 表4.1・電子成果品作成費", "001984390", 4),
      ...(preset.fiscalYear === 2026 ? [source("令和8年度改定 解析内容", "001867428", 3)] : [])],
    { table, tableYear: preset.fiscalYear === 2024 ? 2016 : 2025, quantityFormula: method ? linear("検討断面数", "断面", method[1], method[2]) : null });
}

const saboPreliminary = ["設計計画", "基本事項検討", "配置設計", "本体工設計", "基礎工検討", "景観検討", "概算工事費算出", "最適案の選定", "施工計画検討", "照査", "総合検討", "報告書作成"];
const saboDetail = ["設計計画", "基本事項決定", "本堰堤工（透過型）", "本堰堤工（不透過型）", "副堰堤工・垂直壁", "水叩き工", "側壁護岸工", "床固工", "流末処理工（護岸工含む）", "基礎工設計", "景観設計", "施工計画", "仮設構造物設計", "数量計算", "照査", "総合検討", "報告書作成"];
function sabo(preset, row, detail) {
  const name = (detail ? saboDetail : saboPreliminary)[row - 1];
  if (!name) return null;
  const inputs = [{ type: "number-limit", id: "damHeight", label: "堰堤高 H", unit: "m", limit: 15, exclusive: true }];
  if (detail) {
    const types = ["透過型（コンクリート・鋼製スリット）", "不透過型"];
    inputs.push(choice("count-damType", "重力式の区分", row === 3 || row === 4 ? [types[row - 3]] : types));
  }
  const unit = detail && row === 9 ? dimension("m", 10) : dimension(detail && [6, 7].includes(row) ? "箇所" : "基");
  const note = detail ? "重力式の対象工種だけを積み上げます。本堰堤工は型式を選び、重複を避けます。設計計算は各項目に含みます。現地踏査は別途、主任技師0.5・技師A1・B1.5・C1人を計上します。" :
    "堰堤高15m未満が対象です。現地踏査が必要な場合は別途、技師A1.5・B1人を計上します。";
  return task(preset, (detail ? "15-1-2 砂防堰堤詳細設計 " : "15-1-1 砂防堰堤予備設計 ") + name, [unit], inputs, note, [source("平成29年度改定 砂防堰堤設計", "001177726", detail ? 11 : 10)]);
}

function underpass(preset, row) {
  const name = (preset.originalLabel || preset.label).split("標準歩掛 ")[1]?.replace(/ 電源施設$/, row === 18 ? "" : " 電源施設").replace(/ 工程計画$/, row > 21 ? "" : " 工程計画");
  if (!name || row > 25) return null;
  const inputs = [choice("count-crossing", "適用範囲", ["車道横断・広場なし・各部の断面数が範囲内"])];
  if (row === 1) inputs.push(choice("count-preliminary", "予備設計", ["あり", "なし"], [0, 0.2]));
  if ([3, 22, 23].includes(row)) inputs.push(choice("count-alignment", "平面形状", ["直線型以外", "直線型"], [0, ({ 3: -0.4, 22: -0.3, 23: -0.25 })[row]]));
  if (row === 7) inputs.push(choice("count-foundation", "基礎形式", ["直接基礎", "置換基礎を検討"], [0, 0.3]));
  if ([19, 20, 21].includes(row)) inputs.push(choice("count-service", "道路供用区分", ["供用中", "未供用道路（バイパス）"], [0, -0.25]));
  return task(preset, "9-1-3 地下横断歩道詳細設計 " + name, [dimension("箇所")], inputs,
    "車道横断の詳細設計でBOX部4、連結部2、出入口部4断面までが対象です。上屋は標準形状、排水はポンプ、防犯は非常警報を想定します。広場部のある地下道、杭基礎、監視カメラ、パースは別途。電子計算機使用料2％を対象人工から計上します。",
    [source("平成27年度改定 適用範囲・工種別補正", "001082831", 76, 78), source("平成28年度改定 地下横断歩道の歩掛", "001122927", 69)]);
}

const sluiceSteps = ["設計計画", "現地踏査", "基本事項の決定", "景観設計", "設計条件の確認", "基礎工", "本体工", "ゲート工及び操作室", "高水護岸・低水護岸及び土工等", "施工計画", "仮設構造物設計", "数量計算", "パース作成", "照査", "報告書作成"];
function sluice(preset, tableIndex, row, flexible) {
  const name = tableIndex === 1 ? sluiceSteps[row - 1] : row === 1 && ({ 2: "加算・景観設計（特別の検討）", 3: "加算・構造設計（置換基礎）", 4: "加算・施工計画（置換基礎）" })[tableIndex];
  if (!name) return null;
  const inputs = [
    { type: "number-limit", id: "designFlow", label: "計画流量", unit: "m³/s", limit: 50 },
    choice("count-section", "K1 一連当りの内空断面積", flexible ? ["2～7m²", "2m²未満"] : ["5m²以下"], [0, -0.05]),
    choice("count-channels", "K2 連数", ["1連", "2連", "3連"], [0, 0.15, 0.3]),
    flexible ? choice("count-length", "K3 管長", ["11m未満", "11m以上23m未満", "23m以上35m未満", "35m以上46m未満", "46m以上58m未満", "58m以上70m未満", "70m以上74m以下"], [-0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15])
      : choice("count-spans", "K4 スパン", ["1スパン", "2スパン", "3スパン", "4スパン", "5スパン"], [-0.05, 0, 0.05, 0.1, 0.15])
  ];
  const page = flexible ? 79 : 80;
  const table = source("平成28年度改定 樋門詳細設計", "001122927", tableIndex === 4 ? page + 1 : page, 78);
  return task(preset, "14-1-3 樋門詳細設計 " + (flexible ? "柔構造 " : "剛支持直接基礎 ") + name, [dimension("箇所")], inputs,
    "堤防横断のRC樋門にK1×K2×" + (flexible ? "K3" : "K4") + "を適用。標準設計利用時は対象外です。予備設計がなく基本事項も検討する場合、指定仮設、鋼矢板式二重締切堤等は別途計上します。パースは必要時のみ、特別な景観検討と置換基礎は加算項目を選択してください。電子計算機使用料2％を計上します。",
    [table, source("平成27年度改定 樋門の補正係数", "001082831", 108), source("令和2年度改定 パースの扱い", "001331748", flexible ? 6 : 7)], { method: "product", table, tableYear: 2016 });
}

// 原表の「延人日数」列を使う。1観測所等の見出しの1や編成人員を人工に加えない。
// 職種順は測量主任技師・測量技師・測量技師補・測量助手。
const stationDays = [
  ["作業計画", "業務", 0, 1.1, 2], ["初回打合せ", "回", 0.5, 0.5], ["中間打合せ", "回", 0, 0.5, 0.5], ["成果品納入時", "回", 0.5, 0.5],
  ["定期点検報告", "回", 0, 0.3, 0.3], ["総合点検報告", "回", 0, 0.4, 0.4], ["現地調査", "観測所", 0, 0, 0.2, 0.2],
  ["定期保守点検 雨量計", "計器", 0, 0, 0.08, 0.08], ["定期保守点検 水位計", "計器", 0, 0, 0.07, 0.07],
  ["定期保守点検 水位観測所内移動", "観測所", 0, 0, 0.03, 0.03], ["定期保守点検 地下水位計", "計器", 0, 0, 0.06, 0.06], ["定期保守点検 その他", "計器", 0, 0, 0.06, 0.06],
  ["総合保守点検 雨量計", "計器", 0, 0, 0.12, 0.12], ["総合保守点検 水位計", "計器", 0, 0, 0.17, 0.17],
  ["総合保守点検 水位観測所内移動", "観測所", 0, 0, 0.03, 0.03], ["総合保守点検 地下水位計", "計器", 0, 0, 0.09, 0.09], ["総合保守点検 その他", "計器", 0, 0, 0.13, 0.13],
  ["冬季閉局による雨量計の設置・撤去", "台", 0, 0, 0.1, 0.1], ["水位標の交換", "本", 0, 0, 0.2, 0.2],
  ["観測所台帳の更新", "観測所", 0, 0, 0.5, 0.9], ["報告書作成", "計器", 0, 0.1, 0.4, 0.5]
];
const archiveDays = [
  ["計画準備", "業務", 0, 0.9, 1.3], ["初回打合せ", "回", 0, 0.5, 0.5], ["中間打合せ", "回", 0, 0, 0.5, 0.5], ["成果品納入時", "回", 0, 0.5, 0.5],
  ["デジタル自記紙 雨量", "観測所", 0, 0, 0.01, 0.22], ["デジタル自記紙 水位", "観測所", 0, 0, 0.01, 0.23],
  ["デジタル自記紙 地下水位", "観測所", 0, 0, 0.05, 0.39], ["デジタル自記紙 風速", "観測所", 0, 0, 0.1, 0.5],
  ["グラフ自記紙 雨量", "観測所", 0, 0, 0.07, 0.27], ["グラフ自記紙 水位", "観測所", 0, 0, 0.11, 0.27],
  ["グラフ自記紙 地下水位", "観測所", 0, 0, 0.14, 0.73], ["グラフ自記紙 風速", "観測所", 0, 0, 0.17, 0.29],
  ["自記紙の整理保存", "計器", 0, 0, 0, 0.04], ["観測値のWISEF変換", "観測所", 0, 0, 0, 0.02],
  ["観測値の補正 雨量", "観測所", 0, 0, 0.06, 0.06], ["観測値の補正 水位", "観測所", 0, 0, 0.06, 0.07],
  ["標準照査 雨量MQC", "観測所", 0, 0, 0.04, 0.03], ["標準照査 水位MQC", "観測所", 0, 0, 0.06, 0.04],
  ["報告書作成", "観測所", 0, 0.1, 0.4, 0.5],
  ["標準照査 雨量AQC", "観測所", 0, 0, 0.03], ["標準照査 水位AQC", "観測所", 0, 0, 0.03],
  ["統計資料の作成 雨量", "観測所", 0, 0, 0.2], ["統計資料の作成 水位", "観測所", 0, 0, 0.2],
  ["水文水質データベース登録", "観測所", 0, 0, 1]
];
function hydrology(preset, row, station) {
  const entry = (station ? stationDays : archiveDays)[row - 1];
  if (!entry) return null;
  const [name, unit, ...days] = entry;
  const roles = Object.fromEntries(["surveyChief", "surveyEngineer", "surveyAssistantEngineer", "surveyAssistant"].flatMap((key, i) => days[i] ? [[key, days[i]]] : []));
  const dims = [dimension(unit)];
  const report = station ? row === 21 : row === 19;
  const field = station && row >= 7 && row <= 17;
  const registration = !station && row === 24;
  const monthly = !station && ((row >= 5 && row <= 18) || row === 20 || row === 21);
  if (monthly) dims.push(dimension("月"));
  if (registration) dims.push(dimension("回"));
  const formula = registration ? linear("観測所数", "観測所", 0.02, 2.65, 2) : report && (station ? linear("計器数", "計器", 0.22, 17.97, 2) : linear("観測所数", "観測所", 0.005, 10.67, 3));
  const note = registration ? "工数Mp＝0.02×観測所数＋2.65に登録回数を掛け、測量技師補の人工を算出します。" :
    report ? "同一業務の" + formula.name + "を一括入力します。工数Mp＝" + formula.label + "に職種別の配分率（測量技師10％・測量技師補40％・測量助手50％）を掛けます。" :
    field ? "同一コース・同一回の計器別作業と水位観測所内移動を合計し、往復等の移動時間÷8を一度だけ加えて必要回数を掛けます。移動の重複を避け、算出した職種別人工と根拠を入力してください。" :
    monthly ? "対象" + unit + "数と対象月数を掛けます。対象月数が異なる場合は分けて入力してください。観測値の補正は補正が必要な分のみです。" :
    row <= 6 ? "計画と打合せは同一業務内で重複させず、打合せ・報告は実際の回数で計上します。" :
    "対象台数・本数・観測所数を入力します。台帳更新には写真撮影等の外業は含みません。";
  return task(preset, (station ? "水文観測所保守点検 5-1-16 " : "水文資料整理 5-4-14 ") + name, dims, [], note + "材料費など必要な直接経費は別途計上します。",
    [source("平成30年度改定 水文観測業務・標準歩掛", "001234722", station ? 2 : 5), source("水文観測業務の作業工数", "001234723", ...(station ? [3, 4, 5, 6, 7, 8, 9] : [29, 30, 31, 32, 33]))],
    { roles, status: field ? "manual-only" : "verified-rule", quantityFormula: formula || null });
}

// 護岸の原表は1行に片岸と両岸の2列組。既存データの両岸に、欠落していた片岸を補う。
// 主任技師、技師A、技師B、技師C、技術員。小計・合計は工種に含めない。
const singleBank = {
  1: ["設計計画", 0.5, 0.5, 1], 2: ["現地踏査", 0.5, 1, 1],
  3: ["法線等の見直し検討", 0, 1, 1], 4: ["護岸の配置計画", 0, 0.5, 1, 1], 5: ["構造物との取付検討", 0, 0.5, 0.5, 0.5],
  7: ["景観検討", 0.5, 0.5, 0.5], 8: ["基礎工検討諸元設定", 0, 0.5, 0.5, 1.5], 9: ["安定計算", 0, 0.5, 1, 1],
  11: ["階段工等", 0, 0, 0.5, 0.5], 12: ["排水管渠", 0, 0, 0.5, 0.5], 13: ["その他施設", 0, 0.5, 0.5, 0.5],
  15: ["施工計画", 0, 1.5, 2, 0.5], 16: ["仮設計画", 0, 0.5, 1, 1], 17: ["図面作成", 0, 0, 1.5, 2.5, 6.5],
  18: ["パース作成", 0, 0.5, 1, 1], 19: ["数量計算", 0, 0, 0.5, 1.5, 2.5], 20: ["照査", 0.5, 0.5, 1.8, 0.8], 21: ["報告書作成", 0.5, 1, 1]
};
function revetment(preset, row, single) {
  if (!singleBank[row]) return null;
  const [name, ...days] = singleBank[row];
  const roles = single ? Object.fromEntries(["designLead", "designEngineerA", "designEngineerB", "designEngineerC", "designTechnician"].flatMap((key, i) => days[i] ? [[key, days[i]]] : [])) : preset.roles;
  const table = preset.fiscalYear === 2024 ? source("令和2年度改定 護岸詳細設計", "001331748", 8) : source("令和7年度改定 護岸詳細設計", "001984383", 11);
  return task(preset, "14-3-3 護岸詳細設計 " + (single ? "片岸 " : "両岸 ") + name, [dimension("m", 200, 1400)], [
    choice("bankGround", "K2 基礎地盤", ["一般地盤", "軟弱地盤（基準該当層が3m以上）"], [0, 0.08]),
    choice("count-stations", "K3 測点間隔", ["20～25m", "40～50m"], [0, -0.19]),
    choice("bankDistrict", "K4 地域区分", ["一般地区", "市街化地区（小構造物・変化点が多い地区）"], [0, 0.13])
  ], "取付けを含む設計延長は1,400mまで。200mの標準人工にK1×K2×K3×K4を掛けます。両岸は左右同型・同条件の同時設計に限り、延長を倍にしません。多自然型や築堤単独は別途。パースは必要時のみ計上します。",
  [table, source("令和6年度改定 護岸の適用条件", "001984391", 2), source("平成27年度改定 護岸の補正式", "001082831", 114)],
  { table, tableYear: preset.fiscalYear === 2024 ? 2020 : 2025, method: "product", roles, quantityFormula: linear("K1 設計延長", "m", 0.0025, 0.5) });
}

// 元の表にある月単位のAQC照査、統計資料、登録も年度を揃えて候補に含める。
function additionalPresets(rules) {
  const ids = new Set(rules.map((preset) => preset.id));
  const additions = [];
  function add(base, id) {
    if (!base || ids.has(id)) return;
    const preset = { ...base, id };
    const rule = resolvePreset(preset, preset.fiscalYear);
    if (!rule) return;
    additions.push({ ...preset, ...rule.presetOverrides, label: rule.displayName });
    ids.add(id);
  }
  for (const year of [2024, 2025, 2026]) {
    const designPrefix = "design-" + year + "-" + [270, 274, 275][year - 2024];
    for (const row of Object.keys(singleBank)) add(rules.find((r) => r.id === designPrefix + "-1-" + row), designPrefix + "-2-" + row);
    const water = "planning-" + year + "-" + [334, 338, 351][year - 2024] + "-1-";
    const archive = rules.find((r) => r.id === water + "17");
    for (let row = 20; row <= 24; row++) add(archive, water + row);
  }
  return additions;
}

// 橋梁詳細設計 8-2-1・8-2-2。原表順の橋長補正式 aL+b (%) と平成28年度改定の掲載頁。
const bridgeEquations = [
  [2.541,87.30,43],[1.743,78.21,43],[1.532,80.85,44],[0.673,68.03,44],[0.686,55.41,44],[0.708,84.07,45],
  [2.132,73.35,45],[1.705,65.90,45],[1.434,74.91,46],[0.980,77.95,46],[0.835,72.86,46],[0.608,71.12,47],
  [0.565,68.93,47],[0.461,63.12,47],[0.437,81.43,48],[0.424,70.32,48],[0.366,53.34,49],[0.304,55.92,49],
  [1.599,68.02,50],[1.523,69.54,50],[0.936,76.60,51],[0.827,73.12,51],[0.547,69.92,51],[0.493,76.58,52],
  [0.496,76.44,52],[0.452,75.14,52],[0.396,49.51,53],[0.392,71.58,53],[0.383,51.17,53],[0.308,83.06,54],
  [0.279,34.44,54],[0.271,62.06,54],[0.261,34.10,55],[0.243,47.76,55],[0.209,43.57,56]
];
function bridge(preset, page, table) {
  const year = preset.fiscalYear;
  const label = preset.originalLabel || preset.label;
  const common = page + (year === 2026 ? 0 : 1);
  const base = page + (year === 2024 ? 5 : year === 2025 ? 1 : 0);
  const prefix = "8-2 橋梁詳細設計 ";
  const notes = source("橋梁詳細設計の運用・計算例", "001122930", 48,49,50,51);
  const separate = "景観・仮設・仮橋設計は別途。電子計算機使用料は基本構造物の補正前の直接人件費の2％です。";
  const keys = year === 2024
    ? "201-1 201-2 202-1 202-2 202-3 203-1 203-2 203-3 204-1 204-2 204-3 205-1 205-2 205-3 206-1 206-2 206-3 207-1 208-1 208-2 209-1 209-2 209-3 210-1 210-2 210-3 211-1 211-2 211-3 212-1 212-2 212-3 213-1 213-2 213-3"
    : "202-1 202-2 203-1 203-2 204-1 204-2 205-1 205-2 206-1 206-2 206-3 207-1 207-2 208-1 208-2 209-1 209-2 210-1 211-1 211-2 212-1 212-2 212-3 213-1 213-2 213-3 214-1 214-2 215-1 215-2 216-1 216-2 217-1 217-2 218-1";
  const i = keys.split(" ").indexOf((year === 2025 ? page + 1 : page) + "-" + table);
  if (i >= 0) {
    const range = label.match(/(\d*)~(\d+)m\)/);
    if (!range) return null;
    const [a,b,p] = bridgeEquations[i];
    const revision = year >= 2025 && ({3:4,4:4,5:5,12:5,13:6,15:6,16:7,17:7,26:8,28:8,31:9,32:9,33:10,34:10})[i];
    const src = revision ? source("令和7年度改定 上部工", "001984383", revision) : source("平成28年度改定 上部工", "001122927", p);
    const spans = /3径間連続/.test(label) && i !== 5;
    const ranges = (spans ? [6,10,13,15,19] : [10]).map(k => [Number(range[1])*k/10, Number(range[2])*k/10]);
    const inputs = [choice("count-structure","構造物区分",["基本構造物","類似構造物（補正後×0.65）","標準設計・JIS桁（他の補正を適用せず×0.6）"])];
    if (spans) inputs.push(choice("count-spans","径間数と適用橋長", ranges.map(([min,max],j) => (j+2)+"径間 "+min+"～"+max+"m"),[-0.1,0,0.05,0.2,0.25]));
    inputs.push({ type:"number-limit", id:"bridgeLength", label:"橋長 L", min:ranges[0][0] || 0.001, limit:ranges[ranges.length-1][1], unit:"m" });
    if (i) inputs.push(choice("count-prelim","予備設計",["あり","なし"],[0,0.05]));
    inputs.push(choice("count-shape","形状（最大の補正だけを選択）",["標準・斜角70～90°","斜角70°未満","幅員方向バチ形","桁の曲線形"],[0,0.10,0.30,0.80]));
    const name = prefix + "上部工 " + label.slice(label.indexOf("(")).replace(/予備あり$/,"");
    const note = "橋長補正＝"+a+"×L＋"+b+"（％）。同一の橋種・幅員・橋長は1橋のみ。類似は同一橋種・同一補正の場合に分けて入力。床版だけで対応できる曲線・バチ形は加算対象外。鋼橋は疲労設計を含み、不要な場合は別途検討します。表外の径間・橋長、応力計算が必要な付属物、架設計画は別途。" + separate;
    return { ...task(preset,name,[dimension("橋")],inputs,note,[src,source("上部工の補正","001082831",60,61),source("類似構造物・標準設計","001279051",5),source("電子計算機使用料と橋長補正","001279053",6),notes],{table:src,tableYear:revision ? 2025 : 2016}), bridge:{kind:"upper",a,b,ranges} };
  }
  const pg = ({221:[57,57,58],222:[58,58,59],224:[60,60,61],225:[61,61,62],227:[63,63,64],229:[65,65,65],230:[66,66,66]})[base]?.[table-1];
  if (pg) {
    const revised = [221,227].includes(base) && table === 2;
    const src = revised ? source("令和5年度改定 橋台・基礎","001589931",3) : source("平成28年度改定 下部・基礎","001122927",pg);
    const name = prefix + (base <= 222 ? "橋台工" : base <= 225 ? "橋脚工" : base === 227 ? "橋台基礎工" : "橋脚基礎工") + label.slice(label.indexOf("["));
    const inputs = [choice("count-structure","構造物区分",["基本構造物（各形式の1基目）","類似構造物（2基目以降）"],[0,-0.3])];
    const note = "同型式で幅・高さが異なる場合は基本1基と類似分を分けて入力。上部反力・躯体幅・高さ・形式が全て同じ場合は1基のみ。基礎は杭種・杭径も同じ場合に類似とし、杭長・本数は問いません。" + separate;
    return {...task(preset,name,[dimension("基")],inputs,note,[src,source("下部工・基礎工の補正","001082831",67,72,73),notes],{table:src,tableYear:revised ? 2023 : 2016}),bridge:{kind:"lower"}};
  }
  if (base === 233 && table === 1) {
    const src = source("令和5年度改定 架設計画","001589931",4);
    return task(preset,prefix+"架設計画",[dimension("工法")],[choice("count-method","架設計画の区分",["Ⅲ 標準","Ⅰ 仮設部材の応力・安定計算が必要で断面決定要因外","Ⅱ 同計算が必要で断面決定要因"],[0,0.9,1.47])],
      "支保工を必要としないトラック・クローラクレーンによる簡易な直接架設は上部工に含みます。特殊工法、迂回路は別途。",[src,source("架設計画の区分","001226642",1)],{table:src,tableYear:2023});
  }
  const name = common === 200 ? ({2:"座標計算",3:"施工計画",4:"動的照査（2次元）"})[table] : common === 201 ? ({1:"関係機関との協議資料作成",2:"現地踏査"})[table] : "";
  if (!name) return null;
  const revised = common === 200 && year >= 2025;
  const src = revised ? source("令和7年度改定 橋梁詳細設計","001984383",3) : source("橋梁詳細設計の共通作業","001466853",4);
  return task(preset,prefix+name,[dimension(common===200?"橋":"業務")],common===201 ? [choice("count-bridges","対象橋数（1業務）",["1橋","2橋"])] : [],
    "1構造体で1橋。上下線は一体で1橋、独立の場合は2橋。対象は基準書の適用橋種・橋長に限ります。協議資料は必要な場合のみ、動的照査は2次元のみ適用します。",[src,notes],{table:src,tableYear:revised ? 2025 : 2022});
}

function resolvePreset(preset, year) {
  if (preset?.verificationStatus !== "source-table-crosschecked" || preset.fiscalYear !== year || ![2024, 2025, 2026].includes(year)) return null;
  const parts = preset.id?.split("-");
  if (parts?.length !== 5 || parts[0] !== preset.serviceType || Number(parts[1]) !== year) return null;
  const [, , page, table, row] = parts.map(Number);
  const edition = year - 2024;
  if (preset.serviceType === "geologyAnalysis" && preset.familyCode === "4-2" && table === 1 && page === [121, 121, 122][edition]) return softGround(preset, row);
  if (preset.serviceType === "planning" && table === 1) {
    if (preset.familyCode === "5-1" && page === [312, 316, 326][edition]) return hydrology(preset, row, true);
    if (preset.familyCode === "5-4" && page === [334, 338, 351][edition]) return hydrology(preset, row, false);
  }
  if (preset.serviceType === "design") {
    if (preset.familyCode === "8-2" && row === 1) return bridge(preset,page,table);
    const offset = [0, 4, 5][edition];
    const base = page - offset;
    // 見出し文字だけで判定しない。実際に職種別の足し上げと一致する原表行に限定。
    const totals = { 233: [26], 250: [13], 263: [16], 264: [16], 270: [6, 10, 14, 22], 272: [13], 273: [18], 278: [12] };
    if (table === 1 && totals[base]?.includes(row) && /合計|小計/.test(preset.originalLabel || preset.label)) {
      return { id: "total-" + preset.id, status: "subtotal", inputs: [], sources: [] };
    }
    if (preset.familyCode === "14-3" && base === 270 && [1, 2].includes(table)) return revetment(preset, row, table === 2);
    if (preset.familyCode === "15-1" && table === 1 && (base === 272 || base === 273)) return sabo(preset, row, base === 273);
    if (preset.familyCode === "9-1" && table === 1 && base === 233) return underpass(preset, row);
    if (preset.familyCode === "14-1" && (base === 263 || base === 264)) return sluice(preset, table, row, base === 263);
  }
  return null;
}

window.CONSULTING_CONDITION_RULES = {
  schemaVersion: 1,
  resolvePreset,
  additionalPresets,
  auditedAt: "2026-12-17",
  rules: [
    {
      id: "mlit-road-rest-area", status: "verified-rule", fiscalYearFrom: 2024, fiscalYearTo: 2026,
      serviceType: "design", presetLabelPattern: "4-[12]-[1-4] (?:サービス|パーキング)エリア(?:予備|詳細)設計",
      title: "道路休憩施設設計の地形補正（4-2-5）",
      inputs: [{ type: "select-rate", id: "terrain", label: "地形区分", required: true,
        help: "山地は切土高7m以上、急峻山地は20m以上が目安です。",
        options: [
          { value: "flat", label: "平地", rate: 0 }, { value: "hilly", label: "丘陵地", rate: 0 },
          { value: "mountain", label: "山地", rate: 0.15 }, { value: "steep", label: "急峻山地", rate: 0.30 }
        ] }],
      calculationNote: "予備・詳細とも上り線と下り線を分けて、ランプと通り抜け車道のノーズ間距離を入力します。",
      sources: [{ label: "平成28年度改定 道路休憩施設設計", url: "https://www.mlit.go.jp/common/001122927.pdf", pages: [17, 18, 19, 20] }]
    },
    {
      id: "mlit-boring-plan", status: "verified-rule", fiscalYearFrom: 2024, fiscalYearTo: 2026,
      serviceType: "geologyAnalysis", presetLabelPattern: "2-7-2 計画準備", displayName: "機械ボーリングの解析等調査 2-7-2 計画準備",
      title: "機械ボーリングの解析等調査業務の計画準備", inputs: [],
      calculationNote: "機械ボーリングの解析等調査を含む業務の計画立案・業務計画書作成に適用します。2-7-3の試験種目別補正は計画準備には適用しません。",
      sources: [{ label: "令和6年度改定 地質調査業務", url: "https://www.mlit.go.jp/tec/content/001984390.pdf", pages: [3] }]
    },
    ...["発破法", "スタッキング法"].map((method, index) => ({
      id: "mlit-seismic-preparation-" + (index + 1), status: "verified-rule", fiscalYearFrom: 2024, fiscalYearTo: 2026,
      serviceType: "geologyGeneral", presetLabelPattern: "3-5-1 準備費 現場準備及び後片付け" + (index ? " \\[表2\\]$" : "$"),
      displayName: "間接調査費 3-5-1 準備費 " + method + "（現場準備及び後片付け）",
      title: method + "　測線延長による補正", inputs: [], allowMarketQuote: true,
      quantityFormula: { type: "linear", input: "quantity1", a: index ? 0.674 : 0.489, b: index ? 0.326 : 0.511, decimals: 2,
        label: index ? "0.674×測線延長(km)+0.326" : "0.489×測線延長(km)+0.511" },
      calculationNote: "測線延長から求めた係数を小数第2位に丸め、標準人工に1回だけ掛けます。" + (index ? "地権者交渉を含みます。" : "火工所の設置撤去、火薬作業申請、地権者交渉、発破孔埋戻しを含みます。"),
      sources: [geologySource([25])]
    })),
    landslide("5-2", "計画準備", "5-2 計画準備", "調査種目数", "種目", [1, 1.1, 1.2, 1.4, 1.5, 1.6, 1.7], area, 29, surveyTypes),
    landslide("5-5-1", "地盤特性検討", "5-5-1 地盤特性検討", "検討箇所数", "箇所", [1, 1.6, 2.1, 2.7], area, 34),
    landslide("5-5-2", "機構解析", "5-5-2 機構解析", "解析ブロック数", "ブロック", [1, 1.3, 1.6, 1.9, 2.2], area, 34),
    landslide("5-5-3", "安定解析", "5-5-3 安定解析", "解析断面数", "断面", [1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.6],
      { type: "number-limit", id: "totalLength", label: "断面の総延長", unit: "km", limit: 4 }, 34),
    landslide("5-5-4", "対策工法選定", "5-5-4 対策工法選定 対策工法選定$", "選定箇所数", "箇所", [1, 1.5, 2], area, 35),
    landslide("5-6", "報告書作成", "5-5-4 対策工法選定 報告書作成$", "調査結果資料の種目数", "種目", [1, 1.1, 1.2, 1.2, 1.3, 1.4, 1.5], null, 35,
      "既存資料を除いて数えます。" + surveyTypes),
    {
      id: "mlit-road-concept-design-correction",
      fiscalYearFrom: 2015,
      serviceType: "design",
      presetLabelPattern: "道路概略設計[（(][AB][）)]",
      title: "道路概略設計の標準歩掛補正",
      aggregation: "additive",
      status: "verified-rule",
      inputs: [
        {
          id: "terrain",
          type: "select-rate",
          label: "地形区分",
          required: true,
          options: [
            { value: "flat", label: "平地", rate: 0 },
            { value: "hilly", label: "丘陵地", rate: 0.05 },
            { value: "urban", label: "市街地", rate: 0.10 },
            { value: "mountain", label: "山地", rate: 0.10 },
            { value: "steep", label: "急峻山地", rate: 0.20 }
          ]
        },
        { id: "provisionalPlan", type: "boolean-rate", label: "暫定計画を行う", rate: 0.15 },
        { id: "splitDeliverables", type: "boolean-rate", label: "工区ごとに成果品を分割", rate: 0.05 }
      ],
      calculationNote: "地形と該当する追加条件の補正係数を加算し、標準歩掛に乗じます。",
      sources: [
        { label: "平成23年度版 第3編 設計業務等 1-1-3・1-4", url: "https://www.mlit.go.jp/common/001068100.pdf", pages: [13, 20] },
        { label: "平成27年度改定内容（3） 道路概略設計補正の現行節番号", url: "https://www.mlit.go.jp/common/001082831.pdf", pages: [3] }
      ]
    },
    {
      id: "mlit-road-preliminary-design-correction",
      fiscalYearFrom: 2016,
      serviceType: "design",
      presetLabelPattern: "道路予備(?:修正)?設計[（(][AB][）)]",
      title: "道路予備・予備修正設計の標準歩掛補正",
      aggregation: "additive",
      status: "verified-rule",
      quantityFormula: { type: "linear", input: "quantity1", a: 0.8, b: 0.2, label: "0.8×設計延長(km)+0.2", fiscalYearFrom: 2026, excludeLabelPattern: "予備修正", upperExclusive: 1 },
      inputs: [
        {
          id: "terrain",
          type: "select-rate",
          label: "地形区分",
          required: true,
          options: [
            { value: "flat", label: "平地", rate: 0 },
            { value: "hilly", label: "丘陵地", rate: 0.05 },
            { value: "urban", label: "市街地", rate: 0.15 },
            { value: "mountain", label: "山地", rate: 0.15 },
            { value: "steep", label: "急峻山地", rate: 0.25 }
          ]
        },
        {
          id: "lanes",
          type: "select-rate",
          label: "車線数",
          required: true,
          options: [
            { value: "1-2", label: "1～2車線", rate: -0.05 },
            { value: "3-4", label: "3～4車線", rate: 0 },
            { value: "5-6", label: "5～6車線", rate: 0.05 },
            { value: "7-8", label: "7～8車線", rate: 0.10 }
          ]
        },
        { id: "multipleSection", type: "boolean-rate", label: "複断面（同一中心線で縦断線形を複数設計）", rate: 0.15 },
        { id: "provisionalPlan", type: "boolean-rate", label: "暫定計画を行う", rate: 0.15 },
        { id: "sidewalk", type: "boolean-rate", label: "歩道等（幅4m未満の側道を含む）を設計", rate: 0.05 },
        { id: "environmentalFacility", type: "boolean-rate", label: "力学計算を要しない道路環境関連施設を設計", rate: 0.05 },
        { id: "specialSlope", type: "boolean-rate", label: "力学計算を要しない特殊法面を道路設計と一体で設計", rate: 0.05 },
        { id: "splitDeliverables", type: "boolean-rate", label: "工区ごとに成果物を分割", rate: 0.10 },
        { id: "softGround", type: "boolean-rate", label: "軟弱地盤の路床入替・在来地盤改良等を含む", rate: 0.05 }
      ],
      calculationNote: "地形・車線数を含む該当補正係数をすべて加減算し、標準歩掛に乗じます。適用区間が異なる補正は区間ごとに分けて算定します。",
      sources: [
        { label: "平成23年度版 第3編 設計業務等 1-2-5・1-4", url: "https://www.mlit.go.jp/common/001068100.pdf", pages: [17, 20] },
        { label: "平成28年度改定内容（3） 道路予備・予備修正設計", url: "https://www.mlit.go.jp/common/001122927.pdf", pages: [4, 5, 6, 7] },
        { label: "令和8年度改定 予備設計A・Bの短区間式（新旧対照）", url: "https://www.mlit.go.jp/tec/content/001867429.pdf", pages: [3, 4] }
      ]
    },
    {
      id: "mlit-road-detailed-design-correction",
      fiscalYearFrom: 2017,
      serviceType: "design",
      presetLabelPattern: "道路詳細設計[（(][AB][）)]",
      title: "道路詳細設計の標準歩掛補正",
      aggregation: "additive",
      status: "verified-rule",
      quantityFormula: { type: "linear", input: "quantity1", a: 0.5, b: 0.5, label: "0.5×設計延長(km)+0.5", upperExclusive: 1 },
      inputs: [
        {
          id: "terrain",
          type: "select-rate",
          label: "地形区分",
          required: true,
          help: "市街地は計画道路付近の家屋密度がおおむね60％以上の場合。切土高さ等の区分目安は出典の『補正の適用』を確認してください。",
          options: [
            { value: "flat", label: "平地", rate: 0 },
            { value: "hilly", label: "丘陵地", rate: 0.10 },
            { value: "mountain", label: "山地", rate: 0.15 },
            { value: "urban", label: "市街地", rate: 0.20 },
            { value: "steep", label: "急峻山地", rate: 0.30 }
          ]
        },
        {
          id: "lanes",
          type: "select-rate",
          label: "車線数",
          required: true,
          options: [
            { value: "1-2", label: "1～2車線", rate: -0.05 },
            { value: "3-4", label: "3～4車線", rate: 0 },
            { value: "5", label: "5車線", rate: 0.05 },
            { value: "6-7", label: "6～7車線", rate: 0.10 },
            { value: "8", label: "8車線", rate: 0.15 }
          ]
        },
        { id: "multipleSection", type: "boolean-rate", label: "複断面（同一中心線で縦断線形を複数設計）", rate: 0.20 },
        { id: "provisionalPlan", type: "boolean-rate", label: "暫定計画を行う", rate: 0.25 },
        { id: "sidewalk", type: "boolean-rate", label: "歩道等（幅4m未満の側道を含む）を設計", rate: 0.10 },
        { id: "noAncillary", type: "boolean-rate", label: "規定内の取付道路・付替水路・横断管渠等をいずれも設計しない", rate: -0.10, help: "取付道路は幅3m以下または1箇所30m以下、付替水路は幅2m以下または1箇所100m以下。一般構造物は別途積上げです。" },
        { id: "environmentalFacility", type: "boolean-rate", label: "力学計算を要しない道路環境関連施設を設計", rate: 0.05 },
        { id: "specialSlope", type: "boolean-rate", label: "力学計算を要しない特殊法面を道路設計と一体で設計", rate: 0.10 },
        { id: "splitDeliverables", type: "boolean-rate", label: "工区ごとに成果物を分割", rate: 0.10 },
        { id: "softGround", type: "boolean-rate", label: "軟弱地盤の路床入替・在来地盤改良等を含む", rate: 0.10 },
        { id: "trafficStaging", type: "boolean-rate", label: "現道拡幅等で施工途中の車線変更設計を含む", rate: 0.10 }
      ],
      calculationNote: "地形・車線数を含む該当補正係数をすべて加減算し、標準歩掛に乗じます。適用区間が異なる補正は区間ごとに分けて算定します。",
      sources: [
        { label: "平成23年度版 第3編 設計業務等 1-3-3・1-4", url: "https://www.mlit.go.jp/common/001068100.pdf", pages: [19, 20] },
        { label: "平成29年度改定内容（3） 道路詳細設計補正の最終改定", url: "https://www.mlit.go.jp/common/001177726.pdf", pages: [4] },
        { label: "平成31年度改定 道路詳細設計A・Bの短区間式", url: "https://www.mlit.go.jp/common/001279051.pdf", pages: [2, 3] }
      ]
    }
  ]
};
})();
