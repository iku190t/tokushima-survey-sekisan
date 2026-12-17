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
window.CONSULTING_CONDITION_RULES = {
  schemaVersion: 1,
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
