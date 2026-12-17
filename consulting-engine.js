(function (root, factory) {
  const catalog = typeof module === "object" && module.exports ? require("./data/unit-catalog.js") : root.SekisanUnitCatalog;
  const api = factory(catalog);
  if (typeof module === "object" && module.exports) module.exports = api;
  root.ConsultingEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (unitCatalog) {
  "use strict";

  const number = (value, fallback = 0) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const floorYen = (value) => Math.floor(Math.max(0, number(value)) + 1e-9);
  const roundHalfUp = (value, decimals = 0) => {
    const factor = 10 ** decimals;
    return Math.floor(number(value) * factor + 0.5 + 1e-10) / factor;
  };
  // 参考資料（総則）の端数規定：補正後数量は小数第3位、補正係数・変化率は小数第2位。
  const normalizeDays = (value) => roundHalfUp(Math.max(0, number(value)), 3);
  const normalizeCorrectionFactor = (value) => roundHalfUp(Math.max(0, number(value)), 2);

  const fallbackQuantityUnitLabels = {
    km: "延長（km）", m: "延長（m）", m2: "面積（m²）", km2: "面積（km²）", ha: "面積（ha）", m3: "体積（m³）", t: "重量（t）", 時間: "時間数",
    箇所: "箇所数", 橋: "橋数",
    基: "基数", トンネル: "トンネル数", 日: "日数", ケース: "ケース数", 断面: "断面数",
    坑口: "坑口数", タイプ: "タイプ数", 業務: "業務数", 工法: "工法数", 機関: "機関数",
    孔: "孔数", 回: "回数", 台: "台数", 本: "本数", 観測所: "観測所数", 計器: "計器数", 式: "数量"
  };
  const quantityUnitLabels = { ...fallbackQuantityUnitLabels, ...(unitCatalog?.quantityLabels || {}) };
  const integerQuantityUnits = unitCatalog?.integerUnits || new Set(["箇所", "橋", "基", "トンネル", "日", "ケース", "断面", "坑口", "タイプ", "業務", "工法", "機関", "孔", "回", "台", "本", "観測所", "計器", "式"]);
  const knownContinuousUnits = unitCatalog?.continuousUnits || new Set(["km", "m", "m2", "km2", "ha", "m3", "t", "時間"]);
  const unitAliases = new Map([
    ["㎡", "m2"], ["m²", "m2"], ["m^2", "m2"], ["平方メートル", "m2"],
    ["㎢", "km2"], ["km²", "km2"], ["km^2", "km2"], ["平方キロメートル", "km2"],
    ["㎥", "m3"], ["m³", "m3"], ["m^3", "m3"], ["立方メートル", "m3"],
    ["ｋｍ", "km"], ["ＫＭ", "km"], ["メートル", "m"], ["キロメートル", "km"],
    ["トン", "t"], ["ｔ", "t"], ["時", "時間"]
  ]);

  function normalizeQuantityUnit(unit) {
    if (unitCatalog) return unitCatalog.normalize(unit, "式");
    const raw = String(unit || "式").trim();
    return unitAliases.get(raw) || raw;
  }

  function inputDomainForUnit(unit, options = {}) {
    if (unitCatalog) return unitCatalog.inputDomain(unit, options);
    const normalizedUnit = normalizeQuantityUnit(unit);
    const integer = integerQuantityUnits.has(normalizedUnit);
    const known = integer || knownContinuousUnits.has(normalizedUnit);
    const decimals = Number.isInteger(options.decimals) ? Math.max(0, Math.min(6, options.decimals)) : integer ? 0 : 3;
    return {
      unit: normalizedUnit,
      known,
      kind: integer ? "integer" : "decimal",
      integer,
      decimals,
      step: decimals === 0 ? 1 : 10 ** -decimals,
      min: options.allowZero ? 0 : decimals === 0 ? 1 : 10 ** -decimals,
      label: integer ? "整数のみ" : `小数第${decimals}位まで`
    };
  }

  function validateDomainValue(value, domainOrUnit, options = {}) {
    const domain = typeof domainOrUnit === "object" && domainOrUnit ? domainOrUnit : inputDomainForUnit(domainOrUnit, options);
    if (value === "" || value === null || value === undefined) return { valid: false, reason: "数量を入力してください", value: null, domain };
    const raw = String(value).trim().replace(/,/g, "");
    if (!/^\d+(?:\.\d+)?$/.test(raw)) return { valid: false, reason: `${domain.unit}は0以上の数値で入力してください`, value: null, domain };
    const numberValue = Number(raw);
    if (numberValue > domain.max) return { valid: false, reason: `${domain.unit}は${domain.max}以下で入力してください。上限を超える場合は別途積み上げます。`, value: null, domain };
    if (!Number.isFinite(numberValue) || numberValue < domain.min) return { valid: false, reason: `${domain.unit}は${domain.min}以上で入力してください`, value: null, domain };
    const fractionLength = (raw.split(".")[1] || "").length;
    if (domain.integer && !Number.isInteger(numberValue)) return { valid: false, reason: `${domain.unit}は整数で入力してください`, value: null, domain };
    if (fractionLength > domain.decimals) return { valid: false, reason: `${domain.unit}は${domain.label}です`, value: null, domain };
    return { valid: true, reason: "", value: domain.integer ? Math.floor(numberValue) : roundHalfUp(numberValue, domain.decimals), domain };
  }
  const referenceOnlyPatterns = [
    /編成人員|編成人肩/,
    /市場単価.*規格|規格区分/,
    /日当り作業量/,
    /架設.*撤去.*規格/,
    /機械器具損料.*規格/
  ];

  function hasUnresolvedCalculationRules(family = null) {
    if (!family) return false;
    if ((family.adjustments || []).length || (family.parameterTables || []).length) return true;
    return (family.formulas || []).some((formula) => {
      const text = String(formula || "").replace(/\s+/g, "");
      if (!text || /消費税|一般管理費|その他原価|業務価格/.test(text)) return false;
      return /補正|歩掛|設計延長|橋長|幅員|面積|延長|数量|[A-Za-zＡ-Ｚａ-ｚ]\s*=|=\s*[0-9.]+\s*[A-Za-zＡ-Ｚａ-ｚ]/.test(text);
    });
  }

  function classifyPresetCoverage(preset, conditionRule = null, family = null) {
    if (!preset) return { status: "unavailable", canCalculate: false, label: "利用不可", note: "業務種類を選択してください。" };
    if (preset.serviceType === "geologyGeneral" && preset.marketOnly === true && preset.verificationStatus === "verified") {
      return { status: "market-rate-input", canCalculate: true, label: "市場単価・根拠入力で計算", note: "採用単価と出典を入力してください。単価に適用条件の係数を掛け、円未満を切り捨ててから数量を掛けます。" };
    }
    if (conditionRule?.status === "manual-only") {
      return { status: "incomplete-rule", canCalculate: false, label: "人工・根拠を入力", note: conditionRule.calculationNote };
    }
    if (conditionRule?.status === "subtotal") {
      return { status: "reference-only", canCalculate: false, label: "集計行・参照専用", note: "内訳との二重計上を避けるため、各作業を個別に選択してください。" };
    }
    if (conditionRule?.status === "verified-rule") {
      return {
        status: "verified-rule",
        canCalculate: true,
        label: "出典付き条件規則を反映",
        note: "表示した補正・控除条件を数量比と標準歩掛へ反映します。案件固有の特記条件は別途照合してください。"
      };
    }
    const trustedWalk = ["source-table-crosschecked", "verified"].includes(preset.verificationStatus);
    if (referenceOnlyPatterns.some((pattern) => pattern.test(String(preset.label || "")))) {
      return {
        status: "reference-only",
        canCalculate: false,
        label: "参照専用・自動計算不可",
        note: "作業班の編成、規格区分または日当たり作業量を示す表です。単独で数量に掛けて人工へ変換できないため、関連表との計算規則を実装するまで自動追加しません。"
      };
    }
    const unresolvedRules = hasUnresolvedCalculationRules(family);
    if (trustedWalk && unresolvedRules) {
      return {
        status: "incomplete-rule",
        canCalculate: false,
        label: "条件規則未実装・自動計算不可",
        note: "職種別人工表は確認済みですが、この作業に関係する条件表、補正式、追加・控除の計算規則が未構造化です。規則を実装するまで自動追加しません。"
      };
    }
    // 地質一般は公開されていない市場単価を推定せず、条件表等が不要と確認できた
    // 原表行だけを数量・単位・採用単価・根拠の入力方式へ接続する。
    if (preset.serviceType === "geologyGeneral" && trustedWalk) {
      return {
        status: "market-rate-input",
        canCalculate: true,
        label: "市場単価・根拠入力で計算",
        note: "数量・単位と、刊行物または見積による市場単価・根拠を入力して計算します。"
      };
    }
    if (trustedWalk) {
      return {
        status: "base-walk-verified",
        canCalculate: true,
        label: "職種別歩掛表を確認済み",
        note: "職種別人工と標準数量を原表で確認済みです。数量を標準数量に換算して計算します。"
      };
    }
    return {
      status: "incomplete-rule",
      canCalculate: false,
      label: "条件規則未実装・自動計算不可",
      note: trustedWalk
        ? "職種別人工表は確認済みですが、この作業に関係する条件表、補正式、追加・控除の計算規則が未構造化です。規則を実装するまで自動追加しません。"
        : "出典または検証状態を確認できません。原資料との照合が完了するまで自動追加しません。"
    };
  }

  function parseStandardQuantity(standardUnit, explicitDimensions = null) {
    const source = String(standardUnit || "標準表1式")
      .replace(/㎡/g, "m2").replace(/m²/g, "m2").replace(/㎢/g, "km2").replace(/km²/g, "km2").replace(/㎥/g, "m3").replace(/m³/g, "m3").replace(/ｍ/g, "m").replace(/ｋｍ/gi, "km")
      .replace(/，/g, ",").replace(/あたり/g, "当り").replace(/\s+/g, "");
    if (Array.isArray(explicitDimensions) && explicitDimensions.length) {
      return {
        source,
        dimensions: explicitDimensions.map((entry, index) => {
          const domain = inputDomainForUnit(entry.unit, { decimals: entry.decimals });
          return {
            key: `quantity${index + 1}`,
            label: entry.label || quantityUnitLabels[domain.unit] || `数量（${domain.unit}）`,
            unit: domain.unit,
            baseQuantity: number(entry.baseQuantity, 1),
            integer: domain.integer,
            decimals: domain.decimals,
            step: domain.step,
            min: entry.min ?? domain.min,
            ...(entry.max != null ? { max: entry.max } : {}),
            domainStatus: entry.status || "explicit"
          };
        })
      };
    }
    const unitPattern = unitCatalog
      ? unitCatalog.standardQuantityTokens().map((token) => String(token).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")
      : "km2|m2|m3|km|ha|m|t|時間|箇所|橋|基|トンネル|日|ケース|断面|坑口|タイプ|業務|工法|機関|孔|回|台|本|観測所|計器|式";
    const pattern = new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*(${unitPattern})(?=当り)`, "g");
    const dimensions = [];
    let match;
    while ((match = pattern.exec(source))) {
      const baseQuantity = Number(match[1].replace(/,/g, ""));
      const unit = normalizeQuantityUnit(match[2]);
      if (!(baseQuantity > 0)) continue;
      const prefixStart = dimensions.length ? dimensions[dimensions.length - 1]._end : 0;
      const prefix = source.slice(prefixStart, match.index).replace(/^当り/, "").replace(/^単位[:：]?/, "");
      const domain = inputDomainForUnit(unit);
      dimensions.push({
        key: `quantity${dimensions.length + 1}`,
        label: prefix ? `${prefix}${quantityUnitLabels[unit] || `数量（${unit}）`}` : quantityUnitLabels[unit] || `数量（${unit}）`,
        unit,
        baseQuantity,
        integer: domain.integer,
        decimals: domain.decimals,
        step: domain.step,
        min: domain.min,
        domainStatus: domain.known ? "audited-unit" : "review-required",
        _end: pattern.lastIndex
      });
    }
    if (!dimensions.length) dimensions.push({ key: "quantity1", label: "適用数", unit: "式", baseQuantity: 1, integer: true, decimals: 0, _end: 0 });
    return { source, dimensions: dimensions.map(({ _end, ...dimension }) => dimension) };
  }

  function calculateStandardQuantity(standardUnit, values, explicitDimensions = null) {
    const specification = parseStandardQuantity(standardUnit, explicitDimensions);
    const normalized = [];
    let multiplier = 1;
    for (const dimension of specification.dimensions) {
      const raw = values?.[dimension.key];
      if (raw === "" || raw === null || raw === undefined) return { valid: false, reason: `${dimension.label}を入力してください`, specification, quantities: normalized, multiplier: 0 };
      const validation = validateDomainValue(raw, dimension);
      if (!validation.valid) return { valid: false, reason: validation.reason.replace(dimension.unit, dimension.label), specification, quantities: normalized, multiplier: 0 };
      const quantity = validation.value;
      normalized.push({ ...dimension, quantity });
      multiplier *= quantity / dimension.baseQuantity;
    }
    return { valid: true, reason: "", specification, quantities: normalized, multiplier };
  }

  function standardQuantitySummary(calculation) {
    if (!calculation?.valid) return "";
    const quantityText = calculation.quantities.map((entry) => `${entry.quantity.toLocaleString("ja-JP")} ${entry.unit}`).join(" × ");
    const standardText = calculation.quantities.map((entry) => `${entry.baseQuantity.toLocaleString("ja-JP")} ${entry.unit}`).join(" × ");
    return `${quantityText} ÷ 標準 ${standardText} ＝ ${roundHalfUp(calculation.multiplier, 6).toLocaleString("ja-JP")}倍`;
  }

  function findConditionRule(preset, conditionRules, fiscalYear) {
    if (preset?.marketOnly && preset.marketRule) return preset.marketRule;
    const indexed = conditionRules?.resolvePreset?.(preset, Number(fiscalYear));
    if (indexed) return indexed;
    const matched = (conditionRules?.rules || []).find((rule) => {
      if (rule.serviceType && rule.serviceType !== preset?.serviceType) return false;
      if (number(fiscalYear) < number(rule.fiscalYearFrom, 0)) return false;
      if (rule.fiscalYearTo && number(fiscalYear) > number(rule.fiscalYearTo)) return false;
      try {
        const pattern = String(rule.presetLabelPattern || "").replace(/（/g, "\\(").replace(/）/g, "\\)").normalize("NFKC");
        return new RegExp(pattern).test(String(preset?.originalLabel || preset?.label || "").normalize("NFKC"));
      }
      catch (_error) { return false; }
    }) || null;
    const formula = matched?.quantityFormula;
    if (formula && (number(fiscalYear) < number(formula.fiscalYearFrom) ||
        (formula.excludeLabelPattern && new RegExp(formula.excludeLabelPattern).test(preset.label)))) {
      return { ...matched, quantityFormula: null };
    }
    return matched;
  }

  function calculateConditionCorrection(rule, values) {
    if (!rule) return { valid: true, factor: 1, rate: 0, entries: [], summary: "補正規則なし" };
    const entries = [];
    let rate = 0;
    const standardGirder = rule.bridge?.kind === "upper" && values?.["count-structure"] === "3";
    for (const input of rule.inputs || []) {
      if (standardGirder && ["count-prelim", "count-shape"].includes(input.id)) continue;
      if (input.type === "number-limit") {
        const raw = values?.[input.id];
        const value = number(raw);
        if (!(value > 0 && value >= (input.min || 0) && (input.exclusive ? value < input.limit : value <= input.limit))) return { valid: false, inputId: input.id,
          reason: `${input.label}を${input.min ? input.min + "以上" : "0より大きく"}${input.limit}${input.unit}${input.exclusive ? "未満" : "以下"}で入力してください。適用外の場合は別途積み上げます。`,
          factor: 0, rate: 0, entries };
        entries.push({ id: input.id, label: input.label, selection: `${value} ${input.unit}` });
      } else if (input.type === "select-rate") {
        const selected = (input.options || []).find((option) => option.value === values?.[input.id]);
        if (!selected && input.required) return { valid: false, inputId: input.id, reason: `${input.label}を選択してください`, factor: 0, rate: 0, entries };
        if (!selected) continue;
        const selectedRate = number(selected.rate);
        rate += selectedRate;
        entries.push({ id: input.id, label: input.label, selection: selected.label, rate: selectedRate });
      } else if (input.type === "boolean-rate" && Boolean(values?.[input.id])) {
        const selectedRate = number(input.rate);
        rate += selectedRate;
        entries.push({ id: input.id, label: input.label, selection: "該当", rate: selectedRate });
      }
    }
    if (rule.bridge?.kind === "upper") {
      const { a, b, ranges } = rule.bridge;
      const length = number(values.bridgeLength);
      const [min, max] = ranges[ranges.length === 1 ? 0 : Number(values["count-spans"]) - 1];
      if (length < min || length > max) return { valid:false, inputId:"bridgeLength", reason:"この径間数の橋長は"+min+"～"+max+"mです", factor:0, rate:0, entries };
      const percent = roundHalfUp(a * length + b, 1);
      const mode = values["count-structure"];
      const factor = mode === "3" ? 0.6 : roundHalfUp((percent/100 + rate) * (mode === "2" ? 0.65 : 1), 8);
      const summary = mode === "3" ? "標準設計・JIS桁 0.6倍" : "橋長補正 "+percent+"％＋加算 "+roundHalfUp(rate*100,2)+"％"+(mode === "2" ? "、類似×0.65" : "")+" → "+factor+"倍";
      return { valid:true, reason:"", factor, rate:roundHalfUp(factor-1,8), entries, summary };
    }
    if (rule.method === "product") rate = entries.reduce((factor, entry) => factor * (1 + number(entry.rate)), 1) - 1;
    rate = roundHalfUp(rate, rule.method === "product" ? 10 : 4);
    const factor = normalizeCorrectionFactor(1 + rate);
    if (!(factor > 0)) return { valid: false, reason: "補正後の係数が0以下です。条件の組合せを確認してください", factor: 0, rate, entries };
    const rateText = `${rate >= 0 ? "+" : ""}${roundHalfUp(rate * 100, 2)}%`;
    return { valid: true, reason: "", factor, rate, entries, summary: `補正 ${rateText} → ${factor}倍` };
  }

  function calculateRuleQuantityMultiplier(calculation, rule) {
    if (!calculation?.valid || !rule?.quantityFormula) return { multiplier: calculation?.multiplier || 0, summary: standardQuantitySummary(calculation) };
    const formula = rule.quantityFormula;
    const quantity = calculation.quantities.find((entry) => entry.key === formula.input)?.quantity;
    if (formula.type !== "linear" || !Number.isFinite(quantity) || quantity >= formula.upperExclusive) return { multiplier: calculation.multiplier, summary: standardQuantitySummary(calculation) };
    const coefficient = roundHalfUp(number(formula.a) * quantity + number(formula.b), formula.decimals ?? 9);
    const remaining = calculation.quantities.filter((entry) => entry.key !== formula.input);
    const multiplier = remaining.reduce((product, entry) => product * entry.quantity / entry.baseQuantity, coefficient);
    const suffix = remaining.map((entry) => ` × ${entry.quantity}${entry.unit}`).join("");
    const source = formula.name || (formula.upperExclusive ? "単独区間" : "測線延長");
    return { multiplier, summary: `${source} ${quantity} ${formula.unit || "km"}／${suffix ? "（" + formula.label + "）" + suffix : formula.label} ＝ ${roundHalfUp(multiplier, 6)}倍` };
  }

  function overheadRate(base, rule) {
    const target = floorYen(base);
    if (!target) return 0;
    if (target <= number(rule?.lowerLimit)) return number(rule?.lowerRate);
    if (target > number(rule?.upperLimit)) return number(rule?.upperRate);
    return roundHalfUp(number(rule?.a) * target ** number(rule?.b), number(rule?.rateDecimals, 1));
  }

  function electronicDeliverableCost(directLabor, rule) {
    if (!rule || floorYen(directLabor) <= 0) return 0;
    const laborThousands = Math.floor(floorYen(directLabor) / 1000);
    if (!laborThousands) return 0;
    const calculated = Math.floor(number(rule.coefficient) * laborThousands ** number(rule.exponent)) * 1000;
    return Math.min(number(rule.maximum), Math.max(number(rule.minimum), calculated));
  }

  // 国交省 H28改定（3）p.2～6・13～14・69・78～80、H29改定（3）p.5～6、
  // H31改定（3）p.2～3、R8改定（3）p.3～4。電子成果品作成費と別の直接経費。
  function includesComputerUse(preset) {
    return preset?.serviceType === "design" && ["2-1", "2-2", "2-3", "3-1", "5-3", "9-1", "14-1"].includes(preset.familyCode);
  }

  // 旧ファイルの計算済み人工・補正係数を信用せず、数量、条件と当該年度の原表から再計算する。
  function resolveEstimateLine(line, fiscalYear, master, rolePrices, preset, rule, family) {
    const service = master?.serviceTypes?.find((item) => item.id === line.serviceType);
    const walk = line.standardWalk;
    if (!service) return { reason: "業務区分を確認してください" };
    if (line.inputPending) return { reason: "数量・適用条件または人工が未入力です" };
    if (walk) {
      if (Number(walk.fiscalYear) !== Number(fiscalYear)) return { reason: "歩掛年度が選択年度と一致しません" };
      if (!preset || preset.id !== walk.id || preset.serviceType !== line.serviceType || Number(preset.fiscalYear) !== Number(fiscalYear)) return { reason: "この年度・業務の標準歩掛を確認できません" };
      if (rule?.presetOverrides) preset = { ...preset, ...rule.presetOverrides, label: rule.displayName || preset.label };
      const coverage = classifyPresetCoverage(preset, rule, family);
      if (walk.manualLabor === true && walk.coverageStatus === "manual-labor") {
        if (line.lineType === "amount" || preset.marketOnly || coverage.status !== "incomplete-rule") return { reason: "人工を手動入力する作業項目を再選択してください" };
        if (!String(walk.manualBasis || "").trim()) return { reason: "人工の算出根拠を入力してください" };
        if (!(number(preset.roles?.[line.role]) > 0) || !floorYen(rolePrices?.[line.role])) return { reason: "職種と年度単価を確認してください" };
        if (!(normalizeDays(line.days) > 0)) return { reason: "人工を入力してください" };
        return { line: { ...line, taskName: preset.label, costSystem: preset.costSystem || service.calculationSystem,
          days: normalizeDays(line.days), includesComputerUse: includesComputerUse(preset), computerUseDays: null, softGround: false,
          geologyPreparation: preset.serviceType === "geologyGeneral" && preset.familyCode === "3-5" } };
      }
      if (!coverage.canCalculate) return { reason: coverage.label };
      if (!walk.conditionsConfirmed) return { reason: "適用条件を確認してください" };
      if (walk.conditionRuleId && walk.conditionRuleId !== rule?.id) return { reason: "適用する補正規則が変わっています" };
      const correction = calculateConditionCorrection(rule, walk.conditionValues);
      if (!correction.valid) return { reason: correction.reason };
      const source = { ...line, taskName: preset.label, costSystem: preset.costSystem || service.calculationSystem, includesComputerUse: includesComputerUse(preset),
        softGround: preset.serviceType === "geologyAnalysis" && preset.familyCode === "4-2",
        indirectMarket: preset.indirectMarket === true,
        geologyPreparation: preset.serviceType === "geologyGeneral" && preset.familyCode === "3-5" };
      const normalizedWalk = { ...walk, standardUnit: preset.standardUnit, coverageStatus: coverage.status, coverageLabel: coverage.label, conditionEntries: correction.entries, correctionFactor: correction.factor };
      if (line.lineType === "amount") {
        if (preset.serviceType !== "geologyGeneral" || (coverage.status !== "market-rate-input" && !rule?.allowMarketQuote)) return { reason: "市場単価を適用できない業務です" };
        const validation = validateDomainValue(line.quantity, line.unit);
        if (preset.marketUnit && normalizeQuantityUnit(preset.marketUnit) !== validation.domain.unit) return { reason: `市場単価の単位は${preset.marketUnit}を指定してください` };
        if (!line.unit || !validation.domain.known || !validation.valid) return { reason: validation.reason || "市場単価の単位を確認してください" };
        if (!Number.isSafeInteger(Number(line.unitPrice)) || Number(line.unitPrice) <= 0 || !String(line.priceSource || "").trim()) return { reason: "市場単価と単価根拠を確認してください" };
        if (line.correctionFactor != null && Number(line.correctionFactor) !== correction.factor) return { reason: "保存時の市場単価補正を確認してください" };
        normalizedWalk.quantitySummary = `市場単価数量 ${validation.value} ${validation.domain.unit}`;
        normalizedWalk.coverageStatus = "market-rate-input";
        normalizedWalk.coverageLabel = "採用単価 × 数量（標準人工との重複計上なし）";
        return { line: { ...source, quantity: validation.value, unit: validation.domain.unit, correctionFactor: correction.factor, standardWalk: normalizedWalk } };
      }
      if (coverage.status === "market-rate-input") return { reason: "市場単価と単価根拠を入力してください" };
      if (!(number(preset.roles?.[line.role]) > 0) || !floorYen(rolePrices?.[line.role])) return { reason: "職種と年度単価を確認してください" };
      const inputs = {};
      for (const entry of Array.isArray(walk.quantities) ? walk.quantities : []) {
        if (entry?.key) inputs[entry.key] = entry.quantity;
      }
      const calculation = calculateStandardQuantity(preset.standardUnit, inputs, preset.quantitySpec);
      if (!calculation.valid) return { reason: calculation.reason };
      const quantity = calculateRuleQuantityMultiplier(calculation, rule);
      const multiplier = quantity.multiplier * correction.factor;
      const days = normalizeDays(preset.roles[line.role] * multiplier);
      source.computerUseDays = null;
      if (rule?.bridge) {
        source.includesComputerUse = walk.conditionValues?.["count-structure"] === "1";
        source.computerUseDays = source.includesComputerUse ? preset.roles[line.role] * quantity.multiplier : 0;
      }
      const quantitySummary = quantity.summary + (rule?.inputs.length ? `／${correction.summary}` : "");
      return { line: { ...source, days, standardWalk: { ...normalizedWalk, quantitySummary, quantityMultiplier: quantity.multiplier, multiplier } } };
    }
    if (line.lineType === "amount" || line.referenceRuleId) return { reason: "作業項目を再選択してください" };
    const roleGroup = line.serviceType === "planning" && line.costSystem === "survey" ? "survey" : service.roleGroup;
    if (!master.roleGroups[roleGroup]?.some((role) => role.id === line.role) || !floorYen(rolePrices?.[line.role])) return { reason: "職種と年度単価を確認してください" };
    if (!(normalizeDays(line.days) > 0)) return { reason: "人工を入力してください" };
    return { line: { ...line, costSystem: roleGroup === "survey" ? "survey" : service.calculationSystem, includesComputerUse: false, softGround: false, geologyPreparation: false } };
  }

  function calculateRoleLine(line, rolePrices, serviceTypes) {
    const service = (serviceTypes || []).find((entry) => entry.id === line.serviceType);
    if (line.lineType === "amount") {
      return {
        id: line.id,
        lineType: "amount",
        geologyPreparation: Boolean(line.geologyPreparation),
        indirectMarket: Boolean(line.indirectMarket),
        serviceType: line.serviceType,
        calculationSystem: line.costSystem || service?.calculationSystem || "design",
        serviceName: service?.name || line.serviceType || "未分類",
        taskName: String(line.taskName || "市場単価項目").trim() || "市場単価項目",
        role: "marketUnit",
        days: number(line.quantity),
        dailyRate: floorYen(line.unitPrice),
        correctedUnitPrice: floorYen(number(line.unitPrice) * number(line.correctionFactor, 1)),
        amount: floorYen(number(line.quantity) * floorYen(number(line.unitPrice) * number(line.correctionFactor, 1))),
        quantity: number(line.quantity),
        unitPrice: floorYen(line.unitPrice),
        correctionFactor: number(line.correctionFactor, 1),
        unit: String(line.unit || "式")
      };
    }
    const days = normalizeDays(line.days);
    const dailyRate = floorYen(rolePrices?.[line.role]);
    return {
      id: line.id,
      serviceType: line.serviceType,
      calculationSystem: line.costSystem || service?.calculationSystem || "design",
      serviceName: service?.name || line.serviceType || "未分類",
      taskName: String(line.taskName || "任意作業").trim() || "任意作業",
      role: line.role,
      days,
      dailyRate,
      includesComputerUse: Boolean(line.includesComputerUse),
      computerUseAmount: line.computerUseDays == null ? null : floorYen(line.computerUseDays * dailyRate),
      softGround: Boolean(line.softGround),
      geologyPreparation: Boolean(line.geologyPreparation),
      amount: floorYen(days * dailyRate),
    };
  }

  function createManualLine(input, master, rolePrices) {
    const selectedService = (master?.serviceTypes || []).find((entry) => entry.id === input?.serviceType);
    if (!selectedService) return { valid: false, reason: "業務区分を選択してください" };
    const roles = master?.roleGroups?.[selectedService.roleGroup] || [];
    if (!roles.some((entry) => entry.id === input?.role)) return { valid: false, reason: "職種を選択してください" };
    if (!(floorYen(rolePrices?.[input.role]) > 0)) return { valid: false, reason: "選択した年度の職種単価を確認してください" };
    const days = normalizeDays(input?.days);
    if (!(days > 0)) return { valid: false, reason: "人工を0より大きい値で入力してください" };
    const id = String(input?.id || "").trim();
    if (!id) return { valid: false, reason: "手動調整行を識別できません" };
    const fallbackTask = String(input?.fallbackTask || "任意作業").trim() || "任意作業";
    return {
      valid: true,
      reason: "",
      line: {
        id,
        serviceType: selectedService.id,
        costSystem: selectedService.calculationSystem || "design",
        taskName: String(input?.taskName || "").trim() || fallbackTask,
        role: input.role,
        days,
        manualAdjustment: true
      }
    };
  }

  // 国交省 積算基準（参考資料）総則（10）。複数体系は各費目で調整し、合算時に再調整しない。
  function adjustExpense(base, expense, enabled) {
    const raw = base + expense;
    const remainder = enabled ? raw % 10000 : 0;
    const skipped = remainder > expense;
    const adjustment = skipped ? 0 : remainder;
    return { expense: expense - adjustment, price: raw - adjustment, adjustment, skipped };
  }

  // 地質調査積算基準 1-4 表1（R6～R8 p.5）。大市街地等の表外条件は積上げとする。
  const geologySafetyRegions = [
    { key: "cityA", label: "市街地甲", rate: 10 },
    { key: "cityB", label: "市街地乙・都市近郊", rate: 9.5 },
    { key: "other", label: "その他", rate: 4.5 }
  ];

  function geologySafetyCost(settings, labor, nonLabor) {
    const empty = (reason = "") => ({ base: 0, rate: 0, amount: 0, reason });
    if (!settings?.mode || settings.mode === "none") return empty();
    const deduction = number(settings.directExpenses, -1);
    if (settings.directExpenses == null || settings.directExpenses === "" || !Number.isSafeInteger(deduction) || deduction < 0 || deduction > nonLabor) {
      return empty("対象外の直接経費を、人件費以外の直接調査費の範囲で入力してください。ない場合は0円です。");
    }
    const base = labor + nonLabor - deduction;
    if (base <= 0) return empty("直接経費を除く直接調査費を入力してください。");
    let rate = geologySafetyRegions.find((item) => item.key === settings.mode)?.rate;
    if (settings.mode === "weighted") {
      let length = 0;
      let weighted = 0;
      for (const region of geologySafetyRegions) {
        const distance = number(settings[region.key] ?? 0, -1);
        if (distance < 0) return empty("地域別の距離は0以上で入力してください。");
        length += distance;
        weighted += distance * region.rate;
      }
      if (!length) return empty("加重平均に使用する地域別の距離を入力してください。");
      rate = roundHalfUp(weighted / length, 1);
    }
    if (!rate) return empty("安全費の地域区分を確認してください。");
    return { base, rate, amount: floorYen(base * Math.round(rate * 10) / 1000), reason: "" };
  }

  function additionalCost(entry) {
    const costBuckets = ["designDirectExpenses", "surveyPlanningDirectExpenses", "geologyDirectNonLabor", "geologyIndirect", "geologyExcluded"];
    const validation = validateDomainValue(entry.quantity, entry.unit);
    const unitPrice = Number(entry.unitPrice);
    let reason = "";
    if (!costBuckets.includes(entry.costBucket)) reason = "計上先を選択してください";
    else if (!String(entry.name || "").trim()) reason = "名称・規格を入力してください";
    else if (!String(entry.unit || "").trim() || !validation.domain.known) reason = "単位を選択してください";
    else if (!validation.valid) reason = validation.reason;
    else if (!Number.isSafeInteger(unitPrice) || unitPrice <= 0) reason = "単価を1円以上の整数で入力してください";
    else if (!Number.isSafeInteger(Math.floor(validation.value * unitPrice))) reason = "数量と単価の積が大きすぎます";
    else if (!String(entry.source || "").trim()) reason = "単価根拠を入力してください";
    if (reason) return { ...entry, reason, amount: 0 };
    return {
      id: entry.id,
      category: String(entry.category || "other"),
      costBucket: entry.costBucket,
      name: String(entry.name).trim(),
      quantity: validation.value,
      unit: validation.domain.unit,
      unitPrice,
      amount: floorYen(validation.value * unitPrice),
      source: String(entry.source).trim(),
      sourceDate: String(entry.sourceDate || "").trim()
    };
  }

  function calculateEstimate(state, master, rolePrices, surveyBusinessPrice = 0) {
    const lines = (state?.lines || []).map((line) => calculateRoleLine(line, rolePrices, master?.serviceTypes));
    const additional = (state?.additionalCosts || []).map(additionalCost);
    const additionalCosts = additional.filter((entry) => !entry.reason);
    const excludedCosts = additional.filter((entry) => entry.reason);
    const additionalAmount = (bucket) => additionalCosts.filter((entry) => entry.costBucket === bucket).reduce((sum, entry) => sum + entry.amount, 0);
    const designLines = lines.filter((line) => line.calculationSystem === "design");
    const surveyLines = lines.filter((line) => line.calculationSystem === "survey");
    const geologyLines = lines.filter((line) => line.calculationSystem === "geology");
    const sumAmount = (entries) => entries.reduce((sum, line) => sum + line.amount, 0);

    const designLabor = sumAmount(designLines);
    const computerUseLabor = designLines.filter((line) => line.includesComputerUse).reduce((sum,line) => sum + (line.computerUseAmount ?? line.amount), 0);
    const computerUse = state?.options?.computerUseManual ? 0 : floorYen(computerUseLabor * 2 / 100);
    const designDirectExpenses = floorYen(state?.costs?.designDirectExpenses) + additionalAmount("designDirectExpenses");
    const electronicMode = state?.options?.electronicMode || "none";
    // 地質調査業務 4-2-1 注11。軟弱地盤分は設計一般の算定対象から必ず外す。
    const softGroundLabor = sumAmount(designLines.filter((line) => line.softGround));
    const softGroundElectronic = state?.options?.softGroundElectronic === false ? 0 : Math.min(400000, Math.floor(softGroundLabor / 25000) * 1000);
    const electronic = softGroundElectronic + (electronicMode === "none"
      ? 0
      : electronicDeliverableCost(designLabor - softGroundLabor, master?.designRules?.electronic?.[electronicMode]));
    // 0.35/0.65 を浮動小数のまま使うと、割り切れる大きな金額で1円の過少計上になる。
    const alpha = Math.round(number(master?.designRules?.alpha, 0.35) * 10000);
    const beta = Math.round(number(master?.designRules?.beta, 0.35) * 10000);
    const otherCost = floorYen(designLabor * alpha / Math.max(1, 10000 - alpha));
    const designBusinessCost = designLabor + designDirectExpenses + electronic + computerUse + otherCost;
    const adjust = state?.options?.adjustBusinessPrice !== false;
    const design = adjustExpense(designBusinessCost, floorYen(designBusinessCost * beta / Math.max(1, 10000 - beta)), adjust);
    const generalManagement = design.expense;
    const designBusinessPrice = design.price;

    const surveyPlanningLabor = sumAmount(surveyLines);
    const surveyPlanningDirectExpenses = floorYen(state?.costs?.surveyPlanningDirectExpenses) + additionalAmount("surveyPlanningDirectExpenses");
    const surveyPlanningDirect = surveyPlanningLabor + surveyPlanningDirectExpenses;
    const surveyRule = master?.surveyRulesByYear?.[number(state?.fiscalYear)];
    const surveyPlanningOverheadRate = overheadRate(surveyPlanningDirect, surveyRule?.overhead);
    const planning = adjustExpense(surveyPlanningDirect, floorYen(surveyPlanningDirect * Math.round(surveyPlanningOverheadRate * 10) / 1000), adjust);
    const surveyPlanningOverhead = planning.expense;
    const surveyPlanningBusinessPrice = planning.price;

    const geologyPreparation = sumAmount(geologyLines.filter((line) => line.geologyPreparation));
    const geologyMarketIndirect = sumAmount(geologyLines.filter(line => line.indirectMarket));
    const geologyLabor = sumAmount(geologyLines) - geologyPreparation - geologyMarketIndirect;
    const geologyDirectNonLabor = floorYen(state?.costs?.geologyDirectNonLabor) + additionalAmount("geologyDirectNonLabor");
    const safety = geologySafetyCost(state?.options?.geologySafety, geologyLabor, geologyDirectNonLabor);
    const geologyIndirect = floorYen(state?.costs?.geologyIndirect) + additionalAmount("geologyIndirect") + geologyPreparation + geologyMarketIndirect + safety.amount;
    const geologyExcluded = floorYen(state?.costs?.geologyExcluded) + additionalAmount("geologyExcluded");
    const geologyTarget = geologyLabor + geologyDirectNonLabor + geologyIndirect;
    const geologyOverheadRate = overheadRate(geologyTarget, master?.geologyRules?.overhead);
    const geology = adjustExpense(geologyTarget + geologyExcluded, floorYen(geologyTarget * Math.round(geologyOverheadRate * 10) / 1000), adjust);
    const geologyOverhead = geology.expense;
    const geologyBusinessPrice = geology.price;

    const includedSurveyBusinessPrice = state?.options?.includeSurvey ? floorYen(surveyBusinessPrice) : 0;
    const businessPrice = includedSurveyBusinessPrice + surveyPlanningBusinessPrice + designBusinessPrice + geologyBusinessPrice;
    const adjustment = design.adjustment + planning.adjustment + geology.adjustment;
    const rawBusinessPrice = businessPrice + adjustment;
    const taxRate = Math.max(0, number(state?.options?.taxRate, 0.1));
    const tax = floorYen(businessPrice * taxRate);

    return {
      lines,
      additionalCosts,
      excludedCosts,
      totals: {
        surveyBusinessPrice: includedSurveyBusinessPrice,
        designLabor,
        computerUseLabor,
        computerUse,
        designDirectExpenses,
        electronic,
        softGroundLabor,
        softGroundElectronic,
        otherCost,
        designBusinessCost,
        generalManagement,
        designBusinessPrice,
        surveyPlanningLabor,
        surveyPlanningDirectExpenses,
        surveyPlanningDirect,
        surveyPlanningOverheadRate,
        surveyPlanningOverhead,
        surveyPlanningBusinessPrice,
        geologyLabor,
        geologyPreparation,
        geologyMarketIndirect,
        geologySafety: safety.amount,
        geologySafetyBase: safety.base,
        geologySafetyRate: safety.rate,
        geologySafetyIssue: safety.reason,
        geologyDirectNonLabor,
        geologyIndirect,
        geologyExcluded,
        geologyTarget,
        geologyOverheadRate,
        geologyOverhead,
        geologyBusinessPrice,
        rawBusinessPrice,
        designAdjustment: design.adjustment,
        surveyPlanningAdjustment: planning.adjustment,
        geologyAdjustment: geology.adjustment,
        adjustmentSkipped: design.skipped || planning.skipped || geology.skipped,
        adjustment,
        businessPrice,
        taxRate,
        tax,
        total: businessPrice + tax,
      }
    };
  }

  return { floorYen, roundHalfUp, normalizeDays, normalizeCorrectionFactor, normalizeQuantityUnit, inputDomainForUnit, validateDomainValue, hasUnresolvedCalculationRules, classifyPresetCoverage, parseStandardQuantity, calculateStandardQuantity, standardQuantitySummary, findConditionRule, calculateConditionCorrection, calculateRuleQuantityMultiplier, overheadRate, electronicDeliverableCost, createManualLine, calculateRoleLine, calculateEstimate, resolveEstimateLine, includesComputerUse, geologySafetyRegions, geologySafetyCost };
});
